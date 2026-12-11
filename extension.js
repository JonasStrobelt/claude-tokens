'use strict';
const vscode = require('vscode');
const K = require('./kosten');
const B = require('./bericht');

let sammler = null;
let sammlerOrdner = null;
let item, cacheItem, panel, timer, ticker;
let auswertung = null;
let laeuft = false;

// ---- Claude-Code-Einstellungen (~/.claude/settings.json): Cache-Dauer und Aufbewahrung ----------
const fs = require('fs');
const path = require('path');
const os = require('os');
const ccSettingsPfad = () => path.join(os.homedir(), '.claude', 'settings.json');

function ccLesen() {
  const p = ccSettingsPfad();
  if (!fs.existsSync(p)) return { daten: {}, ok: true };
  try {
    return { daten: JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')), ok: true };
  } catch (e) {
    return { daten: null, ok: false, fehler: e.message };
  }
}

// Aktuelle Cache-Dauer laut Einstellungen: '1h', '5m' oder undefined (= Standard)
function cacheEinstellung() {
  const { daten } = ccLesen();
  if (!daten) return undefined;
  return (daten.env && daten.env.CLAUDE_CODE_PROMPT_CACHE_TTL) || daten.promptCacheTtl;
}

// Ändert einzelne Schlüssel in ~/.claude/settings.json; alles andere bleibt, vorher Sicherungskopie.
async function ccSchreiben(aenderungen) {
  const { daten, ok, fehler } = ccLesen();
  const p = ccSettingsPfad();
  if (!ok) {
    const w = await vscode.window.showErrorMessage(
      `Die Claude-Code-Einstellungen sind kein gültiges JSON (${fehler}). Bitte zuerst reparieren.`, 'Datei öffnen');
    if (w) vscode.window.showTextDocument(await vscode.workspace.openTextDocument(p));
    return false;
  }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (fs.existsSync(p)) {
    const tag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const bak = `${p}.bak-claude-kosten-${tag}`;
    if (!fs.existsSync(bak)) fs.copyFileSync(p, bak);
  }
  for (const [k, v] of Object.entries(aenderungen)) {
    if (v === undefined) delete daten[k]; else daten[k] = v;
  }
  fs.writeFileSync(p, JSON.stringify(daten, null, 2) + '\n', 'utf8');
  return true;
}

async function cacheEinstellen() {
  const jetzt = cacheEinstellung();
  const wahl = await vscode.window.showQuickPick([
    { label: '1 Stunde', wert: '1h', description: jetzt === '1h' ? '(aktuell)' : 'empfohlen, wenn man öfter > 5 min pausiert',
      detail: 'Verlauf bleibt 60 min im günstigen Cache. Cache-Schreiben kostet dafür 2× statt 1,25× Input-Preis.' },
    { label: '5 Minuten', wert: '5m', description: jetzt === '5m' ? '(aktuell)' : '',
      detail: 'Standard bei API-Schlüssel. Günstiger nur bei Arbeit ohne Pausen.' },
    { label: 'Standard von Claude Code', wert: undefined, description: !jetzt ? '(aktuell)' : '',
      detail: 'Einstellung entfernen: 5 min bei API-Schlüssel, 1 h bei Claude-Abo.' },
  ], { title: 'Claude Code: Wie lange soll der Prompt-Cache halten?' });
  if (!wahl) return;
  if (!(await ccSchreiben({ promptCacheTtl: wahl.wert }))) return;
  const { daten } = ccLesen();
  if (daten && !(daten.cleanupPeriodDays >= 365)) {
    const v = await vscode.window.showInformationMessage(
      'Claude Code löscht Session-Protokolle standardmäßig nach 30 Tagen, damit verschwindet auch der Kosten-Verlauf. Ein Jahr aufbewahren?',
      'Ja, 1 Jahr', 'Nein');
    if (v === 'Ja, 1 Jahr') await ccSchreiben({ cleanupPeriodDays: 365 });
  }
  vscode.window.showInformationMessage(`Cache-Dauer: ${wahl.label}. Claude Code übernimmt das ab der nächsten Anfrage (kein Neustart nötig).`);
  aktualisieren();
}

// Beim ersten Start einmal nachfragen, wenn ein API-Schlüssel/Gateway genutzt wird und nichts eingestellt ist.
async function ersteNachfrage(ctx) {
  if (ctx.globalState.get('cacheNachfrageErledigt')) return;
  const { daten } = ccLesen();
  if (!daten || cacheEinstellung()) return;
  const env = daten.env || {};
  const api = env.ANTHROPIC_BASE_URL || env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY;
  if (!api) return; // Claude-Abo: dort ist 1 h ohnehin Standard
  const v = await vscode.window.showInformationMessage(
    'Claude-Kosten: Mit API-Schlüssel hält Claude Code den Prompt-Cache nur 5 Minuten. Nach jeder längeren Pause wird der ganze Verlauf teuer neu geschrieben. Mit 1 Stunde war es in Tests ca. 30 % günstiger. Einschalten?',
    'Ja, 1 Stunde', 'Später', 'Nicht mehr fragen');
  if (v === 'Ja, 1 Stunde') {
    if (await ccSchreiben({ promptCacheTtl: '1h' })) {
      const { daten: d2 } = ccLesen();
      if (d2 && !(d2.cleanupPeriodDays >= 365)) await ccSchreiben({ cleanupPeriodDays: 365 });
      vscode.window.showInformationMessage('1-Stunden-Cache und 1 Jahr Protokoll-Aufbewahrung eingeschaltet (Sicherungskopie liegt neben ~/.claude/settings.json).');
      aktualisieren();
    }
  }
  if (v === 'Ja, 1 Stunde' || v === 'Nicht mehr fragen') ctx.globalState.update('cacheNachfrageErledigt', true);
}

function cfg() {
  const c = vscode.workspace.getConfiguration('claudeKosten');
  return {
    limit: c.get('tageslimit', 10),
    warn: c.get('warnschwelle', 0.8),
    faktor: c.get('faktor', 0),
    utc: c.get('tagesgrenzeUtc', false),
    intervall: Math.max(10, c.get('intervallSekunden', 30)),
    cacheAnzeige: c.get('cacheAnzeige', true),
    ordner: c.get('projektOrdner', '') || K.standardOrdner(),
  };
}

async function aktualisieren() {
  if (laeuft) return;
  laeuft = true;
  try {
    const c = cfg();
    if (!sammler || sammlerOrdner !== c.ordner) {
      sammler = new K.Sammler(c.ordner);
      sammlerOrdner = c.ordner;
      item.text = '$(sync~spin) Claude-Kosten';
    }
    await sammler.scannen();
    const abgleich = K.abgleichLesen();
    auswertung = K.auswerten(sammler.liste(), { utc: c.utc, faktorManuell: c.faktor, abgleich });
    const a = auswertung;
    item.text = B.statusText(a, c);
    c.cacheTtl = cacheEinstellung();
    const md = new vscode.MarkdownString(B.tooltip(a, c));
    md.isTrusted = true;
    item.tooltip = md;
    const q = B.anteil(a, c);
    item.backgroundColor = q >= 1 ? new vscode.ThemeColor('statusBarItem.errorBackground')
      : q >= c.warn ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    cacheZeigen();
    if (panel) panel.webview.html = B.html(a, { limit: c.limit, abgleich, cacheTtl: c.cacheTtl });
  } catch (e) {
    item.text = '$(warning) Claude-Kosten';
    item.tooltip = 'Fehler beim Einlesen: ' + (e && e.message);
  } finally {
    laeuft = false;
  }
}

// Läuft alle 5 s ohne neues Einlesen: zählt nur den Cache-Countdown herunter.
function cacheZeigen() {
  if (!auswertung || !auswertung.cache) { cacheItem.hide(); return; }
  if (!cfg().cacheAnzeige) { cacheItem.hide(); return; }
  const c = auswertung.cache;
  const jetzt = Date.now();
  const a = { ...auswertung, cache: { ...c, alterMs: jetzt - c.zeit, restMs: c.ttlMs - (jetzt - c.zeit) } };
  const s = B.cacheStatus(a);
  if (!s) { cacheItem.hide(); return; }
  cacheItem.text = s.text;
  const md = new vscode.MarkdownString(s.tip + '\n\n[Cache-Dauer einstellen](command:claudeKosten.cacheEinstellen)');
  md.isTrusted = true;
  cacheItem.tooltip = md;
  cacheItem.show();
}

function detailsOeffnen() {
  if (panel) { panel.reveal(); return; }
  panel = vscode.window.createWebviewPanel('claudeKosten', 'Claude-Kosten', vscode.ViewColumn.Active, {
    enableScripts: false,
    enableCommandUris: true,
  });
  panel.onDidDispose(() => { panel = null; });
  if (auswertung) panel.webview.html = B.html(auswertung, { limit: cfg().limit, abgleich: K.abgleichLesen(), cacheTtl: cacheEinstellung() });
  aktualisieren();
}

async function abgleichEintragen() {
  const ein = await vscode.window.showInputBox({
    title: 'Abgleich mit dem Uni-Account',
    prompt: 'Aktueller Gesamtverbrauch dieses Schlüssels laut Uni-Account (z. B. 580,51)',
    placeHolder: '580,51',
    validateInput: (v) => (isFinite(parseFloat(v.replace(',', '.'))) ? null : 'Bitte eine Zahl eingeben'),
  });
  if (ein === undefined) return;
  const notiz = await vscode.window.showInputBox({ title: 'Notiz (optional)', prompt: 'z. B. „nach Mittagspause“', value: '' });
  await aktualisieren(); // erst alle Protokolle bis jetzt einlesen
  const j = K.abgleichLesen();
  j.punkte.push({ zeit: new Date().toISOString(), uni: parseFloat(ein.replace(',', '.')), notiz: notiz || '' });
  K.abgleichSchreiben(j);
  await aktualisieren();
  const fi = auswertung && auswertung.faktorInfo;
  vscode.window.showInformationMessage(fi
    ? `Abgleich gespeichert. Uni +${B.zahl(fi.uniDelta)} bei lokal +${B.zahl(fi.lokalUsd)} $ Listenpreis → 1 $ = ${B.zahl(fi.faktor, 3)} €.`
    : 'Abgleich gespeichert. Für einen Umrechnungsfaktor braucht es zwei Ablesungen mit Nutzung dazwischen.');
}

async function abgleichDateiOeffnen() {
  const p = K.abgleichDatei();
  if (!fs.existsSync(p)) K.abgleichSchreiben({ punkte: [] });
  const doc = await vscode.workspace.openTextDocument(p);
  vscode.window.showTextDocument(doc);
}

function activate(ctx) {
  item = vscode.window.createStatusBarItem('claudeKosten.heute', vscode.StatusBarAlignment.Right, 100);
  item.name = 'Claude-Kosten heute';
  item.command = 'claudeKosten.details';
  item.text = '$(sync~spin) Claude-Kosten';
  item.show();
  cacheItem = vscode.window.createStatusBarItem('claudeKosten.cache', vscode.StatusBarAlignment.Right, 99);
  cacheItem.name = 'Claude-Prompt-Cache';
  cacheItem.command = 'claudeKosten.details';

  ctx.subscriptions.push(
    item, cacheItem,
    vscode.commands.registerCommand('claudeKosten.details', detailsOeffnen),
    vscode.commands.registerCommand('claudeKosten.abgleich', abgleichEintragen),
    vscode.commands.registerCommand('claudeKosten.abgleichDatei', abgleichDateiOeffnen),
    vscode.commands.registerCommand('claudeKosten.cacheEinstellen', cacheEinstellen),
    vscode.commands.registerCommand('claudeKosten.aktualisieren', () => { sammler = null; return aktualisieren(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('claudeKosten')) return;
      starteTimer();
      aktualisieren();
    }),
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.fileName === K.abgleichDatei()) aktualisieren(); }),
    { dispose: () => { clearInterval(timer); clearInterval(ticker); } },
  );
  starteTimer();
  setTimeout(aktualisieren, 500);
  setTimeout(() => ersteNachfrage(ctx), 3000);
}

function starteTimer() {
  clearInterval(timer); clearInterval(ticker);
  timer = setInterval(aktualisieren, cfg().intervall * 1000);
  ticker = setInterval(cacheZeigen, 5000);
}

function deactivate() {}

module.exports = { activate, deactivate };
