# NT Draw

Ritverktyg för träprofiler (Norsjö Trä AB), som Windows-program.

- `app/index.html` – själva verktyget (samma fil som NT Ritverktyget i Claude, med PNG-export och lokala PDF-bibliotek).
- `app/vendor/` – jsPDF 4.2.1 och svg2pdf.js 2.9.0 läggs in automatiskt vid bygget (`scripts/prepare.js`), så att PDF fungerar utan internet.
- `main.js` – fönster, meny, "Spara som"-dialog och automatiska uppdateringar.

## Spara och öppna ritningar

**Arkiv → Spara ritning (Ctrl+S)** sparar två filer i ritningens egen mapp:

```
<ritningsmapp>\P-1042\P-1042_rev-A.json   ← originalet, öppnas och redigeras i NT Draw
<ritningsmapp>\P-1042\P-1042_rev-A.pdf    ← för hyvlarna, utskrift och NT-systemet
```

- Ritningsnummer (Ritnr) och revision (Rev) i ritningshuvudet måste vara ifyllda.
- En ny revision läggs till bredvid de gamla. Finns revisionen redan frågar programmet innan den skrivs över.
- Ritningsmappen är som standard `Dokument\NT Draw ritningar`. Byt under **Arkiv → Välj ritningsmapp…**, t.ex. till arbetsgruppens SharePoint-bibliotek (synkat via OneDrive). Valet gäller per dator.
- **Arkiv → Öppna ritning (Ctrl+O)**: välj JSON-filen eller PDF:en – väljer man PDF:en öppnas JSON-filen bredvid den. En PDF utan sin JSON-fil går inte att redigera.

### Filformatet (JSON)

Vanlig text (UTF-8) som går att läsa även utan NT Draw. Mått i millimeter.

- `version` – formatversion (nu 1). NT Draw vägrar öppna filer med högre version än den känner till; uppdatera programmet då.
- `pts` – profilens hörnpunkter i ordning: `x`, `y` (mm), `r` radie, `c` fas, `s` ytbehandling för sträckan (`rillad`, `paintcutter`, `hyvlad`, `finsagad` eller tom).
- `closed` – om profilen är sluten. `L` – längd i mm (för 3D-vyn).
- `title` – ritningshuvudet: `benamning`, `kund`, `forfragan`, `material`, `ritadAv`, `datum`, `ritnr`, `rev`, `anm`.
- `kutter` – kutteruppställning (`rows` med `verktyg`/`schims`, `ovrigt`). `dim` – måttsättningsinställningar. `sheet`, `hidden`, `finger`, `lock` – visningsinställningar.

Ändras formatet: höj `FORMAT_VERSION` i `app/index.html` och lägg till omvandling från den gamla versionen i `loadDoc`, så att gamla ritningar alltid går att öppna.

## Installera (kollegor)

1. Gå till **Releases** på GitHub och ladda ned `NT-Draw-Setup-x.y.z.exe`.
2. Kör filen. Windows kan visa "Windows skyddade datorn" eftersom programmet inte är kodsignerat: klicka **Mer info → Kör ändå**.
3. NT Draw finns sedan på skrivbordet och i startmenyn. Nya versioner hämtas automatiskt.

## Ge ut en ny version

1. Ersätt `app/index.html` med den nya versionen av verktyget.
2. Höj `version` i `package.json` (t.ex. 1.0.0 → 1.0.1).
3. Gå till fliken **Actions** → **Bygg och publicera** → **Run workflow**.
4. Efter ca 5–10 minuter ligger installationsfilen under **Releases**. Installerade program uppdaterar sig vid nästa start.

## Utveckla lokalt

```
npm install
npm start
```
