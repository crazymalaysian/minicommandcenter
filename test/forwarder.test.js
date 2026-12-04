const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const run = (script, input) => {
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', script)], {
    input, env: { ...process.env, HUB_PORT: '7799' }, encoding: 'utf8', timeout: 5000,
  });
  return { ...r, ms: Date.now() - t };
};

test('hook forwarder exits 0, silent and fast when hub is down', () => {
  const r = run('hook.js', JSON.stringify({ hook_event_name: 'Stop', session_id: 'x' }));
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.stdout, '');
  assert.ok(r.ms < 1500, `took ${r.ms}ms`);
});

test('hook forwarder survives garbage input', () => {
  assert.strictEqual(run('hook.js', 'not json').status, 0);
});

test('status line prints limits even when hub is down', () => {
  const r = run('statusline.js', JSON.stringify({ model: { display_name: 'Opus' }, rate_limits: { five_hour: { used_percentage: 78.4 }, seven_day: { used_percentage: 31 } } }));
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /Opus/);
  assert.match(r.stdout, /5h 78%/);
  assert.match(r.stdout, /wk 31%/);
});
