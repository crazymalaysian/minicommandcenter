// Command Hub desktop shell: a frameless window that lives on the mini monitor, with no taskbar button.
// It starts the hub server in this process (unless one is already running) and follows the monitor:
// the window is closed while it's unplugged and reopened as soon as it's reconnected.
const { app, BrowserWindow, screen, Tray, Menu, nativeImage } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { followDisplay } = require('./window');

const ROOT = path.join(__dirname, '..');
const readConfig = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')); } catch { return {}; } };
const PORT = Number(process.env.HUB_PORT) || readConfig().port || 7777;
const URL = `http://127.0.0.1:${PORT}`;
const QUIT_FLAG = path.join(ROOT, 'data', 'quit-requested');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // chime without a tap first
// Dates follow the Windows region format (e.g. en-MY → "2 Dec") rather than Electron's en-US default.
try {
  const m = require('node:child_process').execSync('reg query "HKCU\\Control Panel\\International" /v LocaleName', { encoding: 'utf8', windowsHide: true }).match(/LocaleName\s+REG_SZ\s+(\S+)/);
  if (m) app.commandLine.appendSwitch('lang', m[1]);
} catch {}

// The hub monitor: config "displaySize" (e.g. "1920x720"), else the widest strip-shaped screen (2:1 or
// wider). null when it isn't connected, so the hub never covers a main screen.
function hubDisplay() {
  const all = screen.getAllDisplays();
  const size = readConfig().displaySize;
  if (size) {
    const d = all.find(d => `${d.size.width * d.scaleFactor}x${d.size.height * d.scaleFactor}` === size || `${d.size.width}x${d.size.height}` === size);
    if (d) return d;
  }
  return all.filter(d => d.bounds.width / d.bounds.height >= 2)
    .sort((a, b) => b.bounds.width / b.bounds.height - a.bounds.width / a.bounds.height)[0] || null;
}

const serverUp = () => new Promise(resolve => {
  http.get(`${URL}/app.css`, res => { res.resume(); resolve(res.statusCode === 200); })
    .on('error', () => resolve(false)).setTimeout(1500, function () { this.destroy(); resolve(false); });
});

let tray;
function createWindow() {
  const win = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, resizable: false, movable: false, minimizable: false,
    maximizable: false, fullscreenable: false, backgroundColor: '#0b0d12', title: 'Command Hub',
    roundedCorners: false, thickFrame: false, // no Windows 11 rounded corners / 1px border
    webPreferences: { backgroundThrottling: false, spellcheck: false }, // nothing to type, so no dictionaries
  });
  win.webContents.setVisualZoomLevelLimits(1, 1); // no pinch zoom
  win.webContents.on('did-fail-load', () => setTimeout(() => !win.isDestroyed() && win.loadURL(URL), 2000)); // server still starting
  win.on('close', e => { if (!app.isQuitting) { e.preventDefault(); } }); // only Quit (tray) closes it
  win.loadURL(URL);
  return win;
}

const hub = followDisplay({ display: hubDisplay, create: createWindow });
const place = () => hub.place();

function createTray() {
  // 16x16 rounded square in the hub's accent colour, drawn in code so there's no icon file to ship.
  const px = Buffer.alloc(16 * 16 * 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const corner = (x < 2 || x > 13) && (y < 2 || y > 13);
    px.set(corner ? [0, 0, 0, 0] : [0xff, 0xa2, 0x7a, 0xff], (y * 16 + x) * 4); // BGRA
  }
  tray = new Tray(nativeImage.createFromBitmap(px, { width: 16, height: 16 }));
  tray.setToolTip('Command Hub');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Reload hub', click: () => hub.window()?.webContents.reloadIgnoringCache() },
    { label: 'Move back to mini monitor', click: place },
    { type: 'separator' },
    { label: 'Quit Command Hub', click: () => {
      // Tell keepalive.vbs this was on purpose, so it doesn't start the hub again (start.vbs clears it).
      try { fs.mkdirSync(path.dirname(QUIT_FLAG), { recursive: true }); fs.writeFileSync(QUIT_FLAG, new Date().toISOString()); } catch {}
      app.isQuitting = true; app.quit();
    } },
  ]));
}

app.whenReady().then(async () => {
  if (!(await serverUp())) require(path.join(ROOT, 'server.js')); // runs the hub server in this process
  createTray();
  place();
  setInterval(place, 30 * 1000); // catches Windows moving the window without announcing a screen change
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(ev, () => setTimeout(place, 1000)); // let Windows finish rearranging screens first
  }
});
app.on('second-instance', () => app.isReady() && place()); // launching it again just puts the window back
app.on('window-all-closed', () => {});    // keep running (tray) even with no window
app.on('before-quit', () => { app.isQuitting = true; });
