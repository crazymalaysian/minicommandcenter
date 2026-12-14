const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSessions } = require('./src/sessions');
const { fromStatusLine, fromLogs, nextReset, D7 } = require('./src/usage');
const { calendarList, fetchIcs, cachedEvents } = require('./src/calendars');
const { createMedia } = require('./src/media');
const { fetchUsage } = require('./src/anthropicUsage');
const { readSettings, validate: validateSettings, FONTS, CALENDAR_COLORS } = require('./src/settings');
const { appList, cleanStartApps, buildApps, MAX_APPS } = require('./src/apps');

const ROOT = __dirname;
const CONFIG_PATH = process.env.HUB_CONFIG || path.join(ROOT, 'config.json');
const readConfig = () => { try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch { return null; } };
const config = readConfig() || {};
// Pick up edits to config.json without a restart (port changes still need one).
fs.watchFile(CONFIG_PATH, { interval: 2000 }, () => {
  const next = readConfig();
  if (!next) return;
  const calsBefore = JSON.stringify(calendarList(config));
  for (const k of Object.keys(config)) delete config[k];
  Object.assign(config, next);
  broadcast();
  refreshIcons();
  // Only reload calendars when the calendar list itself changed (not for theme/font changes).
  if (JSON.stringify(calendarList(config)) === calsBefore) return;
  calendarTexts.clear();
  state.calendar = { events: [], fetchedAt: 0, error: calendarList(config).length ? '' : 'Add a calendar to config.json' };
  refreshCalendar();
});
const PORT = Number(process.env.HUB_PORT) || config.port || 7777;
const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');
const STATUSLINE_FRESH_MS = 15 * 60 * 1000;
const STARTED_AT = Date.now(); // the page reloads itself when this changes (server restarted)

const sessions = createSessions({ ageOutMs: (config.sessionAgeOutMinutes || 30) * 60 * 1000 });
const media = createMedia();
// Remembered reset times survive restarts so the weekly reset can be shown without live data.
const DATA_DIR = process.env.HUB_DATA_DIR || path.join(ROOT, 'data');
const MEMORY_PATH = path.join(DATA_DIR, 'usage-memory.json');
const ICON_DIR = path.join(DATA_DIR, 'icons');
// Windows keeps a copy of the current desktop wallpaper here (it follows Spotlight / slideshow changes).
const WALLPAPER = process.env.HUB_WALLPAPER || path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
const wallpaperVersion = () => { try { return Math.round(fs.statSync(WALLPAPER).mtimeMs); } catch { return 0; } };

// Shortcut icons are taken from Windows once and kept in data/icons (re-run for apps added to config later).
// Everything in the Start menu, for the shortcut picker. Get-StartApps takes a second or two, so it's cached.
let installedCache = { at: 0, list: null };
function installedApps() {
  if (installedCache.list && Date.now() - installedCache.at < 10 * 60 * 1000) return Promise.resolve(installedCache.list);
  return new Promise(resolve => {
    require('node:child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress'],
      { windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 20000 }, (err, out) => {
        let list = [];
        try { list = cleanStartApps([].concat(JSON.parse(out))); } catch {}
        if (list.length) installedCache = { at: Date.now(), list };
        resolve(list);
      });
  });
}

function refreshIcons() {
  if (process.env.HUB_NO_LIVE) return;
  const missing = appList(config).filter(a => !fs.existsSync(path.join(ICON_DIR, `${a.id}.png`)));
  if (!missing.length) return;
  const ps = require('node:child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(ROOT, 'bridge', 'app-icons.ps1'), ICON_DIR, ...missing.map(a => `${a.id}=${a.aumid}`)], { windowsHide: true });
  ps.on('exit', () => broadcast(true));
  ps.on('error', () => {});
}
const memory = (() => { try { return JSON.parse(fs.readFileSync(MEMORY_PATH, 'utf8')); } catch { return {}; } })();
function remember(limits) {
  const next = {
    weeklyResetsAt: (limits.weekly && limits.weekly.resetsAt) || memory.weeklyResetsAt,
    fiveHourResetsAt: (limits.fiveHour && limits.fiveHour.resetsAt) || memory.fiveHourResetsAt,
  };
  if (next.weeklyResetsAt === memory.weeklyResetsAt && next.fiveHourResetsAt === memory.fiveHourResetsAt) return;
  Object.assign(memory, next);
  try { fs.mkdirSync(path.dirname(MEMORY_PATH), { recursive: true }); fs.writeFileSync(MEMORY_PATH, JSON.stringify(memory)); } catch {}
}

// Reset times only come from Anthropic's own numbers (live, or the last ones we saw). Local logs
// can't see usage from claude.ai, the phone app or other PCs, so they are never used to guess.
function resets(now, limits) {
  const out = { fiveHour: null, weekly: null };
  const five = (limits && limits.fiveHour && limits.fiveHour.resetsAt) || memory.fiveHourResetsAt;
  if (five > now) out.fiveHour = { at: five, start: five - 5 * 3600000, source: limits ? 'live' : 'remembered' };
  if (limits && limits.weekly && limits.weekly.resetsAt > now) {
    out.weekly = { at: limits.weekly.resetsAt, source: 'live' };
  } else if (memory.weeklyResetsAt) {
    out.weekly = { at: nextReset(memory.weeklyResetsAt, now, D7), source: 'remembered' };
  }
  return out;
}

function setLimits(lim) {
  state.usage.limits = lim; state.usage.limitsAt = Date.now(); remember(lim);
}

// Every 3 minutes normally; every 30 s while paused so a renewed login shows up quickly.
async function refreshLive() {
  try { setLimits(await fetchUsage()); state.usage.liveError = ''; }
  catch (e) { state.usage.liveError = e.message; }
  broadcast();
  setTimeout(refreshLive, state.usage.liveError ? 30 * 1000 : 3 * 60 * 1000);
}

const state = {
  usage: { limits: null, limitsAt: 0, logs: null, liveError: '' },
  calendar: { events: [], fetchedAt: 0, error: calendarList(config).length ? '' : 'Add a calendar to config.json' },
};

// ---- SSE ----
const clients = new Set();
function snapshot() {
  const now = Date.now();
  const limitsFresh = state.usage.limits && now - state.usage.limitsAt < STATUSLINE_FRESH_MS;
  return {
    now,
    version: STARTED_AT,
    chime: !!config.chime,
    settings: readSettings(config),
    fonts: FONTS,
    calendarSwatches: CALENDAR_COLORS,
    wallpaper: wallpaperVersion(), // changes when Windows changes the wallpaper, so the page reloads it
    maxApps: MAX_APPS,
    media: media.get(),
    apps: appList(config).map(({ id, name, aumid }) => ({ id, name, aumid, icon: fs.existsSync(path.join(ICON_DIR, `${id}.png`)) })),
    sessions: sessions.list(now),
    usage: {
      limits: limitsFresh ? state.usage.limits : null, limitsAt: state.usage.limitsAt, logs: state.usage.logs,
      resets: resets(now, limitsFresh ? state.usage.limits : null),
      liveError: limitsFresh ? '' : state.usage.liveError,
    },
    calendar: state.calendar,
  };
}
let lastSent = '';
function broadcast(force) {
  const { now, ...rest } = snapshot();
  const body = JSON.stringify(rest);
  if (!force && body === lastSent) return;
  lastSent = body;
  const msg = `data: ${JSON.stringify({ now, ...rest })}\n\n`;
  for (const res of clients) res.write(msg);
}
media.on('state', () => broadcast());
media.on('error', () => {});

// ---- data refreshers ----
// Last good ICS text per calendar url, so one failing feed keeps its previous events.
let calendarTexts = new Map();
async function refreshCalendar() {
  const cals = calendarList(config);
  if (!cals.length) return;
  const errors = [];
  await Promise.all(cals.map(async cal => {
    try { calendarTexts.set(cal.url, await fetchIcs(cal.url, ROOT)); }
    catch (e) { errors.push(`${cal.name} update failed (${e.message})`); }
  }));
  state.calendar = { ...state.calendar, fetchedAt: Date.now(), error: errors.join(' · '), calendars: cals.map(({ name, color }) => ({ name, color })) };
  recomputeCalendar();
  broadcast();
}
const eventsFor = cachedEvents();
function recomputeCalendar() { // also drops events from before today between fetches
  const cals = calendarList(config);
  state.calendar.events = eventsFor(cals.map(cal => ({ cal, text: calendarTexts.get(cal.url) })), new Date(), config.calendarDays || 3, { includeEarlierToday: true });
}
async function refreshLogs() {
  // Token totals only show when the real limits are missing, so don't scan the logs while we have them.
  const lim = state.usage.limits;
  if (lim && lim.fiveHour && lim.weekly && Date.now() - state.usage.limitsAt < STATUSLINE_FRESH_MS) return;
  try { state.usage.logs = await fromLogs(PROJECTS_DIR, Date.now()); } catch {}
  broadcast();
}

// ---- HTTP ----
function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > limit) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => resolve(d));
    req.on('error', reject);
  });
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

// Listening on 127.0.0.1 isn't enough: any website open in a browser can send requests here. The Host check
// stops DNS rebinding (reading the calendar), the Origin check stops other sites pressing the hub's buttons.
function isLocal(req) {
  const hosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  const { host, origin } = req.headers;
  return hosts.includes(host) && (origin === undefined || hosts.some(h => origin === `http://${h}`));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!isLocal(req)) { res.writeHead(403); return res.end('forbidden'); }
  try {
    if (req.method === 'GET' && url.pathname === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      clients.add(res);
      res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/hook') {
      const ev = JSON.parse(await readBody(req));
      sessions.apply(ev, Date.now());
      res.end('ok');
      return broadcast();
    }
    if (req.method === 'POST' && url.pathname === '/statusline') {
      const lim = fromStatusLine(JSON.parse(await readBody(req)));
      if (lim) setLimits(lim);
      res.end('ok');
      return broadcast();
    }
    if (req.method === 'POST' && url.pathname === '/volume') {
      const level = Number(url.searchParams.get('level'));
      const ok = Number.isInteger(level) && level >= 0 && level <= 100 && media.send(`volume ${level}`);
      res.writeHead(ok ? 200 : 400); return res.end(ok ? 'ok' : 'bad level');
    }
    if (req.method === 'POST' && url.pathname.startsWith('/media/')) {
      const ok = media.send(url.pathname.slice(7));
      res.writeHead(ok ? 200 : 400); res.end(ok ? 'ok' : 'bad command');
      return;
    }
    if (req.method === 'POST' && url.pathname.startsWith('/open/')) {
      const app = appList(config).find(a => a.id === url.pathname.slice(6));
      if (!app) { res.writeHead(404); return res.end('unknown app'); }
      // Same as clicking it in Start: launches the app, or brings it forward if it's already open.
      require('node:child_process').spawn('explorer.exe', ['shell:AppsFolder\\' + app.aumid], { detached: true, stdio: 'ignore' }).unref();
      return res.end('ok');
    }
    if (req.method === 'GET' && url.pathname === '/installed-apps') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(await installedApps()));
    }
    if (req.method === 'POST' && url.pathname === '/apps') {
      let body; try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      const next = buildApps(body && body.aumids, await installedApps(), appList(config));
      if (!next) { res.writeHead(400); return res.end('bad apps'); }
      const onDisk = readConfig() || {};
      onDisk.apps = next;
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(onDisk, null, 2) + '\n');
      config.apps = next;
      refreshIcons();
      res.end('ok');
      return broadcast();
    }
    if (req.method === 'POST' && url.pathname === '/join') {
      // Only links the calendar itself found (Teams / Meet / Zoom) can be opened, looked up by event id.
      const ev = (state.calendar.events || []).find(e => e.id === url.searchParams.get('id'));
      if (!ev || !ev.join) { res.writeHead(404); return res.end('no meeting link'); }
      // Teams links go straight to the Teams app instead of a browser tab first.
      const target = ev.join.replace(/^https:\/\/teams\.microsoft\.com\//i, 'msteams:/');
      // Not explorer.exe: it reads "msteams:/l/..." as a folder path and opens File Explorer. The URL handler
      // passes it to whichever app owns the link type (Teams, the browser for Meet/Zoom).
      require('node:child_process').spawn('rundll32.exe', ['url.dll,FileProtocolHandler', target], { detached: true, stdio: 'ignore' }).unref();
      return res.end('ok');
    }
    if (req.method === 'GET' && url.pathname === '/art') {
      const art = media.art();
      if (!art) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': art.type, 'cache-control': 'max-age=3600', 'x-content-type-options': 'nosniff' });
      return res.end(art.buf);
    }
    if (req.method === 'GET' && url.pathname === '/wallpaper') {
      return fs.readFile(WALLPAPER, (err, buf) => {
        if (err) { res.writeHead(404); return res.end(); }
        const type = buf[0] === 0x89 ? 'image/png' : buf[0] === 0x42 && buf[1] === 0x4d ? 'image/bmp' : 'image/jpeg';
        res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=86400' }); res.end(buf);
      });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/icons/')) {
      const id = url.pathname.slice(7).replace(/\.png$/, '');
      if (!appList(config).some(a => a.id === id)) { res.writeHead(404); return res.end(); }
      return fs.readFile(path.join(ICON_DIR, `${id}.png`), (err, buf) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=3600' }); res.end(buf);
      });
    }
    if (req.method === 'POST' && url.pathname === '/settings') {
      let body; try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      const next = validateSettings(body);
      const names = calendarList(config).map(c => c.name);
      const unknown = next && Object.keys(next.calendarColors || {}).some(n => !names.includes(n));
      if (!next || unknown) { res.writeHead(400); return res.end('bad settings'); }
      // Merge into a fresh read of the file so every other key (calendar links etc.) is kept.
      const onDisk = readConfig() || {};
      if (next.calendarColors) next.calendarColors = { ...onDisk.calendarColors, ...next.calendarColors };
      Object.assign(onDisk, next);
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(onDisk, null, 2) + '\n');
      Object.assign(config, next);
      if (next.calendarColors && state.calendar.calendars) { // recolour what's already loaded
        state.calendar = { ...state.calendar, calendars: calendarList(config).map(({ name, color }) => ({ name, color })) };
        recomputeCalendar();
      }
      res.end('ok');
      return broadcast();
    }
    if (req.method === 'POST' && url.pathname === '/dismiss') {
      const id = url.searchParams.get('id');
      sessions.apply({ hook_event_name: 'SessionEnd', session_id: id }, Date.now());
      res.end('ok');
      return broadcast();
    }
    if (req.method === 'GET') {
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const full = path.join(ROOT, 'public', path.normalize(file));
      if (!full.startsWith(path.join(ROOT, 'public'))) { res.writeHead(403); return res.end(); }
      return fs.readFile(full, (err, buf) => {
        if (err) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'content-type': TYPES[path.extname(full)] || 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(buf);
      });
    }
    res.writeHead(404); res.end();
  } catch (e) {
    res.writeHead(400); res.end(String(e.message));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Command Hub on http://127.0.0.1:${PORT}`);
  refreshCalendar();
  refreshLogs();
  refreshIcons();
  setInterval(refreshCalendar, (config.calendarRefreshMinutes || 5) * 60 * 1000);
  setInterval(refreshLogs, 60 * 1000);
  if (config.liveUsage === true && !process.env.HUB_NO_LIVE) refreshLive();
  setInterval(() => { recomputeCalendar(); broadcast(); }, 5000); // sends only if something changed
});

process.on('SIGINT', () => { media.stop(); process.exit(0); });
process.on('exit', () => media.stop()); // also when the Electron app quits
