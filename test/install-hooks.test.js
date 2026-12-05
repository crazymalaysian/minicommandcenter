const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('hooks install once and uninstall cleanly whatever the folder is called', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-'));
  const script = path.join(tmp, 'some folder', 'scripts', 'install-hooks.js');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'install-hooks.js'), script);
  const settings = path.join(tmp, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(settings));
  const theirs = { type: 'command', command: 'node "C:/other/bin/hook.js"' };
  fs.writeFileSync(settings, JSON.stringify({ hooks: { Stop: [{ hooks: [theirs] }] } }));
  const run = (...args) => {
    execFileSync(process.execPath, [script, ...args], { env: { ...process.env, USERPROFILE: tmp, HOME: tmp } });
    return JSON.parse(fs.readFileSync(settings, 'utf8'));
  };
  run();
  const twice = run();
  assert.strictEqual(twice.hooks.Stop.length, 2); // theirs + ours, no duplicate
  assert.ok(twice.statusLine);
  const gone = run('--uninstall');
  assert.deepStrictEqual(gone, { hooks: { Stop: [{ hooks: [theirs] }] } });
});
