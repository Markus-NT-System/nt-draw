'use strict';
/* NT Draw – skrivbordsprogram (Electron) runt NT Ritverktyget.
   Själva verktyget ligger i app/index.html och är samma fil som i Claude. */
const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');

let win = null;
let dirty = false; // osparade ändringar i ritningen (rapporteras av verktyget)

// Bara ett fönster åt gången: startar man programmet igen hamnar man i det som redan är öppet.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => { createWindow(); setupMenu(); setupUpdates(); });
  app.on('window-all-closed', () => app.quit());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: 'NT Draw',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#f4f2ee',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  // Varna vid stängning om ritningen har osparade ändringar.
  win.on('close', (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Avbryt', 'Stäng utan att spara'], defaultId: 0, cancelId: 0,
      title: 'Osparade ändringar', message: 'Ritningen har ändringar som inte är sparade.',
      detail: 'Välj Avbryt och sedan Arkiv → Spara ritning (Ctrl+S) för att spara dem.'
    });
    if (r === 0) e.preventDefault();
  });

  // Länkar till webbsidor öppnas i vanlig webbläsare, inte i programmet.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });

  // Export (PDF, SVG, PNG, JSON, 3D-zip): vanlig "Spara som"-dialog med filtyp.
  win.webContents.session.on('will-download', (event, item) => {
    const name = item.getFilename();
    const ext = path.extname(name).slice(1).toLowerCase();
    const types = { pdf: 'PDF', svg: 'SVG-bild', png: 'PNG-bild', json: 'NT Draw-ritning (JSON)', zip: '3D-utskrift (zip med 3MF + STL)' };
    item.setSaveDialogOptions({
      title: 'Spara',
      defaultPath: path.join(app.getPath('documents'), name),
      filters: types[ext] ? [{ name: types[ext], extensions: [ext] }, { name: 'Alla filer', extensions: ['*'] }] : []
    });
  });
}

function setupMenu() {
  const template = [
    { label: 'Arkiv', submenu: [
      { label: 'Öppna ritning…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
      { label: 'Spara ritning', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { type: 'separator' },
      { label: 'Välj ritningsmapp…', click: () => chooseRoot() },
      { label: 'Visa ritningsmappen', click: () => { const r = getRoot(); if (r) shell.openPath(r); } },
      { type: 'separator' },
      { role: 'quit', label: 'Avsluta' }
    ] },
    { label: 'Redigera', submenu: [
      { role: 'cut', label: 'Klipp ut' }, { role: 'copy', label: 'Kopiera' },
      { role: 'paste', label: 'Klistra in' }, { role: 'selectAll', label: 'Markera allt' }
    ] },
    { label: 'Visa', submenu: [
      { role: 'resetZoom', label: 'Normal textstorlek' }, { role: 'zoomIn', label: 'Större text' },
      { role: 'zoomOut', label: 'Mindre text' }, { type: 'separator' },
      { role: 'togglefullscreen', label: 'Helskärm' }, { role: 'reload', label: 'Ladda om' },
      { role: 'toggleDevTools', label: 'Utvecklarverktyg' }
    ] },
    { label: 'Hjälp', submenu: [
      { label: 'Sök efter uppdateringar', click: () => checkForUpdates(true) },
      { label: 'Om NT Draw', click: () => dialog.showMessageBox(win, {
        type: 'info', title: 'Om NT Draw',
        message: 'NT Draw ' + app.getVersion(),
        detail: 'Ritverktyg för träprofiler.\nNorsjö Trä AB'
      }) }
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* Automatiska uppdateringar från GitHub Releases.
   Programmet kollar vid start. Finns en ny version laddas den ned i bakgrunden,
   och användaren får välja att starta om nu eller låta den installeras vid nästa avslut. */
let manualCheck = false;
function setupUpdates() {
  if (!app.isPackaged) return; // inte vid utveckling (npm start)
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', async (info) => {
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Starta om nu', 'Senare'], defaultId: 0, cancelId: 1,
      title: 'Uppdatering klar',
      message: 'NT Draw ' + info.version + ' är nedladdad.',
      detail: 'Starta om för att använda den nya versionen. Väljer du Senare installeras den när du stänger programmet.\n\nSpara ditt utkast först om du har osparade ändringar.'
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', title: 'Uppdateringar', message: 'Du har senaste versionen (' + app.getVersion() + ').' });
    manualCheck = false;
  });
  autoUpdater.on('error', (err) => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'warning', title: 'Uppdateringar', message: 'Kunde inte söka efter uppdateringar.', detail: String(err && err.message || err) });
    manualCheck = false;
  });
  checkForUpdates(false);
}
function checkForUpdates(manual) {
  if (!app.isPackaged) {
    if (manual) dialog.showMessageBox(win, { type: 'info', message: 'Uppdateringar fungerar bara i det installerade programmet.' });
    return;
  }
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch(() => {}); // utan internet: fortsätt tyst
}

/* ===== Spara och öppna ritningar =====
   <ritningsmapp>/<ritnr>/<ritnr>_rev-<rev>.json  (originalet, kan öppnas och redigeras igen)
   <ritningsmapp>/<ritnr>/<ritnr>_rev-<rev>.pdf   (för visning, utskrift och NT-systemet)
   Ritningsmappen är som standard Dokument\NT Draw ritningar, men kan bytas (t.ex. till en synkad SharePoint-mapp).
   Valet sparas per dator i programmets inställningar. */
function send(cmd) { if (win) win.webContents.send('nt-menu', cmd); }
const settingsFile = () => path.join(app.getPath('userData'), 'installningar.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch (e) { return {}; } }
function writeSettings(s) { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); }
const defaultRoot = () => path.join(app.getPath('documents'), 'NT Draw ritningar');
// Ritningsmappen som används nu. Finns den valda mappen inte (t.ex. SharePoint inte synkad på den här datorn) returneras null.
function getRoot() {
  const s = readSettings();
  if (s.root) return fs.existsSync(s.root) ? s.root : null;
  const d = defaultRoot(); fs.mkdirSync(d, { recursive: true }); return d;
}
async function chooseRoot() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Välj ritningsmapp', defaultPath: getRoot() || app.getPath('documents'),
    buttonLabel: 'Använd den här mappen', properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const s = readSettings(); s.root = r.filePaths[0]; writeSettings(s);
  dialog.showMessageBox(win, { type: 'info', title: 'Ritningsmapp', message: 'Ritningar sparas nu i:', detail: s.root });
  return s.root;
}
// Gör ritnummer/revision till ett säkert namn för Windows (inga \ / : * ? " < > | och inga reserverade namn).
function safeName(v) {
  let n = String(v || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = '_' + n;
  return n.slice(0, 80);
}
// Skriver först till en temporär fil och byter sedan namn, så att en halvskriven fil aldrig blir kvar.
function writeAtomic(file, data) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, data); fs.renameSync(tmp, file); }

ipcMain.on('nt-dirty', (e, v) => { dirty = !!v; });

ipcMain.handle('nt-save-drawing', async (e, { ritnr, rev, json, pdf }) => {
  const nr = safeName(ritnr), rv = safeName(rev);
  if (!nr) return { ok: false, error: 'Ritningen saknar ritningsnummer.' };
  if (!rv) return { ok: false, error: 'Ritningen saknar revision.' };
  try { JSON.parse(json); } catch (err) { return { ok: false, error: 'Ritningsdatan är trasig – inget sparades.' }; }
  let root = getRoot();
  if (!root) {
    const r = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Välj mapp', 'Avbryt'], defaultId: 0, cancelId: 1, title: 'Ritningsmappen saknas',
      message: 'Den valda ritningsmappen finns inte på den här datorn.',
      detail: (readSettings().root || '') + '\n\nOm det är en SharePoint-mapp: kontrollera att den är synkad i OneDrive. Annars kan du välja en annan mapp.'
    });
    if (r.response !== 0) return { ok: false };
    root = await chooseRoot(); if (!root) return { ok: false };
  }
  const dir = path.join(root, nr), base = nr + '_rev-' + rv;
  const fJson = path.join(dir, base + '.json'), fPdf = path.join(dir, base + '.pdf');
  if (fs.existsSync(fJson) || fs.existsSync(fPdf)) {
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Avbryt', 'Skriv över'], defaultId: 0, cancelId: 0, title: 'Revisionen finns redan',
      message: 'Ritning ' + nr + ' revision ' + rv + ' är redan sparad.',
      detail: 'Skriv bara över om ändringen inte har använts i produktion. Annars: höj revisionen (t.ex. ' + rv + ' → nästa bokstav) i ritningshuvudet och spara igen, så finns den gamla kvar.'
    });
    if (r.response !== 1) return { ok: false };
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(fJson, json);
    writeAtomic(fPdf, Buffer.from(pdf));
    return { ok: true, folder: path.join(path.basename(root), nr) };
  } catch (err) {
    return { ok: false, error: 'Kunde inte spara: ' + (err && err.message || err) };
  }
});

ipcMain.handle('nt-open-drawing', async () => {
  const root = getRoot();
  const r = await dialog.showOpenDialog(win, {
    title: 'Öppna ritning', defaultPath: root || app.getPath('documents'), properties: ['openFile'],
    filters: [{ name: 'NT Draw-ritning (JSON eller PDF)', extensions: ['json', 'pdf'] }]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  let file = r.filePaths[0];
  // Valde man PDF:en öppnas JSON-filen med samma namn bredvid den.
  if (path.extname(file).toLowerCase() === '.pdf') {
    const j = file.slice(0, -4) + '.json';
    if (!fs.existsSync(j)) return { error: 'Det finns ingen JSON-fil bredvid PDF:en (' + path.basename(j) + '). En PDF går inte att redigera utan sin JSON-fil.' };
    file = j;
  }
  try { return { text: fs.readFileSync(file, 'utf8'), name: path.basename(file, '.json') }; }
  catch (err) { return { error: 'Kunde inte läsa filen: ' + (err && err.message || err) }; }
});
