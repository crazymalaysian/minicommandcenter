const test = require('node:test');
const assert = require('node:assert');
const { createSessions } = require('../src/sessions');

const ev = (name, extra = {}) => ({ hook_event_name: name, session_id: 's1', cwd: 'C:\\Users\\me\\Projects\\my-app', ...extra });

test('prompt submit marks working, project from Windows cwd', () => {
  const s = createSessions({ ageOutMs: 60000 });
  s.apply(ev('UserPromptSubmit'), 1000);
  assert.deepStrictEqual(s.list(1000)[0], { id: 's1', project: 'my-app', state: 'working', since: 1000, message: '', activity: 'Thinking…', activityAt: 1000 });
});

test('notification marks waiting with message; stop marks done', () => {
  const s = createSessions({ ageOutMs: 60000 });
  s.apply(ev('Notification', { message: 'Claude needs your permission to use Bash' }), 1000);
  assert.strictEqual(s.list(1000)[0].state, 'waiting');
  assert.strictEqual(s.list(1000)[0].message, 'Claude needs your permission to use Bash');
  s.apply(ev('Stop'), 2000);
  assert.strictEqual(s.list(2000)[0].state, 'done');
});

test('tool use after waiting goes back to working', () => {
  const s = createSessions({ ageOutMs: 60000 });
  s.apply(ev('Notification', { message: 'x' }), 1000);
  s.apply(ev('PreToolUse'), 1500);
  assert.strictEqual(s.list(1500)[0].state, 'working');
});

test('session end removes; idle sessions age out but waiting ones do not', () => {
  const s = createSessions({ ageOutMs: 1000 });
  s.apply(ev('Stop'), 0);
  s.apply(ev('Notification', { session_id: 's2', message: 'm' }), 0);
  assert.deepStrictEqual(s.list(5000).map(x => x.id), ['s2']);
  s.apply(ev('SessionEnd', { session_id: 's2' }), 5000);
  assert.strictEqual(s.list(5000).length, 0);
});

test('waiting sorted first, then working, then done', () => {
  const s = createSessions({ ageOutMs: 60000 });
  s.apply(ev('Stop', { session_id: 'a' }), 0);
  s.apply(ev('UserPromptSubmit', { session_id: 'b' }), 0);
  s.apply(ev('Notification', { session_id: 'c', message: '' }), 0);
  assert.deepStrictEqual(s.list(0).map(x => x.state), ['waiting', 'working', 'done']);
});

test('since only changes when state changes', () => {
  const s = createSessions({ ageOutMs: 60000 });
  s.apply(ev('UserPromptSubmit'), 1000);
  s.apply(ev('PreToolUse'), 2000);
  assert.strictEqual(s.list(2000)[0].since, 1000);
});
