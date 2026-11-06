'use strict';
// Anzeige: Statusleisten-Text, Tooltip (Markdown) und Detailansicht (HTML). Ohne VS-Code-Abhängigkeit.

const { tagSchluessel } = require('./kosten');

const zahl = (x, st = 2) =>
  x.toLocaleString('de-DE', { minimumFractionDigits: st, maximumFractionDigits: st });
const eurW = (a, usd, st = 2) => zahl(usd * a.faktor, st) + ' €';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const datumKurz = (k) => `${k.slice(8, 10)}.${k.slice(5, 7)}.`;
const uhrzeit = (iso) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const cacheText = (ttl) => (ttl === '1h' ? '1 Stunde' : ttl === '5m' ? '5 Minuten' : 'Standard (5 min bei API-Schlüssel)');

function statusText(a, opt) {
  return `$(pulse) ~${zahl(a.heuteDaten.usd * a.faktor)} € / ${zahl(opt.limit, 0)} €`;
}

function anteil(a, opt) {
  return opt.limit > 0 ? (a.heuteDaten.usd * a.faktor) / opt.limit : 0;
}

function tooltip(a, opt) {
  const h = a.heuteDaten;
  const heuteEur = h.usd * a.faktor;
  const z = [];
  z.push(`**Claude-Kosten heute** (${datumKurz(a.heute)}, Tag ab 0 Uhr ${a.utc ? 'UTC' : 'Ortszeit'})`, '');
  z.push(`**~${zahl(heuteEur)} € von ${zahl(opt.limit, 0)} €** (${Math.round((heuteEur / opt.limit) * 100)} %), noch ~${zahl(Math.max(0, opt.limit - heuteEur))} € frei`, '');
  const pj = [...h.projekte].sort((x, y) => y[1].usd - x[1].usd);
  if (pj.length) {
    z.push('| Projekt | Antworten | € |', '|---|--:|--:|');
    for (const [p, v] of pj) z.push(`| ${p.replace(/\|/g, '/')} | ${v.n} | ${eurW(a, v.usd)} |`);
    z.push('');
  }
  if (h.kaltN) z.push(`Davon Kontext-Neuaufbau (Session-Start oder Pause länger als Cache-Dauer): ${h.kaltN}× = ${eurW(a, h.kaltUsd)}`, '');
  if (a.konto) z.push(`Uni-Konto geschätzt: **~${zahl(a.konto.stand)}** (Abgleich ${uhrzeit(a.konto.basisZeit)}: ${zahl(a.konto.basis)})`, '');
  z.push(a.kalibriert
    ? `Umrechnung: 1 $ Listenpreis = ${zahl(a.faktor, 3)} € (aus Abgleich)`
    : 'Umrechnung: noch **unkalibriert** (1 $ Listenpreis = 1 €). Später Uni-Stand eintragen.', '');
  z.push(`Prompt-Cache: **${cacheText(opt.cacheTtl)}** · [ändern](command:claudeKosten.cacheEinstellen)`, '');
  z.push('_Nur Claude-Code-Sessions auf diesem Rechner._', '');
  z.push('[Details](command:claudeKosten.details) · [Uni-Stand eintragen](command:claudeKosten.abgleich) · [Neu einlesen](command:claudeKosten.aktualisieren)');
  return z.join('\n');
}

function cacheStatus(a) {
  const c = a.cache;
  if (!c || c.alterMs > 3 * 3600e3) return null;
  const warm = c.restMs > 0;
  const ttl = c.ttlMs >= 3600e3 ? '60 min' : '5 min';
  const text = warm ? `$(flame) Cache ${mmss(c.restMs)}` : '❄ Cache kalt';
  const tip = [
    `**Prompt-Cache der letzten Session** (Projekt ${c.projekt}, Cache-Dauer ${ttl})`, '',
    `Letzte Antwort vor ${mmss(c.alterMs)} min, Kontext ~${zahl(c.kontext / 1000, 0)}k Tokens.`, '',
    warm
      ? `Noch ca. ${mmss(c.restMs)} min warm: Die nächste Anfrage liest den Kontext günstig aus dem Cache (~${eurW(a, c.lesenUsd)}).`
      : `Cache abgelaufen (${ttl} ohne Anfrage): Die nächste Anfrage schreibt den ganzen Kontext neu (~${eurW(a, c.neuaufbauUsd)} statt ~${eurW(a, c.lesenUsd)}).`,
    '', `_Ungefähre Anzeige; jede Anfrage startet die ${ttl} neu._`,
  ];
  return { text, tip: tip.join('\n'), warm };
}

function html(a, opt) {
  const f = a.faktor;
  const h = a.heuteDaten;
  const heuteEur = h.usd * f;
  // 30 Tage bis heute, auch Tage ohne Nutzung
  const tage = [];
  const jetzt = Date.now();
  for (let i = 29; i >= 0; i--) {
    const k = tagSchluessel(jetzt - i * 864e5, a.utc);
    if (tage.length && tage[tage.length - 1].k === k) continue;
    const t = a.tage.get(k);
    tage.push({ k, ges: t ? t.usd * f : 0, kalt: t ? t.kaltUsd * f : 0, n: t ? t.n : 0, kaltN: t ? t.kaltN : 0 });
  }
  const max = Math.max(opt.limit, ...tage.map((t) => t.ges)) * 1.1;
  const pct = (x) => ((x / max) * 100).toFixed(2) + '%';
  const balken = tage.map((t, i) => {
    const rest = t.ges - t.kalt;
    const tip = `${datumKurz(t.k)}: ${zahl(t.ges)} € · ${t.n} Antworten` + (t.kalt ? ` · davon Kontext-Neuaufbau ${zahl(t.kalt)} € (${t.kaltN}×)` : '');
    const label = i % 5 === 4 || i === tage.length - 1 ? `<span class="xl">${datumKurz(t.k)}</span>` : '';
    return `<div class="col${t.k === a.heute ? ' heute' : ''}" title="${esc(tip)}">` +
      (rest > 0 ? `<div class="seg s1" style="height:${pct(rest)}"></div>` : '') +
      (t.kalt > 0 ? `<div class="seg s2" style="height:${pct(t.kalt)}"></div>` : '') +
      `${label}</div>`;
  }).join('');

  // Projekte: heute und 30 Tage
  const pj30 = new Map();
  for (const t of tage) {
    const d = a.tage.get(t.k);
    if (!d) continue;
    for (const [p, v] of d.projekte) {
      const x = pj30.get(p) || { usd: 0, n: 0 };
      x.usd += v.usd; x.n += v.n; pj30.set(p, x);
    }
  }
  const tabelle = (map) => {
    const zeilen = [...map].sort((x, y) => y[1].usd - x[1].usd);
    const summe = zeilen.reduce((s, [, v]) => s + v.usd, 0) || 1;
    if (!zeilen.length) return '<p class="muted">Noch keine Nutzung.</p>';
    return `<table><tr><th>Projekt</th><th class="r">Antworten</th><th class="r">€</th><th>Anteil</th></tr>` +
      zeilen.map(([p, v]) => `<tr><td>${esc(p)}</td><td class="r">${v.n}</td><td class="r">${zahl(v.usd * f)}</td>` +
        `<td><div class="mini"><div style="width:${((v.usd / summe) * 100).toFixed(1)}%"></div></div></td></tr>`).join('') + '</table>';
  };

  const arten = [
    ['Output (Text, den Claude schreibt)', h.kOut],
    ['Kontext aus dem Cache lesen', h.kLesen],
    ['Kontext in den Cache schreiben', h.kSchreiben],
    ['Neuer Input (ohne Cache)', h.kIn],
  ];
  const artenSumme = arten.reduce((s, x) => s + x[1], 0) || 1;
  const tokenM = (x) => zahl(x / 1e6, 2);

  const punkte = (opt.abgleich && opt.abgleich.punkte) || [];
  const fi = a.faktorInfo;

  return `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Claude-Kosten</title><style>
:root{--fg:var(--vscode-foreground,#ccc);--muted:var(--vscode-descriptionForeground,#999);
--bg:var(--vscode-editor-background,#1e1e1e);--line:var(--vscode-widget-border,rgba(128,128,128,.3));
--c1:var(--vscode-charts-blue,#3794ff);--c2:var(--vscode-charts-orange,#d18616);--link:var(--vscode-textLink-foreground,#3794ff)}
body{font-family:var(--vscode-font-family,system-ui,sans-serif);font-size:13px;color:var(--fg);background:var(--bg);padding:16px 24px 40px;max-width:980px;margin:0 auto}
h1{font-size:20px;margin:0 0 2px}h2{font-size:14px;margin:28px 0 8px}
.muted{color:var(--muted)}a{color:var(--link)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:16px}
.kpi{border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.kpi .v{font-size:24px;font-weight:600;font-variant-numeric:tabular-nums}.kpi .l{color:var(--muted);font-size:12px;margin-bottom:4px}
.meter{height:6px;background:var(--line);border-radius:3px;margin-top:8px;overflow:hidden}.meter>div{height:100%;background:var(--c1);border-radius:3px}
.chart{position:relative;height:200px;display:flex;align-items:flex-end;gap:3px;border-bottom:1px solid var(--line);margin:8px 0 28px}
.col{flex:1;height:100%;display:flex;flex-direction:column-reverse;gap:2px;position:relative;cursor:default}
.col:hover{background:rgba(128,128,128,.12)}
.seg{width:100%;min-height:1px}.s1{background:var(--c1)}.s2{background:var(--c2)}
.col .seg:last-of-type{border-radius:4px 4px 0 0}
.col.heute::after{content:"";position:absolute;inset:0;outline:1px dashed var(--muted);outline-offset:1px;pointer-events:none}
.xl{position:absolute;bottom:-20px;left:50%;transform:translateX(-50%);font-size:11px;color:var(--muted);white-space:nowrap}
.limit{position:absolute;left:0;right:0;border-top:1px dashed var(--muted);pointer-events:none}
.limit span{position:absolute;left:0;top:-17px;font-size:11px;color:var(--muted)}
.legende{display:flex;gap:16px;font-size:12px;color:var(--muted)}.legende i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
table{border-collapse:collapse;width:100%}th,td{padding:4px 8px;border-bottom:1px solid var(--line);text-align:left}
th{color:var(--muted);font-weight:normal;font-size:12px}.r{text-align:right;font-variant-numeric:tabular-nums}
.mini{height:6px;background:var(--line);border-radius:3px;min-width:80px}.mini>div{height:100%;background:var(--c1);border-radius:3px}
.zwei{display:grid;grid-template-columns:1fr 1fr;gap:24px}@media(max-width:700px){.zwei{grid-template-columns:1fr}}
.box{border-left:3px solid var(--c2);padding:6px 12px;margin:8px 0;color:var(--fg)}
code{font-family:var(--vscode-editor-font-family,monospace)}
</style></head><body>
<h1>Claude-Kosten</h1>
<div class="muted">Nur Claude-Code-Sessions auf diesem Rechner · Stand ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} · Schätzung aus Listenpreisen${a.kalibriert ? ', mit Uni-Abgleich umgerechnet' : ', noch nicht mit dem Uni-Account abgeglichen'}</div>

<div class="kpis">
 <div class="kpi"><div class="l">Heute verbraucht</div><div class="v">~${zahl(heuteEur)} €</div>
  <div class="meter"><div style="width:${Math.min(100, (heuteEur / opt.limit) * 100).toFixed(1)}%"></div></div>
  <div class="muted" style="margin-top:4px">von ${zahl(opt.limit, 0)} € Tageslimit · noch ~${zahl(Math.max(0, opt.limit - heuteEur))} €</div></div>
 <div class="kpi"><div class="l">Antworten heute</div><div class="v">${h.n}</div>
  <div class="muted">davon ${h.kaltN}× Kontext neu aufgebaut (${zahl(h.kaltUsd * f)} €)</div></div>
 <div class="kpi"><div class="l">Uni-Konto geschätzt</div><div class="v">${a.konto ? '~' + zahl(a.konto.stand) : '–'}</div>
  <div class="muted">${a.konto ? `Abgleich ${uhrzeit(a.konto.basisZeit)}: ${zahl(a.konto.basis)}` : 'Noch kein Abgleich'}</div></div>
</div>

<h2>Letzte 30 Tage</h2>
<div class="legende"><span><i style="background:var(--c1)"></i>Laufende Nutzung</span><span><i style="background:var(--c2)"></i>Kontext-Neuaufbau nach Pausen</span></div>
<div class="chart">${balken}<div class="limit" style="bottom:${pct(opt.limit)}"><span>Tageslimit ${zahl(opt.limit, 0)} €</span></div></div>

<div class="zwei">
 <div><h2>Projekte heute</h2>${tabelle(h.projekte)}</div>
 <div><h2>Projekte, 30 Tage</h2>${tabelle(pj30)}</div>
</div>

<h2>Wofür heute bezahlt wurde</h2>
<table><tr><th>Art</th><th class="r">Mio. Tokens</th><th class="r">€</th><th>Anteil</th></tr>
<tr><td>${arten[0][0]}</td><td class="r">${tokenM(h.out)}</td><td class="r">${zahl(h.kOut * f)}</td><td><div class="mini"><div style="width:${((h.kOut / artenSumme) * 100).toFixed(1)}%"></div></div></td></tr>
<tr><td>${arten[1][0]}</td><td class="r">${tokenM(h.lesen)}</td><td class="r">${zahl(h.kLesen * f)}</td><td><div class="mini"><div style="width:${((h.kLesen / artenSumme) * 100).toFixed(1)}%"></div></div></td></tr>
<tr><td>${arten[2][0]}</td><td class="r">${tokenM(h.schreiben)}</td><td class="r">${zahl(h.kSchreiben * f)}</td><td><div class="mini"><div style="width:${((h.kSchreiben / artenSumme) * 100).toFixed(1)}%"></div></div></td></tr>
<tr><td>${arten[3][0]}</td><td class="r">–</td><td class="r">${zahl(h.kIn * f)}</td><td><div class="mini"><div style="width:${((h.kIn / artenSumme) * 100).toFixed(1)}%"></div></div></td></tr>
</table>
<div class="box">Bei jeder Antwort liest Claude den ganzen bisherigen Gesprächsverlauf erneut. Aus dem Cache ist das
günstig (Opus 5.5: 0,20 $ pro Mio. Tokens). Ohne Anfrage verfällt der Cache nach 5 Minuten (Standard bei API-Schlüssel)
bzw. 60 Minuten (Einstellung <code>promptCacheTtl: "1h"</code>), und der Verlauf wird neu geschrieben
(5 $ bzw. 8 $ pro Mio. Tokens, also 25- bis 40-mal so teuer wie Lesen). Lange Sessions mit vielen Pausen kosten deshalb am meisten.</div>
<p>Eingestellte Cache-Dauer: <b>${cacheText(opt.cacheTtl)}</b>${a.cache ? ` · zuletzt beobachtet: ${a.cache.ttlMs >= 3600e3 ? '60 min' : '5 min'}` : ''}
· <a href="command:claudeKosten.cacheEinstellen">ändern</a>${opt.cacheTtl === '1h' && a.cache && a.cache.ttlMs < 3600e3 ? '<br><span class="muted">Hinweis: eingestellt ist 1 h, beobachtet 5 min. Entweder gab es seit der Umstellung noch keine Anfrage, oder das Gateway reicht die Einstellung nicht durch.</span>' : ''}</p>

<h2>Abgleich mit dem Uni-Account</h2>
<p>${fi ? `Umrechnung: Uni +${zahl(fi.uniDelta)} bei lokal +${zahl(fi.lokalUsd)} $ Listenpreis (${uhrzeit(fi.von)} bis ${uhrzeit(fi.bis)}) → <b>1 $ = ${zahl(fi.faktor, 3)} €</b>.`
    : a.kalibriert ? `Umrechnungsfaktor manuell gesetzt: ${zahl(a.faktor, 3)}.`
      : 'Noch kein Umrechnungsfaktor: Dafür braucht es zwei Ablesungen des Uni-Stands mit etwas Nutzung dazwischen.'}</p>
<table><tr><th>Zeitpunkt</th><th class="r">Uni-Stand</th><th>Notiz</th></tr>
${punkte.map((p) => `<tr><td>${uhrzeit(p.zeit)}</td><td class="r">${zahl(p.uni)}</td><td>${esc(p.notiz || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Keine Ablesung</td></tr>'}
</table>
<p><a href="command:claudeKosten.abgleich">Aktuellen Uni-Stand eintragen</a> · <a href="command:claudeKosten.abgleichDatei">Abgleich-Datei öffnen</a></p>
<p class="muted">Tipp: Den Uni-Stand am besten nach einer Pause von 15+ min ablesen, falls das Uni-Konto verzögert aktualisiert.
Preise: Anthropic-Listenpreise (Okt. 2026), Cache-Schreiben 1,25× Input.</p>
</body></html>`;
}

module.exports = { statusText, tooltip, cacheStatus, html, anteil, zahl };
