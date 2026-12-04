const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const readline = require('node:readline');

const SCRIPT = path.join(__dirname, '..', 'bridge', 'media.ps1');
const COMMANDS = new Set(['toggle', 'play', 'pause', 'next', 'prev', 'shuffle', 'repeat', 'mute']);
// "volume 0" … "volume 100" as well
const isVolume = cmd => /^volume (\d{1,3})$/.test(cmd) && Number(cmd.slice(7)) <= 100;

function createMedia() {
  const em = new EventEmitter();
  let child = null;
  let state = { status: 'None', title: '', artist: '', app: '', pos: 0, end: 0, updated: 0, art: '', shuffle: null, repeat: null, volume: null, muted: false };
  let stopped = false;

  function start() {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { windowsHide: true });
    readline.createInterface({ input: child.stdout }).on('line', line => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      state = { ...state, ...m, art: m.art !== undefined ? m.art : state.art };
      em.emit('state', state);
    });
    child.stderr.on('data', d => em.emit('error', String(d)));
    child.on('exit', () => {
      child = null;
      if (!stopped) setTimeout(start, 3000);
    });
  }

  em.send = cmd => {
    if ((!COMMANDS.has(cmd) && !isVolume(cmd)) || !child) return false;
    child.stdin.write(cmd + '\n');
    return true;
  };
  em.get = () => state;
  em.stop = () => { stopped = true; if (child) child.kill(); };
  start();
  return em;
}

module.exports = { createMedia, COMMANDS };
