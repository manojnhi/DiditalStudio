'use strict';
// Shop PC - all tools in one desktop app.
// Starts the local servers (scan bridge 8765, background remover 5005, phone upload 5006) hidden in the
// background, keeps them alive, and shows every tool inside one window.
const { app, BrowserWindow, Menu, Tray, session, shell, ipcMain, dialog, clipboard, nativeImage, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile, spawnSync } = require('child_process');

const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, 'payload');
const SRC_TOOLS = path.join(RES, 'tools');
const PY = path.join(RES, 'runtime', 'python.exe');
const MODELS = path.join(RES, 'models');
const ASSETS = path.join(__dirname, 'shell', 'assets');

let TOOLS, LOGS, SETTINGS_FILE;
let win = null, tray = null;
let quitting = false, stopping = false, restarting = false;
const procs = { bg: null, bridge: null };
const fails = { bg: 0, bridge: 0 };
const startedAt = Date.now();

const DEFAULTS = { theme: 'system', startWithWindows: false, keepInTray: true, rememberTool: true, lastTool: 'home',
  firewallTipDismissed: false, trayHintShown: false, bounds: null, maximized: true };
let settings = Object.assign({}, DEFAULTS);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readText = (p) => { try { return fs.readFileSync(p, 'utf8').trim(); } catch (e) { return ''; } };
const send = (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); };
const toast = (type, text) => send('toast', { type, text });
const appLog = (msg) => { try { fs.appendFileSync(path.join(LOGS, 'app.log'), new Date().toISOString() + ' ' + msg + '\n'); } catch (e) { /* ignore */ } };

function loadSettings() {
  try { settings = Object.assign({}, DEFAULTS, JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))); } catch (e) { settings = Object.assign({}, DEFAULTS); }
}
function applyTheme() {
  nativeTheme.themeSource = ['light', 'dark', 'system'].includes(settings.theme) ? settings.theme : 'system';
}
function setTheme(v) {
  if (!['light', 'dark', 'system'].includes(v)) return;
  settings.theme = v; saveSettings(); applyTheme();
  if (win && !win.isDestroyed()) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#0d141d' : '#f1f4f8');
  setupMenu();
  send('settings', settings);
}
function saveSettings() { try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2)); } catch (e) { /* ignore */ } }

function syncTools() {
  fs.mkdirSync(TOOLS, { recursive: true });
  const a = readText(path.join(SRC_TOOLS, 'BUILD.txt'));
  const b = readText(path.join(TOOLS, 'BUILD.txt'));
  if (a && a === b && fs.existsSync(path.join(TOOLS, 'bg_server.py'))) return;
  fs.cpSync(SRC_TOOLS, TOOLS, { recursive: true, force: true });   // secrets are never in the source, so they are kept
}

function rotateLogs() {
  for (const f of ['bg-server.log', 'scan-bridge.log']) {
    const p = path.join(LOGS, f);
    try { if (fs.existsSync(p)) fs.renameSync(p, p.replace(/\.log$/, '.prev.log')); } catch (e) { /* ignore */ }
  }
}

function killPorts() {
  const cmd = "@(8765,5006,5005) | ForEach-Object { Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue } }";
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { windowsHide: true }, () => res()));
}

function backendEnv() {
  return Object.assign({}, process.env, { SHOPPC_APP: '1', U2NET_HOME: MODELS, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' });
}

function launch(name) {
  let p;
  if (name === 'bg') {
    const py = fs.existsSync(PY) ? PY : 'python';
    p = spawn(py, ['bg_server.py'], { cwd: TOOLS, env: backendEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } else {
    p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', path.join(TOOLS, 'scan-bridge.ps1')],
      { cwd: TOOLS, env: backendEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  procs[name] = p;
  const out = fs.createWriteStream(path.join(LOGS, name === 'bg' ? 'bg-server.log' : 'scan-bridge.log'), { flags: 'a' });
  p.stdout.pipe(out, { end: false });
  p.stderr.pipe(out, { end: false });
  p.on('close', () => out.end());
  const t = setTimeout(() => { fails[name] = 0; }, 60000);          // stayed up for a minute: it is healthy
  p.on('error', (e) => appLog(name + ' spawn error: ' + e));
  p.on('exit', (code) => {
    clearTimeout(t);
    if (procs[name] !== p) return;                                   // an old process we stopped on purpose
    procs[name] = null;
    if (quitting || stopping) return;
    if (name === 'bg' && code === 3) { restartAll(); return; }        // "Restart servers" button inside a tool
    appLog(name + ' exited with code ' + code);
    if (++fails[name] <= 3) {
      toast('warn', (name === 'bg' ? 'Background remover' : 'Scanner bridge') + ' stopped. Restarting...');
      setTimeout(() => { if (!quitting && !stopping && !procs[name]) launch(name); }, 3000);
    } else {
      toast('error', (name === 'bg' ? 'Background remover' : 'Scanner bridge') + ' keeps stopping. Open App > Open logs folder.');
    }
  });
}

async function startBackends() {
  stopping = false;
  await killPorts();
  rotateLogs();
  launch('bg');
  launch('bridge');
}

function stopBackends() {
  stopping = true;
  for (const k of Object.keys(procs)) {
    const p = procs[k];
    procs[k] = null;
    if (p && p.pid) { try { spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* ignore */ } }
  }
}

async function restartAll() {
  if (restarting) return;
  restarting = true;
  try {
    stopBackends();
    await sleep(1000);
    fails.bg = 0; fails.bridge = 0;
    await startBackends();
  } finally {
    restarting = false;
    send('services-restarted');
  }
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(hidden) {
  const b = settings.bounds;
  win = new BrowserWindow({
    width: (b && b.width) || 1360, height: (b && b.height) || 860,
    x: b && b.x, y: b && b.y, minWidth: 1000, minHeight: 660, show: false,
    title: 'Shop PC', icon: path.join(ASSETS, 'icon.png'), backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d141d' : '#f1f4f8', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, webviewTag: true }
  });
  win.loadFile(path.join(__dirname, 'shell', 'index.html'));
  win.once('ready-to-show', () => {
    if (settings.maximized) win.maximize();
    if (!hidden) win.show();
  });
  win.on('close', (e) => {
    if (!win.isMaximized() && !win.isMinimized()) settings.bounds = win.getBounds();
    settings.maximized = win.isMaximized();
    saveSettings();
    if (!quitting && settings.keepInTray && tray) {
      e.preventDefault();
      win.hide();
      if (!settings.trayHintShown) {
        settings.trayHintShown = true; saveSettings();
        try { tray.displayBalloon({ title: 'Shop PC is still running', content: 'Scanner and phone upload keep working. Right-click the tray icon to quit.' }); } catch (x) { /* ignore */ }
      }
    }
  });
  win.on('closed', () => { win = null; });
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
  tray.setToolTip('Shop PC');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Shop PC', click: showWindow },
    { label: 'Restart services', click: () => restartAll() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
  tray.on('click', showWindow);
}

function setupSession() {
  const ses = session.fromPartition('persist:shoppc');
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(true));   // camera, clipboard, ... for the local tools
  ses.setPermissionCheckHandler(() => true);
  ses.on('will-download', (e, item) => {
    item.once('done', (ev, state) => { if (state === 'completed') toast('ok', 'Saved: ' + item.getFilename()); });
  });
}

app.on('web-contents-created', (e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || url.startsWith('blob:') || url.startsWith('http://127.0.0.1')) return { action: 'allow' };
    if (/^(https?:|whatsapp:|mailto:)/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (contents.getType() === 'webview') {
    contents.on('will-navigate', (ev, url) => {
      if (/^(http:\/\/127\.0\.0\.1|blob:|about:|data:)/i.test(url)) return;
      ev.preventDefault();
      if (/^(https?:|whatsapp:|mailto:)/i.test(url)) shell.openExternal(url);
    });
  }
});

function buildInfo() {
  const b = readText(path.join(SRC_TOOLS, 'BUILD.txt')).split('-')[0];
  return {
    version: app.getVersion(), build: b || 'dev', electron: process.versions.electron,
    dataDir: TOOLS, logsDir: LOGS, startedAt,
    hasKeyFile: fs.existsSync(path.join(TOOLS, 'shop-qr-keys.json')),
    settings
  };
}

function showAbout() {
  const i = buildInfo();
  dialog.showMessageBox(win || undefined, {
    type: 'info', title: 'About Shop PC', message: 'Shop PC', icon: nativeImage.createFromPath(path.join(ASSETS, 'icon.png')),
    detail: 'Version ' + i.version + ' (build ' + i.build + ')\nElectron ' + i.electron + '\n\nData folder:\n' + i.dataDir,
    buttons: ['OK']
  });
}

function setupMenu() {
  const go = (cmd) => () => send('shortcut', cmd);
  const tools = ['passport', 'print', 'studio', 'pdf', 'letter', 'sender'];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'App', submenu: [
      { label: 'Home', accelerator: 'CmdOrCtrl+H', click: go('tool:home') },
      { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: go('tool:settings') },
      { type: 'separator' },
      { label: 'Restart services', click: () => restartAll() },
      { label: 'Open data folder', click: () => shell.openPath(TOOLS) },
      { label: 'Open logs folder', click: () => shell.openPath(LOGS) },
      { type: 'separator' },
      { label: 'Quit Shop PC', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() } ] },
    { label: 'Tools', submenu: tools.map((id, i) => ({ label: 'Open tool ' + (i + 1), accelerator: 'CmdOrCtrl+' + (i + 1), click: go('tool:' + id) })) },
    { label: 'Edit', submenu: [ { role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' } ] },
    { label: 'View', submenu: [
      { label: 'Reload tool', accelerator: 'CmdOrCtrl+R', click: go('reload') },
      { label: 'Go back', accelerator: 'Alt+Left', click: go('back') },
      { type: 'separator' },
      { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: go('zoom-in') },
      { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: go('zoom-out') },
      { label: 'Actual size', accelerator: 'CmdOrCtrl+0', click: go('zoom-reset') },
      { type: 'separator' },
      { label: 'Theme', submenu: [
        { label: 'Use system setting', type: 'radio', checked: settings.theme === 'system', click: () => setTheme('system') },
        { label: 'Light mode', type: 'radio', checked: settings.theme === 'light', click: () => setTheme('light') },
        { label: 'Dark mode', type: 'radio', checked: settings.theme === 'dark', click: () => setTheme('dark') } ] },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      { role: 'toggleDevTools' } ] },
    { label: 'Help', submenu: [ { label: 'About Shop PC', click: showAbout } ] }
  ]));
}

function setupIpc() {
  ipcMain.handle('info', () => buildInfo());
  ipcMain.handle('set-setting', (e, k, v) => {
    if (!(k in DEFAULTS) || k === 'bounds') return settings;
    if (k === 'theme') { setTheme(v); return settings; }
    settings[k] = v; saveSettings();
    if (k === 'startWithWindows') {
      try { app.setLoginItemSettings({ openAtLogin: !!v, args: ['--hidden'] }); } catch (x) { appLog('login item: ' + x); }
    }
    return settings;
  });
  ipcMain.handle('restart', () => restartAll());
  ipcMain.handle('open-data', () => shell.openPath(TOOLS));
  ipcMain.handle('open-logs', () => shell.openPath(LOGS));
  ipcMain.handle('copy', (e, t) => { clipboard.writeText(String(t)); return true; });
  ipcMain.handle('about', () => showAbout());
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(async () => {
    TOOLS = path.join(app.getPath('userData'), 'tools');
    LOGS = path.join(app.getPath('userData'), 'logs');
    SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
    fs.mkdirSync(LOGS, { recursive: true });
    loadSettings();
    applyTheme();
    syncTools();
    setupSession();
    setupMenu();
    setupIpc();
    createTray();
    createWindow(process.argv.includes('--hidden'));
    startBackends();
  });
  app.on('before-quit', () => { quitting = true; stopBackends(); });
  app.on('window-all-closed', () => { if (quitting) app.quit(); });
}
