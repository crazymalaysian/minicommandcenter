const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fromStatusLine, fromOAuthUsage, fromLogs, estimateWindow, nextReset } = require('../src/usage');

test('fromStatusLine reads rate limits', () => {
  const r = fromStatusLine({ rate_limits: { five_hour: { used_percentage: 78.4, resets_at: 1764700000 }, seven_day: { used_percentage: 31, resets_at: 1765000000 } } });
  assert.deepStrictEqual(r, { fiveHour: { pct: 78.4, resetsAt: 1764700000000 }, weekly: { pct: 31, resetsAt: 1765000000000 } });
});

test('fromOAuthUsage reads utilization and ISO reset times', () => {
  const r = fromOAuthUsage({
    five_hour: { utilization: 64, resets_at: '2026-12-02T03:00:00.123+00:00' },
    seven_day: { utilization: 31.5, resets_at: '2026-12-06T19:46:00+00:00' },
    seven_day_opus: null,
  });
  assert.deepStrictEqual(r, {
    fiveHour: { pct: 64, resetsAt: Date.parse('2026-12-02T03:00:00.123Z') },
    weekly: { pct: 31.5, resetsAt: Date.parse('2026-12-06T19:46:00Z') },
  });
});

test('fromOAuthUsage: idle window has no reset time; junk returns null', () => {
  assert.deepStrictEqual(fromOAuthUsage({ five_hour: { utilization: 0, resets_at: null }, seven_day: { utilization: 2, resets_at: '2026-12-06T19:46:00Z' } }).fiveHour, { pct: 0, resetsAt: null });
  assert.strictEqual(fromOAuthUsage({ error: { type: 'authentication_error' } }), null);
  assert.strictEqual(fromOAuthUsage(null), null);
});

test('fromStatusLine returns null without rate limits', () => {
  assert.strictEqual(fromStatusLine({ model: {} }), null);
});

test('fromLogs sums assistant tokens inside windows, skipping junk', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
  fs.mkdirSync(path.join(dir, 'proj'));
  const now = Date.parse('2026-12-02T12:00:00Z');
  const line = (iso, n) => JSON.stringify({ type: 'assistant', timestamp: iso, message: { usage: { input_tokens: n, output_tokens: n, cache_creation_input_tokens: 0, cache_read_input_tokens: n } } });
  fs.writeFileSync(path.join(dir, 'proj', 'a.jsonl'), [
    line('2026-12-02T11:00:00Z', 10), // in 5h -> 30
    line('2026-11-30T11:00:00Z', 100), // in 7d only -> 300
    line('2026-11-01T11:00:00Z', 1000), // too old
    '{not json',
    JSON.stringify({ type: 'user', timestamp: '2026-12-02T11:00:00Z' }),
  ].join('\n'));
  const r = await fromLogs(dir, now);
  assert.deepStrictEqual(r, {
    fiveHour: { tokens: 30, start: Date.parse('2026-12-02T11:00:00Z'), resetsAt: Date.parse('2026-12-02T16:00:00Z') },
    weekly: { tokens: 330 },
  });
});

const T = s => Date.parse(`2026-12-02T${s}:00Z`);

test('estimateWindow: window starts at the hour of first activity', () => {
  assert.deepStrictEqual(estimateWindow([T('09:47'), T('10:30'), T('12:10')], T('12:30')), { start: T('09:00'), resetsAt: T('14:00') });
});

test('estimateWindow: activity after a window ends starts a new one', () => {
  assert.deepStrictEqual(estimateWindow([T('03:10'), T('07:20'), T('08:05'), T('09:00')], T('09:30')), { start: T('08:00'), resetsAt: T('13:00') });
});

test('estimateWindow: no open window when idle past reset', () => {
  assert.strictEqual(estimateWindow([T('03:10')], T('09:30')), null);
  assert.strictEqual(estimateWindow([], T('09:30')), null);
});

test('nextReset rolls a remembered reset forward by whole periods', () => {
  const week = 7 * 86400000;
  const known = Date.parse('2026-11-22T03:46:00Z');
  assert.strictEqual(nextReset(known, Date.parse('2026-12-02T12:00:00Z'), week), Date.parse('2026-12-06T03:46:00Z'));
  assert.strictEqual(nextReset(known, Date.parse('2026-11-20T00:00:00Z'), week), known);
  assert.strictEqual(nextReset(null, 0, week), null);
});

test('fromLogs only re-reads files that changed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
  const file = path.join(dir, 'a.jsonl');
  const now = Date.now();
  const line = n => JSON.stringify({ type: 'assistant', timestamp: new Date(now - 1000).toISOString(), message: { usage: { input_tokens: n } } }) + '\n';
  const stamp = new Date(now - 5000);
  const write = text => { fs.writeFileSync(file, text); fs.utimesSync(file, stamp, stamp); };
  const week = async () => (await fromLogs(dir, now)).weekly.tokens;
  write(line(11));
  assert.strictEqual(await week(), 11);
  write(line(22)); // same size and modified time: served from the cache
  assert.strictEqual(await week(), 11);
  write(line(22) + line(33)); // grew
  assert.strictEqual(await week(), 55);
  fs.rmSync(file);
  assert.strictEqual(await week(), 0);
});
