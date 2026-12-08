// Investax Accounts for Windows.
// A desktop window onto accounts.investaxindia.com with what a PC needs: an installer and desktop icon,
// automatic updates, printing (with a saved default printer for thermal receipts), downloads that go to
// the Downloads folder, keyboard shortcuts, and a clear screen when the internet is down.
const { app, BrowserWindow, Menu, shell, dialog, ipcMain, session, Notification, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const windowState = require('electron-window-state');
const { autoUpdater } = require('electron-updater');
const { BASE, HOME, isInside } = require('./config');

const UA_TAG = ` InvestaxDesktop/${app.getVersion()}`;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = {};
let win = null;
let updateReady = false;

function loadSettings() {
  try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { settings = {}; }
}
function saveSettings() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { /* not critical */ }
}

// One copy of the app: opening it again brings the existing window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

app.setAppUserModelId('com.investaxindia.accounts.desktop');

function offlinePage(target) {
  const html = fs.readFileSync(path.join(__dirname, 'offline.html'), 'utf8').replace('__TARGET__', encodeURIComponent(target || HOME));
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

function harden(contents) {
  // Our pages stay inside; anything else (gst.gov.in, WhatsApp, help links…) opens in the browser.
  contents.on('will-navigate', (e, url) => {
    if (!isInside(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isInside(url)) {
      // Invoices, print views and payment pop-ups from our site open in their own app window.
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: webPrefs() } };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function webPrefs() {
  return {
    preload: path.join(__dirname, 'preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    spellcheck: true,
    partition: 'persist:investax',
  };
}

function createWindow() {
  const state = windowState({ defaultWidth: 1360, defaultHeight: 860 });
  win = new BrowserWindow({
    x: state.x, y: state.y, width: state.width, height: state.height, minWidth: 980, minHeight: 640,
    title: 'Investax Accounts', backgroundColor: nativeTheme.shouldUseDarkColors ? '#12161d' : '#ffffff',
    show: false, autoHideMenuBar: false, webPreferences: webPrefs(),
  });
  state.manage(win);
  win.once('ready-to-show', () => win.show());
  win.webContents.setUserAgent(win.webContents.getUserAgent() + UA_TAG);

  // No internet / server unreachable: show our own page with a Retry button instead of a blank window.
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 /* aborted */ && !url.startsWith('data:')) win.loadURL(offlinePage(url));
  });

  win.loadURL(settings.lastUrl && isInside(settings.lastUrl) ? settings.lastUrl : HOME);
  win.webContents.on('did-navigate', (_e, url) => {
    if (url.startsWith(BASE) && !/\/(login|logout|register)/.test(url)) { settings.lastUrl = url; saveSettings(); }
  });
}

app.on('web-contents-created', (_e, contents) => {
  harden(contents);
  if (contents.getType() === 'window') {
    contents.on('did-create-window', (child) => child.webContents.setUserAgent(child.webContents.getUserAgent().replace(UA_TAG, '') + UA_TAG));
  }
});

function setupDownloads() {
  const ses = session.fromPartition('persist:investax');
  ses.setUserAgent(ses.getUserAgent() + UA_TAG);
  ses.on('will-download', (_e, item) => {
    // Reports, exports, GST JSON and PDFs go to Downloads (a unique name if the file exists).
    const dir = app.getPath('downloads');
    let name = item.getFilename();
    let target = path.join(dir, name);
    for (let i = 1; fs.existsSync(target); i++) {
      const ext = path.extname(name);
      target = path.join(dir, `${path.basename(name, ext)} (${i})${ext}`);
    }
    item.setSavePath(target);
    item.once('done', (_ev, state) => {
      if (state !== 'completed') return;
      const n = new Notification({ title: 'Downloaded', body: path.basename(target) + ' — click to open the folder' });
      n.on('click', () => shell.showItemInFolder(target));
      n.show();
    });
  });
  // Camera (bill scan) and notifications are asked for by our own pages only.
  ses.setPermissionRequestHandler((wc, permission, cb) => {
    cb(isInside(wc.getURL()) && ['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission));
  });
}

// ---- printing -----------------------------------------------------------------------------------------------------

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('print:printers', async (e) => (await e.sender.getPrintersAsync()).map((p) => ({ name: p.name, isDefault: p.isDefault })));
ipcMain.handle('print:silent', (e, opts) => new Promise((resolve) => {
  const deviceName = opts.deviceName || settings.printer || '';
  e.sender.print({ silent: true, printBackground: true, deviceName, margins: { marginType: opts.margins === 'none' ? 'none' : 'default' } },
    (ok, reason) => resolve({ ok, reason: ok ? null : reason }));
}));

async function choosePrinter() {
  const list = await win.webContents.getPrintersAsync();
  if (!list.length) { dialog.showMessageBox(win, { message: 'No printers found on this computer.' }); return; }
  const names = list.map((p) => p.name);
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', title: 'Quick-print printer',
    message: 'Choose the printer for quick printing (Ctrl+Shift+P), for example your thermal receipt printer.',
    detail: settings.printer ? 'Now: ' + settings.printer : 'Not set yet',
    buttons: [...names, 'Cancel'], cancelId: names.length,
  });
  if (response < names.length) { settings.printer = names[response]; saveSettings(); }
}

function quickPrint() {
  if (!settings.printer) { choosePrinter(); return; }
  win.webContents.print({ silent: true, printBackground: true, deviceName: settings.printer }, (ok, reason) => {
    if (!ok && reason !== 'cancelled') dialog.showMessageBox(win, { type: 'warning', message: 'Printing failed: ' + reason });
  });
}

// ---- updates ------------------------------------------------------------------------------------------------------

function setupUpdates() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = true;
    const n = new Notification({ title: 'Investax Accounts update ready', body: `Version ${info.version} installs when you close the app. Click to restart now.` });
    n.on('click', () => autoUpdater.quitAndInstall());
    n.show();
    buildMenu();
  });
  autoUpdater.on('error', () => { /* offline or server busy: try again next time */ });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 4 * 60 * 60 * 1000);
}
ipcMain.handle('update:check', async () => {
  try { const r = await autoUpdater.checkForUpdates(); return { available: !!(r && r.updateInfo && r.updateInfo.version !== app.getVersion()), version: r?.updateInfo?.version ?? null }; } catch { return { available: false, version: null }; }
});

// ---- menu ---------------------------------------------------------------------------------------------------------

function go(p) { win.loadURL(BASE + p); }

function buildMenu() {
  const tpl = [
    { label: 'File', submenu: [
      { label: 'New invoice', accelerator: 'CmdOrCtrl+N', click: () => go('/sales/create') },
      { label: 'New purchase bill', accelerator: 'CmdOrCtrl+B', click: () => go('/purchases/bills/create') },
      { type: 'separator' },
      { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => win.webContents.print({ printBackground: true }) },
      { label: 'Quick print', accelerator: 'CmdOrCtrl+Shift+P', click: quickPrint },
      { label: 'Quick-print printer…', click: choosePrinter },
      { type: 'separator' },
      { role: 'quit', label: 'Exit' },
    ] },
    { label: 'Go', submenu: [
      { label: 'Home', accelerator: 'Alt+H', click: () => go('/dashboard') },
      { label: 'Sales & invoices', accelerator: 'Alt+S', click: () => go('/sales') },
      { label: 'Purchases & bills', accelerator: 'Alt+P', click: () => go('/purchases') },
      { label: 'Items & stock', accelerator: 'Alt+I', click: () => go('/inventory/items') },
      { label: 'Banking', accelerator: 'Alt+K', click: () => go('/banking') },
      { label: 'GST returns', accelerator: 'Alt+G', click: () => go('/gst') },
      { label: 'Reports', accelerator: 'Alt+R', click: () => go('/reports') },
      { type: 'separator' },
      { label: 'Back', accelerator: 'Alt+Left', click: () => win.webContents.navigationHistory.canGoBack() && win.webContents.navigationHistory.goBack() },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => win.webContents.navigationHistory.canGoForward() && win.webContents.navigationHistory.goForward() },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      { type: 'separator' }, { label: 'Find on page', accelerator: 'CmdOrCtrl+F', click: () => win.webContents.executeJavaScript("document.querySelector('input[type=search],input[name=q],input[placeholder*=Search]')?.focus()") }] },
    { label: 'View', submenu: [{ role: 'reload', label: 'Refresh' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom', label: 'Actual size' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [
      { label: 'Help & guides', click: () => go('/help') },
      { label: 'Open in browser', click: () => shell.openExternal(win.webContents.getURL().startsWith('http') ? win.webContents.getURL() : HOME) },
      { type: 'separator' },
      updateReady
        ? { label: 'Restart to update', click: () => autoUpdater.quitAndInstall() }
        : { label: 'Check for updates', click: async () => {
          try {
            const r = await autoUpdater.checkForUpdates();
            const v = r?.updateInfo?.version;
            dialog.showMessageBox(win, { message: v && v !== app.getVersion() ? `Version ${v} is downloading. You'll be told when it's ready.` : `You have the latest version (${app.getVersion()}).` });
          } catch { dialog.showMessageBox(win, { message: 'Couldn’t check for updates. Check your internet and try again.' }); }
        } },
      { label: `About (version ${app.getVersion()})`, click: () => dialog.showMessageBox(win, { title: 'Investax Accounts', message: `Investax Accounts for Windows\nVersion ${app.getVersion()}\n© Investax India Technologies LLP` }) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

app.whenReady().then(() => {
  loadSettings();
  setupDownloads();
  createWindow();
  buildMenu();
  if (app.isPackaged) setupUpdates();
});

app.on('window-all-closed', () => app.quit());
