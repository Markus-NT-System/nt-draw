# NT Draw

Ritverktyg för träprofiler (Norsjö Trä AB), som Windows-program.

- `app/index.html` – själva verktyget (samma fil som NT Ritverktyget i Claude, med PNG-export och lokala PDF-bibliotek).
- `app/vendor/` – jsPDF 4.2.1 och svg2pdf.js 2.9.0 läggs in automatiskt vid bygget (`scripts/prepare.js`), så att PDF fungerar utan internet.
- `main.js` – fönster, meny, "Spara som"-dialog och automatiska uppdateringar.
- `ntsystem.js` – inloggning och publicering till NT System (Supabase).

## Spara och öppna ritningar

**Arkiv → Spara ritning (Ctrl+S)** sparar två filer i ritningens egen mapp:

```
<ritningsmapp>\R.142\R.142_rev-A.json   ← originalet, öppnas och redigeras i NT Draw
<ritningsmapp>\R.142\R.142_rev-A.pdf    ← för hyvlarna, utskrift och NT-systemet
```

- Ritningsnummer (Ritnr) och revision (Rev) i ritningshuvudet måste vara ifyllda.
- En ny revision läggs till bredvid de gamla. Finns revisionen redan frågar programmet innan den skrivs över.
- Ritningsmappen är som standard `Dokument\NT Draw ritningar`. Byt under **Arkiv → Välj ritningsmapp…**, t.ex. till arbetsgruppens SharePoint-bibliotek (synkat via OneDrive). Valet gäller per dator.
- **Arkiv → Öppna ritning (Ctrl+O)**: välj JSON-filen eller PDF:en – väljer man PDF:en öppnas JSON-filen bredvid den. En PDF utan sin JSON-fil går inte att redigera.

### Innehållsförteckning och ritningsnummer

**Arkiv → Innehållsförteckning (Ctrl+I)** eller knappen **Innehållsförteckning** visar alla ritningsnummer och nästa lediga nummer i varje serie.

| Serie | Innehåll |
|---|---|
| R.100–R.199 | Paneler, golv, vindskivor, lockläkt |
| R.200–R.299 | Hustimmer, reglar, lister (även kundunika, t.ex. IVAR, AVOTI, Stenvalls) |
| R.300–R.399 | Special: engångsorder, prov och allt som inte passar 100/200 |

- Produkttypen avgör serien, inte kunden. Ett nummer byts aldrig, även om en R.3xx-profil blir standard.
- **Ny ritning** i en serie tar numret efter det högsta som används och skapar mappen direkt med filen `_reserverad.json` (vem, vilken dator, när). Numret är då upptaget även innan ritningen är sparad. Ångrar man sig: **Släpp** i förteckningen (går bara om mappen är tom).
- Mapparna i ritningsmappen är facit. Det finns ingen separat registerfil som kan hamna i otakt.
- Ritningar som bara finns i NT System ligger i `app/ntsystem-ritningar.json` (kopierade 2026-12-16) och räknas som upptagna nummer. **Rita om** börjar en ny ritning med samma nummer; vN i NT System motsvarar rev A, B, C … (v1 = A). R.125a, R.125b, R.Panel, R.Panel2 och R.RIBB har fått R.138–R.141 och R.300; det gamla numret visas som "tidigare".
- Vid sparning kontrollerar NT Draw att numret inte redan tillhör en annan ritning (varje ritning har ett `id` i JSON-filen). Två datorer som reserverar samtidigt innan SharePoint hunnit synka kan ändå få samma nummer – då varnar den som sparar sist.
- `Innehållsförteckning.pdf` i ritningsmappen uppdateras efter varje sparad ritning, för kollegor utan NT Draw.

### Publicera till NT System

**Arkiv → Publicera till NT System (Ctrl+Shift+P)** eller knappen **Publicera till NT System** lägger den sparade revisionen som ny version i NT Systems Ritningsbank.

- Det är alltid den **sparade** revisionen som publiceras: PDF och JSON läses från ritningsmappen. Har ritningen osparade ändringar måste den sparas först.
- Bara R.100–R.399 kan publiceras (det är de serierna som visas i NT System).
- Man loggar in med sitt vanliga NT System-konto. Bara **admin** får publicera; databasen nekar alla andra. Lösenordet sparas inte, bara inloggningen (krypterad med Windows). **Arkiv → Logga ut från NT System** tar bort den.
- Dialogen visar vad som händer innan något skickas: ny ritning eller ny version (vN), ändrad benämning/dimension och öppna ändringsförslag från hyveln som kan bockas av.
- **Benämning och dimension** följer med från NT Draw. **Kuttrar, schims och övrigt** ändras bara i NT System och rörs inte.
- NT Systems versionsnummer (v1, v2 …) räknas upp även när schims ändras i NT System, så vN och rev A/B/C följs inte åt. Varje version från NT Draw sparar sin revisionsbokstav, och NT System visar t.ex. "v7 · NT Draw rev C".
- Samma revision kan inte publiceras två gånger, och ett nummer som redan hör till en annan NT Draw-ritning (annat `id`) stoppas.
- Omnumrerade ritningar (R.125a → R.138 osv.) måste ha bytt nummer i NT System först (Ritningsbank → Byt nummer eller profil), annars stoppar NT Draw publiceringen så att det inte blir dubbletter.
- Filerna hamnar i NT Systems privata lagring som `<nr>/v<N>.pdf`, `.png` (förhandsbild, 300 dpi) och `.json`.

### Filformatet (JSON)

Vanlig text (UTF-8) som går att läsa även utan NT Draw. Mått i millimeter.

- `version` – formatversion (nu 1). NT Draw vägrar öppna filer med högre version än den känner till; uppdatera programmet då.
- `pts` – profilens hörnpunkter i ordning: `x`, `y` (mm), `r` radie, `c` fas, `s` ytbehandling för sträckan (`rillad`, `paintcutter`, `hyvlad`, `finsagad` eller tom).
- `closed` – om profilen är sluten. `L` – längd i mm (för 3D-vyn).
- `id` – ritningens id (sätts vid första sparningen), används för att upptäcka nummerkrockar.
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
