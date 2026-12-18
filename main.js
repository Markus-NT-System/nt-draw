'use strict';
/* NT Draw – skrivbordsprogram (Electron) runt NT Ritverktyget.
   Själva verktyget ligger i app/index.html och är samma fil som i Claude. */
const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { autoUpdater } = require('electron-updater');
const { createNtSystem } = require('./ntsystem');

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
      { label: 'Innehållsförteckning…', accelerator: 'CmdOrCtrl+I', click: () => send('register') },
      { type: 'separator' },
      { label: 'Publicera till NT System…', accelerator: 'CmdOrCtrl+Shift+P', click: () => send('publish') },
      { label: 'Logga ut från NT System', click: async () => { await ntSystem.logout(); dialog.showMessageBox(win, { type: 'info', title: 'NT System', message: 'Du är utloggad från NT System.' }); } },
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

ipcMain.handle('nt-save-drawing', async (e, { ritnr, rev, json, pdf, id }) => {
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
  // Har någon annan tagit samma nummer? (T.ex. två datorer som reserverade samtidigt innan SharePoint hann synka.)
  const krock = nummerKrock(dir, id);
  if (krock) {
    const r = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Avbryt', 'Spara ändå'], defaultId: 0, cancelId: 0, title: 'Numret används redan',
      message: 'Ritningsnummer ' + nr + ' verkar höra till en annan ritning.', detail: krock + '\n\nVälj Avbryt och ta ett nytt nummer i Innehållsförteckningen (Ctrl+I), om det inte är samma profil.'
    });
    if (r.response !== 1) return { ok: false };
  }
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
    // Ritningen finns nu på riktigt, så reservationen behövs inte längre.
    try { fs.unlinkSync(path.join(dir, RES_FIL)); } catch (err) { /* fanns ingen */ }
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

/* ===== Innehållsförteckning och nummerserier =====
   Mapparna i ritningsmappen är facit: en mapp per ritningsnummer. Det finns ingen separat registerfil som kan hamna i otakt.
   Ritningar som bara finns i NT System (app/ntsystem-ritningar.json) räknas också som upptagna nummer.
   "Ny ritning" i en serie tar nästa nummer efter det högsta som används och skapar mappen direkt med en reservationsfil,
   så att numret är upptaget även innan ritningen är sparad. */
const SERIER = [
  { fran: 100, till: 199, namn: 'Paneler, golv, vindskivor, lockläkt' },
  { fran: 200, till: 299, namn: 'Hustimmer, reglar, lister (även kundunika)' },
  { fran: 300, till: 399, namn: 'Special – engångsorder, prov och övrigt' }
];
const PREFIX = 'R.';
const RES_FIL = '_reserverad.json';
const nrTal = (nr) => { const m = /^R\.(\d+)$/i.exec(String(nr || '').trim()); return m ? +m[1] : null; };
// Revisionsordning: A < B < … < Z < AA. Siffror (1, 2 …) sorteras som tal.
function revJmf(a, b) { a = String(a); b = String(b); if (/^\d+$/.test(a) && /^\d+$/.test(b)) return a - b; return a.length - b.length || a.localeCompare(b); }
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function lasJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }

function ntSystemRitningar() {
  const d = lasJson(path.join(__dirname, 'app', 'ntsystem-ritningar.json'));
  return (d && Array.isArray(d.ritningar)) ? d.ritningar : [];
}

// Tjocklek × bredd ur profilens punkter (y = tjocklek, x = bredd). Flera bredder om ritningen har en storlekstabell.
function dimensionAv(d) {
  const P = Array.isArray(d && d.pts) ? d.pts.filter(p => isFinite(p.x) && isFinite(p.y)) : [];
  if (P.length < 2) return '';
  const xs = P.map(p => +p.x), ys = P.map(p => +p.y);
  const rnd = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  const t = Math.max(...ys) - Math.min(...ys), b = Math.max(...xs) - Math.min(...xs);
  const bredder = (d.var && d.var.on && Array.isArray(d.var.list) && d.var.list.length) ? d.var.list : [b];
  return rnd(t) + 'x' + bredder.map(rnd).join('/');
}

// Läser en ritningsmapp: alla revisioner, senaste revisionens uppgifter och ev. reservation.
function lasMapp(root, namn) {
  const dir = path.join(root, namn);
  let filer = []; try { filer = fs.readdirSync(dir); } catch (e) { return null; }
  const re = new RegExp('^' + escRe(namn) + '_rev-(.+)\\.json$', 'i');
  const revs = filer.map(f => (re.exec(f) || [])[1]).filter(Boolean).sort(revJmf);
  const res = filer.includes(RES_FIL) ? lasJson(path.join(dir, RES_FIL)) : null;
  if (!revs.length && !res) return null; // inte en ritningsmapp
  const post = { nr: namn, revs, reservation: res || null };
  if (revs.length) {
    const rev = revs[revs.length - 1], d = lasJson(path.join(dir, namn + '_rev-' + rev + '.json')) || {};
    const t = d.title || {};
    Object.assign(post, { rev, benamning: t.benamning || '', kund: t.kund || '', ritadAv: t.ritadAv || '', datum: t.datum || '', dimension: dimensionAv(d) });
    post.harPdf = filer.includes(namn + '_rev-' + rev + '.pdf');
  }
  return post;
}

function lasRegister() {
  const root = getRoot();
  if (!root) return { ok: false, error: 'Ritningsmappen finns inte på den här datorn. Om det är en SharePoint-mapp: kontrollera att den är synkad i OneDrive (Arkiv → Välj ritningsmapp…).' };
  const map = new Map();
  for (const n of ntSystemRitningar()) map.set(n.nr.toUpperCase(), { nr: n.nr, ntSystem: n });
  let namn = [];
  try { namn = fs.readdirSync(root, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch (e) { return { ok: false, error: 'Kunde inte läsa ritningsmappen: ' + e.message }; }
  for (const n of namn) {
    const m = lasMapp(root, n); if (!m) continue;
    const k = n.toUpperCase(); map.set(k, Object.assign(map.get(k) || {}, m));
  }
  const ritningar = [...map.values()].sort((a, b) => {
    const x = nrTal(a.nr), y = nrTal(b.nr);
    if (x != null && y != null) return x - y; if (x != null) return -1; if (y != null) return 1; return a.nr.localeCompare(b.nr, 'sv');
  });
  const upptagna = new Set(ritningar.map(r => nrTal(r.nr)).filter(v => v != null));
  const serier = SERIER.map(s => Object.assign({}, s, { nasta: nastaNr(s, upptagna) }));
  return { ok: true, root, mapp: path.basename(root), prefix: PREFIX, serier, ritningar };
}

// Nästa nummer = ett efter det högsta som används i serien (luckor lämnas, de kan vara borttagna ritningar).
function nastaNr(s, upptagna) {
  let max = s.fran - 1;
  for (const n of upptagna) if (n >= s.fran && n <= s.till && n > max) max = n;
  return max + 1 <= s.till ? PREFIX + (max + 1) : null;
}

// Returnerar en förklaring om mappen redan tillhör en annan ritning än den som sparas, annars null.
function nummerKrock(dir, id) {
  if (!fs.existsSync(dir)) return null;
  const namn = path.basename(dir);
  const res = lasJson(path.join(dir, RES_FIL));
  const re = new RegExp('^' + escRe(namn) + '_rev-.+\\.json$', 'i');
  let ids = [];
  try { ids = fs.readdirSync(dir).filter(f => re.test(f)).map(f => (lasJson(path.join(dir, f)) || {}).id).filter(Boolean); } catch (e) { return null; }
  if (ids.length) {
    if (!id || ids.includes(id)) return null;
    return 'Mappen innehåller redan sparade revisioner av en annan ritning.';
  }
  if (res && res.id && res.id !== id) {
    return 'Numret reserverades av ' + (res.reserveradAv || 'okänd') + (res.dator ? ' (' + res.dator + ')' : '') + ' ' + String(res.datum || '').slice(0, 16).replace('T', ' ') + '.';
  }
  return null;
}

ipcMain.handle('nt-register', async () => lasRegister());

ipcMain.handle('nt-reserve-number', async (e, { fran }) => {
  const reg = lasRegister(); if (!reg.ok) return reg;
  const s = SERIER.find(x => x.fran === fran); if (!s) return { ok: false, error: 'Okänd serie.' };
  const upptagna = new Set(reg.ritningar.map(r => nrTal(r.nr)).filter(v => v != null));
  let n = nrTal(nastaNr(s, upptagna));
  if (n == null) return { ok: false, error: 'Serien ' + PREFIX + s.fran + ' är full (sista numret är ' + PREFIX + s.till + ').' };
  const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  for (; n <= s.till; n++) {
    const dir = path.join(reg.root, PREFIX + n);
    try { fs.mkdirSync(dir); } catch (err) { if (err.code === 'EEXIST') continue; return { ok: false, error: 'Kunde inte skapa mappen: ' + err.message }; }
    let anv = ''; try { anv = os.userInfo().username; } catch (err) { /* okänt */ }
    try {
      writeAtomic(path.join(dir, RES_FIL), JSON.stringify({ nr: PREFIX + n, id, reserveradAv: anv, dator: os.hostname(), datum: new Date().toISOString() }, null, 2));
    } catch (err) { try { fs.rmdirSync(dir); } catch (e2) { /* */ } return { ok: false, error: 'Kunde inte reservera numret: ' + err.message }; }
    return { ok: true, nr: PREFIX + n, id };
  }
  return { ok: false, error: 'Serien ' + PREFIX + s.fran + ' är full.' };
});

// Släpper ett reserverat nummer – bara om mappen inte innehåller något annat än reservationen.
ipcMain.handle('nt-release-number', async (e, { nr }) => {
  const root = getRoot(); if (!root) return { ok: false, error: 'Ritningsmappen saknas.' };
  const n = safeName(nr); if (!n) return { ok: false };
  const dir = path.join(root, n);
  let filer = []; try { filer = fs.readdirSync(dir); } catch (err) { return { ok: false, error: 'Mappen finns inte.' }; }
  if (filer.some(f => f !== RES_FIL)) return { ok: false, error: 'Mappen ' + n + ' innehåller filer, så numret släpps inte.' };
  try { if (filer.includes(RES_FIL)) fs.unlinkSync(path.join(dir, RES_FIL)); fs.rmdirSync(dir); return { ok: true }; }
  catch (err) { return { ok: false, error: 'Kunde inte släppa numret: ' + err.message }; }
});

// Öppnar senaste revisionen av ett ritningsnummer direkt från innehållsförteckningen.
ipcMain.handle('nt-open-by-nr', async (e, { nr }) => {
  const root = getRoot(); if (!root) return { error: 'Ritningsmappen saknas.' };
  const n = safeName(nr); const m = n && lasMapp(root, n);
  if (!m || !m.revs.length) return { error: 'Ritning ' + nr + ' är inte sparad i NT Draw än.' };
  const f = path.join(root, n, n + '_rev-' + m.rev + '.json');
  try { return { text: fs.readFileSync(f, 'utf8'), name: path.basename(f, '.json') }; }
  catch (err) { return { error: 'Kunde inte läsa filen: ' + err.message }; }
});

// Innehållsförteckning.pdf i ritningsmappen, för kollegor som inte har NT Draw.
ipcMain.handle('nt-save-register-pdf', async (e, { pdf }) => {
  const root = getRoot(); if (!root) return { ok: false, error: 'Ritningsmappen saknas.' };
  try { writeAtomic(path.join(root, 'Innehållsförteckning.pdf'), Buffer.from(pdf)); return { ok: true, file: path.join(path.basename(root), 'Innehållsförteckning.pdf') }; }
  catch (err) { return { ok: false, error: 'Kunde inte spara Innehållsförteckning.pdf' + (err.code === 'EBUSY' || err.code === 'EPERM' ? ' – är filen öppen i ett annat program?' : ': ' + err.message) }; }
});

ipcMain.handle('nt-show-folder', async (e, { nr }) => {
  const root = getRoot(); if (!root) return;
  const dir = nr ? path.join(root, safeName(nr)) : root;
  shell.openPath(fs.existsSync(dir) ? dir : root);
});

/* ===== Publicera till NT System =====
   Det som publiceras är alltid den sparade revisionen: PDF och JSON läses från ritningsmappen (samma filer som i SharePoint),
   inte från det som råkar vara på skärmen. Verktyget skickar bara med PNG-bilden av ritningsbladet och användarens val. */
const ntSystem = createNtSystem({ readSettings, writeSettings });

// Omnumrerade ritningar (t.ex. R.125a → R.138). De måste ha bytt nummer i NT System innan de publiceras, annars blir det en dubblett.
function tidigareNr(nr) {
  const r = ntSystemRitningar().find(x => String(x.nr).toLowerCase() === String(nr).toLowerCase());
  return r && r.tidigareNr ? r.tidigareNr : null;
}

function lasSparadRevision(nr, rev) {
  const root = getRoot(); if (!root) return { error: 'Ritningsmappen finns inte på den här datorn.' };
  const n = safeName(nr), base = path.join(root, n, n + '_rev-' + safeName(rev));
  if (!fs.existsSync(base + '.json') || !fs.existsSync(base + '.pdf')) return { error: 'Ritning ' + nr + ' rev ' + rev + ' är inte sparad. Spara först (Ctrl+S).' };
  const json = fs.readFileSync(base + '.json'), pdf = fs.readFileSync(base + '.pdf');
  let d; try { d = JSON.parse(json.toString('utf8')); } catch (e) { return { error: 'Den sparade JSON-filen går inte att läsa.' }; }
  const t = d.title || {};
  if (String(t.ritnr || '').trim().toLowerCase() !== String(nr).trim().toLowerCase()) return { error: 'Den sparade filen har ett annat ritningsnummer (' + t.ritnr + ').' };
  return { json, pdf, id: d.id || null, benamning: String(t.benamning || '').trim(), dimension: dimensionAv(d) };
}

const svar = (fn) => async (e, a) => { try { return { ok: true, ...(await fn(a || {})) }; } catch (err) { return { ok: false, needLogin: !!err.needLogin, error: String(err && err.message || err) }; } };

ipcMain.handle('nt-sys-status', async () => ntSystem.status());
ipcMain.handle('nt-sys-login', svar(async ({ email, password }) => ntSystem.login(email, password)));
ipcMain.handle('nt-sys-logout', svar(async () => { await ntSystem.logout(); return {}; }));

ipcMain.handle('nt-sys-prepare', svar(async ({ nr, rev }) => {
  const s = lasSparadRevision(nr, rev); if (s.error) throw new Error(s.error);
  const f = await ntSystem.prepare(nr);
  const tidigare = tidigareNr(nr);
  if (!f.finns && tidigare) throw new Error(nr + ' hette tidigare ' + tidigare + ' i NT System. Byt först nummer där (Ritningsbank → ritningen → Byt nummer eller profil → ' + nr + '), annars blir det två ritningar.');
  // Tom benämning eller dimension i NT Draw lämnar NT Systems värde orört (så gör databasen), så dialogen visar ingen ändring då.
  const finns = !!f.finns;
  return { f, sparad: { id: s.id,
    benamning: s.benamning || (finns ? (f.benamning || '') : ''),
    dimension: s.dimension || (finns ? (f.dimension || '') : '') } };
}));

ipcMain.handle('nt-sys-publish', svar(async ({ nr, rev, profil, kommentar, forslag, expectedVersion, png }) => {
  const s = lasSparadRevision(nr, rev); if (s.error) throw new Error(s.error);
  if (!s.id) throw new Error('Den sparade ritningen saknar id. Spara den igen (Ctrl+S) och försök sedan.');
  const r = await ntSystem.publish({
    nr, rev, profil, kommentar, forslag, expectedVersion,
    benamning: s.benamning, dimension: s.dimension, ntdrawId: s.id,
    pdf: s.pdf, json: s.json, png: Buffer.from(png)
  });
  return { resultat: r };
}));
