"""Packt die Erweiterung als .vsix (ZIP-Format), ohne Node-Werkzeuge wie vsce. Aufruf: py build_vsix.py"""
import json
import pathlib
import zipfile

ORDNER = pathlib.Path(__file__).parent
DATEIEN = ["package.json", "extension.js", "kosten.js", "bericht.js", "README.md", "README.en.md"]

# BOM entfernen (VS Code verträgt package.json mit BOM schlecht), dann einlesen
roh = (ORDNER / "package.json").read_text(encoding="utf-8-sig")
(ORDNER / "package.json").write_text(roh, encoding="utf-8")
pkg = json.loads(roh)
ziel = ORDNER / f"{pkg['name']}-{pkg['version']}.vsix"
for alt in ORDNER.glob(f"{pkg['name']}-*.vsix"):  # nur die aktuelle Version behalten
    if alt != ziel:
        alt.unlink()

manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="{pkg['name']}" Version="{pkg['version']}" Publisher="{pkg['publisher']}" />
    <DisplayName>{pkg['displayName']}</DisplayName>
    <Description xml:space="preserve">{pkg['description']}</Description>
    <Tags></Tags>
    <Categories>Other</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{pkg['engines']['vscode']}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="{','.join(pkg['extensionKind'])}" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
  </Assets>
</PackageManifest>
"""

content_types = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
"""

with zipfile.ZipFile(ziel, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("extension.vsixmanifest", manifest)
    z.writestr("[Content_Types].xml", content_types)
    for name in DATEIEN:
        z.write(ORDNER / name, f"extension/{name}")
print("Gebaut:", ziel)
