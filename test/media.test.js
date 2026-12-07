const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chooseBridge } = require('../src/media');

const EXE = path.join(__dirname, '..', 'bridge', 'media.exe');

test('uses the compiled bridge when it exists, otherwise PowerShell', () => {
  assert.strictEqual(chooseBridge({ exeExists: true, env: {}, failures: 0 }).file, EXE);
  assert.strictEqual(chooseBridge({ exeExists: false, env: {}, failures: 0 }).file, 'powershell.exe');
});

test('HUB_MEDIA_BRIDGE=ps1 forces PowerShell, and a bridge that keeps crashing is replaced', () => {
  assert.strictEqual(chooseBridge({ exeExists: true, env: { HUB_MEDIA_BRIDGE: 'ps1' }, failures: 0 }).file, 'powershell.exe');
  assert.strictEqual(chooseBridge({ exeExists: true, env: {}, failures: 3 }).file, 'powershell.exe');
  assert.ok(chooseBridge({ exeExists: false, env: {}, failures: 0 }).args.includes('-File'));
});

test('compiled bridge prints a state line and quits when its input closes', { skip: !fs.existsSync(EXE) }, async t => {
  const child = spawn(EXE, [], { windowsHide: true });
  t.after(() => child.kill()); // never leave it running if an assertion fails
  const line = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no output')), 8000);
    let buf = ''; // a state line with album art is far bigger than one chunk
    child.stdout.on('data', d => { buf += d; const i = buf.indexOf('\n'); if (i >= 0) { clearTimeout(timer); resolve(buf.slice(0, i)); } });
  });
  const s = JSON.parse(line);
  for (const k of ['app', 'title', 'artist', 'status', 'pos', 'end', 'updated', 'shuffle', 'repeat', 'volume', 'muted']) assert.ok(k in s, k);
  const exited = new Promise(r => child.on('exit', r));
  child.stdin.end();
  await Promise.race([exited, new Promise((_, rej) => setTimeout(() => rej(new Error('did not exit')), 4000))]);
});

test('album art is kept as bytes and addressed by its content', () => {
  const { readArt } = require('../src/media');
  const uri = bytes => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  const a = readArt(uri('cover one'));
  assert.strictEqual(a.type, 'image/png');
  assert.strictEqual(String(a.buf), 'cover one');
  assert.strictEqual(readArt(uri('cover one')).ver, a.ver); // same picture, same address, even after a restart
  assert.notStrictEqual(readArt(uri('cover two')).ver, a.ver);
  assert.strictEqual(readArt(''), null);
  assert.strictEqual(readArt('data:text/html;base64,PGI+'), null); // only images
});
