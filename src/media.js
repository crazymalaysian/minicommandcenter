const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { createHash } = require('node:crypto');
const readline = require('node:readline');

const SCRIPT = path.join(__dirname, '..', 'bridge', 'media.ps1');
const EXE = path.join(__dirname, '..', 'bridge', 'media.exe');

// The compiled bridge (built by scripts/build-bridge.js) uses far less memory than the PowerShell script,
// which stays as the fallback: used when the build isn't there, when HUB_MEDIA_BRIDGE=ps1, or after the exe
// has failed to start three times in a row.
function chooseBridge({ exeExists, env, failures }) {
  if (exeExists && env.HUB_MEDIA_BRIDGE !== 'ps1' && failures < 3) return { file: EXE, args: [] };
  return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT] };
}
const COMMANDS = new Set(['toggle', 'play', 'pause', 'next', 'prev', 'shuffle', 'repeat', 'mute']);
// "volume 0" … "volume 100" as well
const isVolume = cmd => /^volume (\d{1,3})$/.test(cmd) && Number(cmd.slice(7)) <= 100;

// The bridge sends the cover as a data: URI. Kept in the state it would be re-sent to the page with every
// update, so hold the bytes here and give the page a short address that changes only with the picture.
function readArt(uri) {
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/.exec(uri || '');
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  return { buf, type: m[1], ver: createHash('sha1').update(buf).digest('hex').slice(0, 12) };
}

function createMedia() {
  const em = new EventEmitter();
  let child = null;
  let state = { status: 'None', title: '', artist: '', app: '', pos: 0, end: 0, updated: 0, art: '', shuffle: null, repeat: null, volume: null, muted: false };
  let stopped = false;
  let art = null;
  let failures = 0; // quick exits in a row

  function start() {
    const bridge = chooseBridge({ exeExists: require('node:fs').existsSync(EXE), env: process.env, failures });
    const startedAt = Date.now();
    child = spawn(bridge.file, bridge.args, { windowsHide: true });
    child.on('error', () => {}); // a missing program surfaces as 'exit' below
    readline.createInterface({ input: child.stdout }).on('line', line => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (m.art !== undefined) art = readArt(m.art);
      state = { ...state, ...m, art: art ? `/art?v=${art.ver}` : '' };
      em.emit('state', state);
    });
    child.stderr.on('data', d => em.emit('error', String(d)));
    child.on('exit', () => {
      child = null;
      failures = Date.now() - startedAt < 5000 ? failures + 1 : 0;
      if (!stopped) setTimeout(start, 3000);
    });
  }

  em.send = cmd => {
    if ((!COMMANDS.has(cmd) && !isVolume(cmd)) || !child) return false;
    child.stdin.write(cmd + '\n');
    return true;
  };
  em.get = () => state;
  em.art = () => art;
  em.stop = () => { stopped = true; if (child) child.kill(); };
  start();
  return em;
}

module.exports = { createMedia, COMMANDS, chooseBridge, readArt };
