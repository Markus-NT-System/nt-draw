'use strict';
// Talar om för verktyget att det körs som skrivbordsprogram, och ger det tillgång till Spara/Öppna ritning.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ntDesktop', {
  desktop: true,
  saveDrawing: (d) => ipcRenderer.invoke('nt-save-drawing', d),
  openDrawing: () => ipcRenderer.invoke('nt-open-drawing'),
  register: () => ipcRenderer.invoke('nt-register'),
  reserveNumber: (fran) => ipcRenderer.invoke('nt-reserve-number', { fran }),
  releaseNumber: (nr) => ipcRenderer.invoke('nt-release-number', { nr }),
  openByNr: (nr) => ipcRenderer.invoke('nt-open-by-nr', { nr }),
  saveRegisterPdf: (pdf) => ipcRenderer.invoke('nt-save-register-pdf', { pdf }),
  showFolder: (nr) => ipcRenderer.invoke('nt-show-folder', { nr }),
  setDirty: (v) => ipcRenderer.send('nt-dirty', !!v),
  onMenu: (cb) => ipcRenderer.on('nt-menu', (e, cmd) => cb(cmd))
});
