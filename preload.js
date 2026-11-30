'use strict';
// Talar om för verktyget att det körs som skrivbordsprogram, och ger det tillgång till Spara/Öppna ritning.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ntDesktop', {
  desktop: true,
  saveDrawing: (d) => ipcRenderer.invoke('nt-save-drawing', d),
  openDrawing: () => ipcRenderer.invoke('nt-open-drawing'),
  setDirty: (v) => ipcRenderer.send('nt-dirty', !!v),
  onMenu: (cb) => ipcRenderer.on('nt-menu', (e, cmd) => cb(cmd))
});
