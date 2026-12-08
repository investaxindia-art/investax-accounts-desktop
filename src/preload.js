// A small, safe bridge: the website can tell it is running in the desktop app and use desktop printing.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('investaxDesktop', {
  isDesktop: true,
  version: () => ipcRenderer.invoke('app:version'),
  printers: () => ipcRenderer.invoke('print:printers'),
  // Print the current page straight to a printer (e.g. a thermal printer) without the dialog.
  printSilent: (opts) => ipcRenderer.invoke('print:silent', opts || {}),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
});
