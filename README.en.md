# Claude-Kosten (VS Code extension)

🇩🇪 **Deutsche Version: [README.md](README.md)**

Shows in the VS Code status bar (bottom right) how much **Claude Code has used today across all
projects**, e.g. `~3,40 € / 10 €`, and next to it whether the prompt cache of the last session is
still warm (`Cache 42:10` or `❄ Cache kalt` = cold). Click → detail view with a 30-day history,
projects and cost types. You can also **switch Claude Code's cache duration (5 min / 1 h) with one
click**, which can save a lot of money with API keys (e.g. via Uni Potsdam).

Made for Claude Code with an API key (pay per token), e.g. through the Uni Potsdam AI gateway with
a daily limit. Runs entirely locally and sends no data anywhere.

> Note: the extension's interface (status bar, dialogs, detail view) is in German.
> The key terms: *heute* = today, *Tageslimit* = daily limit, *Kontext-Neuaufbau* = context
> rebuild (cache miss), *Uni-Stand eintragen* = enter uni account balance, *Cache-Dauer* = cache duration.

---

## Installation

### Option A: without Git (easiest)
1. On this repo's GitHub page, click the green **Code** button → **Download ZIP**.
2. Unzip it, e.g. to `Documents\Claude-Kosten`.
3. In the unzipped folder, double-click **`installieren.cmd`**. A black window opens; press any
   key when it says "Fertig" (done).
   *If that doesn't work:* in VS Code click the Extensions icon on the left (four squares) →
   `…` at the top right → *Install from VSIX…* → choose `claude-kosten-<version>.vsix`.
4. Reload VS Code: Command Palette (see below) → `Developer: Reload Window` → Enter.
   You should now see e.g. `~0,00 € / 10 €` at the bottom right.

### Option B: with Git (easier updates)
```
git clone https://github.com/JonasStrobelt/claude-tokens.git
```
Then double-click `installieren.cmd` in the folder. **Update:** `git pull`, run
`installieren.cmd` again, reload VS Code.

### Command Palette
`Ctrl+Shift+P` (all three keys at once) opens the **Command Palette** at the top. It looks like the
search bar, but the input starts with a **`>`**. Type the name of a command after it, e.g.
`reload window` or `Claude-Kosten`, pick it with the arrow keys, press Enter.
If there is no `>` (that's file search, `Ctrl+P`), just type `>` yourself.

---

## Setup after installation

### 1. Cache duration of 1 hour (offered on first start)
With every answer, Claude Code re-sends the entire conversation so far. Reading it from the
**prompt cache** is cheap. With an API key, however, the cache only lasts **5 minutes** by default:
after every longer break (checking plots, coffee) the whole conversation is written again at
25 times the price. With **1 hour** it was about **30 % cheaper** in a 14-day test.

- On first start the extension asks whether to turn this on → **Ja, 1 Stunde** (yes, 1 hour).
- To change it later: Command Palette → `Claude-Kosten: Cache-Dauer einstellen`, or click
  *Cache-Dauer einstellen* in the tooltip of the cache indicator.
- The extension writes `"promptCacheTtl": "1h"` to `~/.claude/settings.json` (backup copy first,
  nothing else is changed). Claude Code picks it up from the next request, no restart needed.
- Optional, offered at the same time: `"cleanupPeriodDays": 365`. Otherwise Claude Code deletes
  its session logs after 30 days, and with them the cost history.
- **Check:** after the next answer, the cache indicator shows `Cache 59:…` instead of `Cache 4:…`.
  If it stays at 5 minutes, your gateway does not pass the setting through (the Uni Potsdam
  gateway does, tested Nov 2026).
- Trade-off: with 1 h, writing to the cache costs 2× instead of 1.25× the input price. If you work
  continuously without breaks, 5 min is slightly cheaper.

### 2. Calibrating against the uni account (for real euro values)
The extension calculates with Anthropic's official list prices in US dollars. What the university
actually bills is only visible in the uni account, as the **total spend per key**.
1. Read the current total spend in the uni account.
2. Command Palette → `Claude-Kosten: Uni-Stand eintragen` → enter the number (comma or dot).
3. After a few hours of work and a break of ~15 min, do the same again.
   From then on, the display uses the conversion factor (increase uni ÷ increase local).

Readings are stored in `~/.claude/claude-kosten-abgleich.json` (per computer, editable by hand).

### 3. One key per computer (recommended)
Only Claude Code **on the respective computer** is counted. If you work on a laptop and an office
PC, create a separate key for each in the uni account. The uni account then shows them separately
and the calibration matches exactly. The key is in `%USERPROFILE%\.claude\settings.json` under `"env"`.

### 4. Adjusting the daily limit
Default is 10 € (Uni Potsdam, since December 2026; previously 50 €). To change: `Ctrl+,` → search for "Claude-Kosten". Also there:
warning threshold (yellow from 80 %), fixed conversion factor, UTC day boundary, cache indicator on/off.

---

## How it calculates
- Claude Code stores every session with token counts in `~/.claude/projects/**/*.jsonl` (all
  projects, terminal and VS Code extension). The extension only reads these files (only newly
  appended parts, every 30 s) and uses Anthropic list prices (as of Oct 2026, adjustable in `kosten.js`).
- "Kontext-Neuaufbau" (context rebuild) = requests that wrote more than 30,000 tokens to the cache:
  session start or a break longer than the cache duration.

## For developers
Source: `kosten.js` (reading, prices, evaluation), `bericht.js` (texts, detail view), `extension.js`
(VS Code integration). No dependencies, no build step except packaging: `py build_vsix.py` creates
`claude-kosten-<version>.vsix` (version in `package.json`). Test without VS Code: `node kosten.js`.
