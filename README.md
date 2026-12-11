# Claude-Kosten (VS-Code-Erweiterung)

🇬🇧 **English version: [README.en.md](README.en.md)**

Zeigt unten rechts in der VS-Code-Statusleiste, wie viel **Claude Code heute über alle Projekte**
verbraucht hat, z. B. `~3,40 € / 10 €`, und daneben, ob der Prompt-Cache der letzten Session noch
warm ist (`Cache 42:10` bzw. `❄ Cache kalt`). Klick → Detailansicht mit 30-Tage-Verlauf, Projekten
und Kostenarten. Außerdem lässt sich die **Cache-Dauer von Claude Code (5 min / 1 h) per Klick**
einstellen, was bei API-Schlüsseln (z. B. über die Uni Potsdam) viel Geld sparen kann.

Gedacht für Claude Code mit API-Schlüssel (Bezahlung pro Token), z. B. über das KI-Gateway der
Uni Potsdam mit Tageslimit. Läuft komplett lokal, schickt keine Daten irgendwohin.

---

## Installation

### Variante A: ohne Git (am einfachsten)
1. Auf der GitHub-Seite dieses Repos oben auf den grünen Knopf **Code** → **Download ZIP**.
2. ZIP entpacken, z. B. nach `Dokumente\Claude-Kosten`.
3. Im entpackten Ordner **`installieren.cmd`** doppelklicken. Es öffnet sich ein schwarzes
   Fenster; bei „Fertig“ eine Taste drücken.
   *Falls das nicht klappt:* In VS Code links auf das Erweiterungen-Symbol (vier Quadrate) →
   oben rechts `…` → *Install from VSIX…* → die Datei `claude-kosten-<version>.vsix` wählen.
4. VS Code neu laden: Befehlspalette (siehe unten) → `Developer: Reload Window` → Enter.
   Unten rechts erscheint jetzt z. B. `~0,00 € / 10 €`.

### Variante B: mit Git (einfacher für Updates)
```
git clone https://github.com/JonasStrobelt/claude-tokens.git
```
Dann im Ordner `installieren.cmd` doppelklicken. **Update:** `git pull`, nochmal
`installieren.cmd`, VS Code neu laden.

### Befehlspalette
`Strg+Shift+P` (alle drei Tasten gleichzeitig) öffnet oben die **Befehlspalette**. Sie sieht aus
wie die Suchleiste, aber im Eingabefeld steht ein **`>`** am Anfang. Dahinter den Namen eines
Befehls tippen, z. B. `reload window` oder `Claude-Kosten`, mit den Pfeiltasten wählen, Enter.
Fehlt das `>` (dann ist es die Dateisuche, `Strg+P`), einfach selbst `>` eintippen.

---

## Einrichtung nach der Installation

### 1. Cache-Dauer auf 1 Stunde (wird beim ersten Start angeboten)
Claude Code schickt bei jeder Antwort den ganzen bisherigen Gesprächsverlauf erneut mit. Aus dem
**Prompt-Cache** ist das billig. Mit API-Schlüssel hält der Cache aber standardmäßig nur
**5 Minuten**: Nach jeder längeren Pause (Plots prüfen, Kaffee) wird der ganze Verlauf neu und
25-mal so teuer geschrieben. Mit **1 Stunde** war es in einem Test über 14 Tage ca. **30 % günstiger**.

- Beim ersten Start fragt die Erweiterung, ob sie das einschalten soll → **Ja, 1 Stunde**.
- Später ändern: Befehlspalette → `Claude-Kosten: Cache-Dauer einstellen`, oder im Tooltip der
  Cache-Anzeige auf *Cache-Dauer einstellen* klicken.
- Die Erweiterung trägt dafür `"promptCacheTtl": "1h"` in `~/.claude/settings.json` ein (vorher
  Sicherungskopie daneben, alles andere bleibt unverändert). Claude Code übernimmt das ab der
  nächsten Anfrage, ohne Neustart.
- Optional, wird mit angeboten: `"cleanupPeriodDays": 365`. Claude Code löscht seine
  Session-Protokolle sonst nach 30 Tagen, und damit auch den Kosten-Verlauf.
- **Prüfen:** Nach der nächsten Antwort zeigt die Cache-Anzeige `Cache 59:…` statt `Cache 4:…`.
  Bleibt es bei 5 Minuten, reicht das Gateway die Einstellung nicht durch (das Uni-Potsdam-Gateway
  tut es, getestet im Nov. 2026).
- Abwägung: Schreiben in den Cache kostet mit 1 h das 2-fache statt 1,25-fache des Input-Preises.
  Wer durchgehend ohne Pausen arbeitet, fährt mit 5 min minimal günstiger.

### 2. Abgleich mit dem Uni-Account (für echte Euro-Werte)
Die Erweiterung rechnet mit den offiziellen Anthropic-Listenpreisen in Dollar. Was die Uni
tatsächlich abrechnet, sieht man nur im Uni-Account, und zwar als **Gesamtverbrauch pro Schlüssel**.
1. Im Uni-Account den aktuellen Gesamtverbrauch ablesen.
2. Befehlspalette → `Claude-Kosten: Uni-Stand eintragen` → Zahl eingeben (Komma oder Punkt geht).
3. Nach einigen Stunden Arbeit und einer Pause von ca. 15 min dasselbe noch einmal.
   Ab dann rechnet die Anzeige mit dem Umrechnungsfaktor (Zuwachs Uni ÷ Zuwachs lokal).

Die Ablesungen liegen in `~/.claude/claude-kosten-abgleich.json` (pro Rechner, von Hand änderbar).

### 3. Ein Schlüssel pro Rechner (empfohlen)
Gezählt wird nur Claude Code **auf dem jeweiligen Rechner**. Wer am Laptop und am Uni-PC arbeitet,
erzeugt am besten im Uni-Account für jeden Rechner einen eigenen Schlüssel. Dann zeigt der
Uni-Account beide getrennt, und der Abgleich passt genau. Der Schlüssel steht in
`%USERPROFILE%\.claude\settings.json` unter `"env"`.

### 4. Tageslimit anpassen
Standard ist 10 € (Uni Potsdam, seit Dezember 2026; vorher 50 €). Ändern: `Strg+,` → nach „Claude-Kosten“ suchen. Dort auch:
Warnschwelle (gelb ab 80 %), fester Umrechnungsfaktor, Tagesgrenze UTC, Cache-Anzeige an/aus.

---

## Wie es rechnet
- Claude Code speichert jede Session mit Token-Zahlen in `~/.claude/projects/**/*.jsonl`
  (alle Projekte, Terminal und VS-Code-Erweiterung). Die Erweiterung liest diese Dateien nur
  (nur neu angehängte Teile, alle 30 s) und rechnet mit Anthropic-Listenpreisen
  (Stand Okt. 2026, in `kosten.js` anpassbar).
- „Kontext-Neuaufbau“ = Anfragen, bei denen mehr als 30.000 Tokens neu in den Cache geschrieben
  wurden: Session-Start oder Pause länger als die Cache-Dauer.

## Für Entwickler
Quellcode: `kosten.js` (Einlesen, Preise, Auswertung), `bericht.js` (Texte, Detailansicht),
`extension.js` (VS-Code-Anbindung). Keine Abhängigkeiten, kein Build-Schritt außer dem Packen:
`py build_vsix.py` erzeugt `claude-kosten-<version>.vsix` (Version in `package.json`).
Test ohne VS Code: `node kosten.js`.
