@echo off
rem Installiert die Erweiterung Claude-Kosten in VS Code (Doppelklick genügt).
cd /d "%~dp0"
for %%f in (claude-kosten-*.vsix) do set VSIX=%%f
if "%VSIX%"=="" (
  echo Keine .vsix-Datei gefunden.
  pause
  exit /b 1
)
call code --install-extension "%VSIX%" --force
if errorlevel 1 (
  echo.
  echo Installation fehlgeschlagen. Alternativ in VS Code: Erweiterungen, "...", "Install from VSIX..."
) else (
  echo.
  echo Fertig. Jetzt VS Code neu laden: Strg+Shift+P, "Developer: Reload Window".
)
pause
