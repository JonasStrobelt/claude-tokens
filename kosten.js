'use strict';
// Rechenkern: liest die Session-Protokolle von Claude Code (~/.claude/projects/**/*.jsonl),
// summiert Tokens und rechnet sie in Kosten um. Ohne VS Code nutzbar: `node kosten.js`.

const fs = require('fs');
const path = require('path');
const os = require('os');

// Anthropic-Listenpreise in USD pro 1 Mio. Tokens (Stand Okt. 2026, Quelle: Anthropic-Preisliste
// via claude-api-Skill). Cache schreiben = 1,25x (5 min) bzw. 2x (1 h) Input, Cache lesen laut Liste.
// Reihenfolge zählt: erstes passendes Muster gewinnt.
const PREISE_STANDARD = [
  { muster: 'fable|mythos', in: 10, out: 50, w5: 12.5, w1: 20, r: 0.25 },
  { muster: 'opus-5-5', in: 4, out: 20, w5: 5, w1: 8, r: 0.2 },
  { muster: 'opus', in: 5, out: 25, w5: 6.25, w1: 10, r: 0.5 },
  { muster: 'sonnet-5', in: 2, out: 10, w5: 2.5, w1: 4, r: 0.2 },
  { muster: 'sonnet', in: 3, out: 15, w5: 3.75, w1: 6, r: 0.3 },
  { muster: 'haiku-5', in: 0.1, out: 0.5, w5: 0.125, w1: 0.2, r: 0.01 },
  { muster: 'haiku', in: 1, out: 5, w5: 1.25, w1: 2, r: 0.1 },
];
const WEBSUCHE_USD = 0.01; // pro Websuche (10 $ / 1000)
const KALTSTART_SCHWELLE = 30000; // Cache-Schreibvorgang ab so vielen Tokens = "Kontext neu aufgebaut"
const CACHE_TTL_MS = 5 * 60 * 1000;

function standardOrdner() {
  return path.join(os.homedir(), '.claude', 'projects');
}
function abgleichDatei() {
  return path.join(os.homedir(), '.claude', 'claude-kosten-abgleich.json');
}

function preisFuer(model, tabelle) {
  const m = String(model || '').toLowerCase();
  for (const p of tabelle) if (new RegExp(p.muster).test(m)) return p;
  return tabelle.find((p) => p.muster === 'opus-5-5') || tabelle[0];
}

function kostenUsd(r, tabelle) {
  const p = preisFuer(r.model, tabelle);
  return (r.i * p.in + r.o * p.out + r.w5 * p.w5 + r.w1 * p.w1 + r.r * p.r) / 1e6 + r.web * WEBSUCHE_USD;
}

function tagSchluessel(t, utc) {
  const d = new Date(t);
  if (utc) return d.toISOString().slice(0, 10);
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

function* jsonlDateien(ordner) {
  let eintraege;
  try { eintraege = fs.readdirSync(ordner, { withFileTypes: true }); } catch { return; }
  for (const e of eintraege) {
    const p = path.join(ordner, e.name);
    if (e.isDirectory()) yield* jsonlDateien(p);
    else if (e.name.endsWith('.jsonl')) yield p;
  }
}

class Sammler {
  constructor(ordner, preise) {
    this.ordner = ordner || standardOrdner();
    this.preise = preise || PREISE_STANDARD;
    this.dateien = new Map(); // Pfad -> gelesene Bytes
    this.eintraege = new Map(); // Nachrichten-ID -> Datensatz (dedupliziert, z. B. bei --resume)
    this.namen = new Map(); // Projektordner -> kürzester Arbeitsordner (für den Anzeigenamen)
  }

  // Liest neue Daten ein. Nur angehängte Bytes werden gelesen; async, damit VS Code nicht hängt.
  async scannen() {
    for (const datei of jsonlDateien(this.ordner)) {
      let st;
      try { st = fs.statSync(datei); } catch { continue; }
      let start = this.dateien.get(datei) || 0;
      if (st.size === start) continue;
      if (st.size < start) start = 0; // Datei neu geschrieben
      let buf;
      try {
        const fh = await fs.promises.open(datei, 'r');
        buf = Buffer.alloc(st.size - start);
        await fh.read(buf, 0, buf.length, start);
        await fh.close();
      } catch { continue; }
      const ende = buf.lastIndexOf(10); // nur vollständige Zeilen
      if (ende < 0) continue;
      const text = buf.toString('utf8', 0, ende + 1);
      for (const zeile of text.split('\n')) {
        if (zeile.indexOf('"usage"') < 0) continue;
        this._zeile(zeile, datei);
      }
      this.dateien.set(datei, start + ende + 1);
      await new Promise((res) => setImmediate(res));
    }
  }

  _zeile(zeile, datei) {
    let d;
    try { d = JSON.parse(zeile); } catch { return; }
    const m = d.message;
    if (!m || typeof m !== 'object' || !m.usage || m.model === '<synthetic>') return;
    const schluessel = (m.id || '') + '|' + (d.requestId || '');
    if (this.eintraege.has(schluessel)) return;
    const u = m.usage;
    const cw = u.cache_creation_input_tokens || 0;
    const w1 = (u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0;
    // Projekt = Claude-Code-Projektordner (1. Ebene unter projects/). Anzeigename = kürzester dort
    // gesehener Arbeitsordner (Claude wechselt in Sessions oft in Unterordner wie "logs").
    const pdir = path.relative(this.ordner, datei).split(path.sep)[0];
    if (d.cwd) {
      const alt = this.namen.get(pdir);
      if (!alt || d.cwd.length < alt.length) this.namen.set(pdir, d.cwd);
    }
    const r = {
      t: Date.parse(d.timestamp),
      model: m.model || '?',
      pdir,
      session: d.sessionId,
      i: u.input_tokens || 0,
      o: u.output_tokens || 0,
      w5: Math.max(0, cw - w1),
      w1,
      r: u.cache_read_input_tokens || 0,
      web: (u.server_tool_use && u.server_tool_use.web_search_requests) || 0,
    };
    if (!isFinite(r.t)) return;
    r.usd = kostenUsd(r, this.preise);
    r.kalt = r.w5 + r.w1 >= KALTSTART_SCHWELLE;
    this.eintraege.set(schluessel, r);
  }

  liste() {
    const l = [...this.eintraege.values()].sort((a, b) => a.t - b.t);
    for (const r of l) {
      const cwd = this.namen.get(r.pdir);
      r.projekt = cwd ? path.basename(cwd) || cwd : r.pdir;
    }
    return l;
  }
}

// ---- Abgleich mit dem Uni-Account -------------------------------------------------------------
// Die Uni zeigt nur den Gesamtverbrauch pro Schlüssel. Daher: zwei Ablesungen (Zeitpunkt + Stand)
// -> Zuwachs Uni / Zuwachs lokal (Listenpreis-USD im selben Zeitraum) = Umrechnungsfaktor.

function abgleichLesen() {
  try {
    const j = JSON.parse(fs.readFileSync(abgleichDatei(), 'utf8'));
    return Array.isArray(j.punkte) ? j : { punkte: [] };
  } catch { return { punkte: [] }; }
}
function abgleichSchreiben(j) {
  fs.writeFileSync(abgleichDatei(), JSON.stringify(j, null, 2), 'utf8');
}
function summeZwischen(liste, von, bis) {
  let s = 0;
  for (const r of liste) if (r.t > von && r.t <= bis) s += r.usd;
  return s;
}
function faktorBerechnen(liste, punkte) {
  if (punkte.length < 2) return null;
  const a = punkte[0], b = punkte[punkte.length - 1];
  const lokal = summeZwischen(liste, Date.parse(a.zeit), Date.parse(b.zeit));
  if (lokal < 0.5) return null; // zu wenig Verbrauch dazwischen für einen sinnvollen Faktor
  return { faktor: (b.uni - a.uni) / lokal, uniDelta: b.uni - a.uni, lokalUsd: lokal, von: a.zeit, bis: b.zeit };
}

// ---- Auswertung ------------------------------------------------------------------------------
function auswerten(liste, opt = {}) {
  const utc = !!opt.utc;
  const jetzt = opt.jetzt || Date.now();
  const heute = tagSchluessel(jetzt, utc);
  const abgleich = opt.abgleich || { punkte: [] };
  const fb = faktorBerechnen(liste, abgleich.punkte);
  const faktor = opt.faktorManuell > 0 ? opt.faktorManuell : fb ? fb.faktor : 1;
  const kalibriert = opt.faktorManuell > 0 || !!fb;

  const tage = new Map();
  const leer = () => ({
    usd: 0, n: 0, kaltN: 0, kaltUsd: 0, out: 0, lesen: 0, schreiben: 0,
    kIn: 0, kOut: 0, kLesen: 0, kSchreiben: 0, projekte: new Map(),
  });
  for (const r of liste) {
    const k = tagSchluessel(r.t, utc);
    if (!tage.has(k)) tage.set(k, leer());
    const t = tage.get(k);
    const p = preisFuer(r.model, opt.preise || PREISE_STANDARD);
    t.usd += r.usd; t.n++;
    t.out += r.o; t.lesen += r.r; t.schreiben += r.w5 + r.w1;
    t.kIn += (r.i * p.in) / 1e6 + r.web * 0.01;
    t.kOut += (r.o * p.out) / 1e6;
    t.kLesen += (r.r * p.r) / 1e6;
    t.kSchreiben += (r.w5 * p.w5 + r.w1 * p.w1) / 1e6;
    if (r.kalt) {
      t.kaltN++;
      t.kaltUsd += (r.w5 * p.w5 + r.w1 * p.w1) / 1e6;
    }
    const pj = t.projekte.get(r.projekt) || { usd: 0, n: 0 };
    pj.usd += r.usd; pj.n++;
    t.projekte.set(r.projekt, pj);
  }
  const heuteDaten = tage.get(heute) || leer();

  // Konto-Schätzung: letzter Abgleichspunkt + seitdem lokal Verbrauchtes
  let konto = null;
  const punkte = abgleich.punkte;
  if (punkte.length) {
    const p = punkte[punkte.length - 1];
    const seit = summeZwischen(liste, Date.parse(p.zeit), Infinity);
    konto = { stand: p.uni + seit * faktor, basis: p.uni, basisZeit: p.zeit, seitUsd: seit };
  }

  const letzte = liste.length ? liste[liste.length - 1] : null;
  let cache = null;
  if (letzte) {
    const p = preisFuer(letzte.model, opt.preise || PREISE_STANDARD);
    const kontext = letzte.i + letzte.r + letzte.w5 + letzte.w1;
    // Cache-Dauer erkennen: letzter Schreibvorgang dieser Session mit 1-h- oder 5-min-Cache?
    let ttlMs = CACHE_TTL_MS;
    for (let k = liste.length - 1; k >= 0 && k > liste.length - 400; k--) {
      const r = liste[k];
      if (r.session !== letzte.session || r.w5 + r.w1 === 0) continue;
      if (r.w1 > 0) ttlMs = 3600e3;
      break;
    }
    cache = {
      zeit: letzte.t,
      ttlMs,
      alterMs: jetzt - letzte.t,
      restMs: ttlMs - (jetzt - letzte.t),
      projekt: letzte.projekt,
      kontext,
      neuaufbauUsd: (kontext * (ttlMs > CACHE_TTL_MS ? p.w1 : p.w5)) / 1e6,
      lesenUsd: (kontext * p.r) / 1e6,
    };
  }

  return { heute, heuteDaten, tage, faktor, kalibriert, faktorInfo: fb, konto, cache, utc };
}

module.exports = {
  PREISE_STANDARD, KALTSTART_SCHWELLE, CACHE_TTL_MS,
  Sammler, auswerten, abgleichLesen, abgleichSchreiben, abgleichDatei, standardOrdner,
  summeZwischen, tagSchluessel, preisFuer,
};

// ---- Kommandozeile: node kosten.js ------------------------------------------------------------
if (require.main === module) {
  (async () => {
    const s = new Sammler();
    const t0 = Date.now();
    await s.scannen();
    const liste = s.liste();
    const a = auswerten(liste, { abgleich: abgleichLesen() });
    const eur = (x) => (x * a.faktor).toFixed(2).replace('.', ',') + ' €';
    console.log(`Eingelesen: ${liste.length} Antworten in ${Date.now() - t0} ms`);
    console.log(`Faktor: 1 $ Listenpreis = ${a.faktor.toFixed(3)} € ${a.kalibriert ? '(kalibriert)' : '(unkalibriert)'}`);
    console.log(`Heute (${a.heute}): ${eur(a.heuteDaten.usd)}, ${a.heuteDaten.n} Antworten, Kontext-Neuaufbau ${a.heuteDaten.kaltN}x = ${eur(a.heuteDaten.kaltUsd)}`);
    for (const [p, v] of [...a.heuteDaten.projekte].sort((x, y) => y[1].usd - x[1].usd)) console.log(`   ${p}: ${eur(v.usd)} (${v.n})`);
    for (const k of [...a.tage.keys()].slice(-7)) console.log(`${k}: ${eur(a.tage.get(k).usd)}`);
    if (a.konto) console.log(`Uni-Konto geschätzt: ${a.konto.stand.toFixed(2)} (Abgleich ${a.konto.basisZeit}: ${a.konto.basis})`);
  })();
}
