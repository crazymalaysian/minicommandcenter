const test = require('node:test');
const assert = require('node:assert');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const PORT = 7798;
const env = { ...process.env, HUB_PORT: String(PORT), HUB_NO_LIVE: '1', HUB_DATA_DIR: require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'hub-data-')) };

function firstEvent() {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: '/events' }, res => {
      let buf = '';
      res.on('data', c => {
        buf += c;
        const i = buf.indexOf('\n\n');
        if (i >= 0) { res.destroy(); resolve(JSON.parse(buf.slice(6, i))); }
      });
    }).on('error', reject);
  });
}

test('settings are saved to config.json without losing other keys', async t => {
  const fs = require('node:fs');
  const cfgPath = path.join(env.HUB_DATA_DIR, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ icsUrl: 'x.ics' }));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...env, HUB_CONFIG: cfgPath } });
  t.after(() => srv.kill());
  await new Promise(r => srv.stdout.once('data', r));

  const post = body => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/settings', method: 'POST' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end(body);
  });
  assert.strictEqual((await firstEvent()).settings.theme, 'dark');
  assert.strictEqual(await post(JSON.stringify({ theme: 'light', font: 'Georgia' })), 200);
  assert.deepStrictEqual((await firstEvent()).settings, { theme: 'light', font: 'Georgia', background: 'frosted' });
  const saved = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.strictEqual(saved.icsUrl, 'x.ics');
  assert.strictEqual(saved.theme, 'light');
  assert.strictEqual(await post(JSON.stringify({ theme: 'pink' })), 400);
  assert.strictEqual(await post('not json'), 400);
  assert.strictEqual(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).theme, 'light');
});

test('app shortcuts only open known apps', async t => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env });
  t.after(() => srv.kill());
  await new Promise(r => srv.stdout.once('data', r));
  const post = p => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'POST' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
  assert.strictEqual(await post('/open/notepad'), 404);
  assert.strictEqual(await post('/open/..%2Fcmd'), 404);
  const snap = await firstEvent();
  assert.ok(snap.apps.some(a => a.id === 'whatsapp' && a.name === 'WhatsApp'));
  assert.strictEqual(snap.fonts.length, 20);
  const postJson = (p, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'POST' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end(body);
  });
  assert.strictEqual(await postJson('/apps', JSON.stringify({ aumids: ['not-installed!x'] })), 400);
  assert.strictEqual(await postJson('/apps', 'nope'), 400);
  assert.strictEqual(await post('/join?id=nothing'), 404);
  const status = p => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: PORT, path: p }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject));
  assert.strictEqual(await status('/icons/notepad.png'), 404);
});

test('changing a setting does not reload the calendars', async t => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hub-cal-'));
  const ics = path.join(dir, 'cal.ics');
  const d = new Date(Date.now() + 86400000);
  const stamp = d.toISOString().slice(0, 10).replace(/-/g, '');
  fs.writeFileSync(ics, `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a1\r\nDTSTAMP:${stamp}T000000Z\r\nDTSTART:${stamp}T100000Z\r\nDTEND:${stamp}T110000Z\r\nSUMMARY:Standup\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  const cfgPath = path.join(dir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ icsUrl: ics }));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...env, HUB_CONFIG: cfgPath } });
  t.after(() => srv.kill());
  await new Promise(r => srv.stdout.once('data', r));

  let before;
  for (let i = 0; i < 20; i++) { before = await firstEvent(); if (before.calendar.events.length) break; await new Promise(r => setTimeout(r, 100)); }
  assert.strictEqual(before.calendar.events.length, 1);
  await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/settings', method: 'POST' }, res => { res.resume(); res.on('end', resolve); });
    req.on('error', reject); req.end(JSON.stringify({ theme: 'light' }));
  });
  await new Promise(r => setTimeout(r, 3000)); // config file watcher polls every 2 s
  const after = await firstEvent();
  assert.strictEqual(after.calendar.events.length, 1);
  assert.strictEqual(after.calendar.fetchedAt, before.calendar.fetchedAt, 'calendar was re-fetched after a settings change');
});

test('a picked calendar colour is saved and shown without reloading the feed', async t => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hub-col-'));
  const ics = path.join(dir, 'cal.ics');
  const stamp = new Date(Date.now() + 86400000).toISOString().slice(0, 10).replace(/-/g, '');
  fs.writeFileSync(ics, `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a1\r\nDTSTAMP:${stamp}T000000Z\r\nDTSTART:${stamp}T100000Z\r\nDTEND:${stamp}T110000Z\r\nSUMMARY:Standup\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  const cfgPath = path.join(dir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ calendars: [{ name: 'Work', url: ics }], calendarColors: { Old: '#ffb547' } }));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...env, HUB_CONFIG: cfgPath } });
  t.after(() => srv.kill());
  await new Promise(r => srv.stdout.once('data', r));
  const post = body => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/settings', method: 'POST' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
  let before;
  for (let i = 0; i < 20; i++) { before = await firstEvent(); if (before.calendar.events.length) break; await new Promise(r => setTimeout(r, 100)); }
  assert.ok(before.calendarSwatches.includes('#ff6b6b'));

  assert.strictEqual(await post({ calendarColors: { Nope: '#ff6b6b' } }), 400);
  assert.strictEqual(await post({ calendarColors: { Work: '#ff6b6b' } }), 200);
  const after = await firstEvent();
  assert.strictEqual(after.calendar.events[0].color, '#ff6b6b');
  assert.deepStrictEqual(after.calendar.calendars, [{ name: 'Work', color: '#ff6b6b' }]);
  const saved = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.deepStrictEqual(saved.calendarColors, { Old: '#ffb547', Work: '#ff6b6b' });
  assert.strictEqual(saved.calendars[0].url, ics);
  await new Promise(r => setTimeout(r, 3000)); // config file watcher polls every 2 s
  assert.strictEqual((await firstEvent()).calendar.fetchedAt, before.calendar.fetchedAt, 'calendar was re-fetched after a colour change');
});

test('hook + statusline flow into the event stream', async t => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env });
  t.after(() => srv.kill());
  await new Promise(r => srv.stdout.once('data', r));

  const fwd = (script, obj) => spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', script)], { env, input: JSON.stringify(obj) });
  fwd('hook.js', { hook_event_name: 'Notification', session_id: 't1', cwd: 'D:\\Dev Work\\my-app', message: 'needs permission' });
  fwd('statusline.js', { rate_limits: { five_hour: { used_percentage: 42, resets_at: 1764700000 }, seven_day: { used_percentage: 12 } } });

  const s = await firstEvent();
  assert.strictEqual(s.sessions[0].project, 'my-app');
  assert.strictEqual(s.sessions[0].state, 'waiting');
  assert.strictEqual(s.usage.limits.fiveHour.pct, 42);
  assert.ok('media' in s && 'calendar' in s);
});

test('requests from other websites are refused', async t => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env });
  t.after(() => srv.kill());
  await new Promise(r => srv.stdout.once('data', r));
  const status = (method, p, headers) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers }, res => { resolve(res.statusCode); res.destroy(); });
    req.on('error', reject); req.end();
  });
  assert.strictEqual(await status('POST', '/dismiss?id=x', { origin: 'https://evil.example' }), 403);
  assert.strictEqual(await status('POST', '/dismiss?id=x', { origin: 'null' }), 403);
  assert.strictEqual(await status('GET', '/events', { host: `evil.example:${PORT}` }), 403); // DNS rebinding
  assert.strictEqual(await status('POST', '/dismiss?id=x', { origin: `http://127.0.0.1:${PORT}` }), 200);
  assert.strictEqual(await status('POST', '/dismiss?id=x', { host: `localhost:${PORT}`, origin: `http://localhost:${PORT}` }), 200);
  assert.strictEqual(await status('POST', '/dismiss?id=x', {}), 200); // the hook forwarders send no Origin
});

test('a huge tool event still updates the session, and file contents are not forwarded', async t => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env });
  t.after(() => srv.kill());
  await new Promise(r => srv.stdout.once('data', r));
  const big = 'x'.repeat(1.6e6);
  spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'hook.js')], {
    env, input: JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 'big', cwd: 'C:/p/my-app', tool_name: 'Write', tool_input: { file_path: 'C:/p/my-app/data.json', content: big }, tool_response: { content: big } }),
  });
  const s = (await firstEvent()).sessions.find(x => x.id === 'big');
  assert.ok(s, 'session missing');
  assert.strictEqual(s.activity, 'Wrote data.json');
});

test('trim keeps only what the hub reads', () => {
  const { trim } = require('../bin/hook.js');
  assert.deepStrictEqual(trim({ hook_event_name: 'PostToolUse', session_id: 's', cwd: 'c', tool_name: 'Bash', tool_input: { command: 'secret', description: 'List files' }, tool_response: 'out', prompt: 'p' }),
    { hook_event_name: 'PostToolUse', session_id: 's', cwd: 'c', tool_name: 'Bash', tool_input: { description: 'List files' } });
});
