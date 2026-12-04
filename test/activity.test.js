const test = require('node:test');
const assert = require('node:assert');
const { describe } = require('../src/activity');
const { createSessions } = require('../src/sessions');

test('tool events become a short line', () => {
  assert.strictEqual(describe({ tool_name: 'Edit', tool_input: { file_path: 'D:\\Dev Work\\command-hub\\server.js' } }), 'Edited server.js');
  assert.strictEqual(describe({ tool_name: 'Read', tool_input: { file_path: '/home/x/a.md' } }), 'Read a.md');
  assert.strictEqual(describe({ tool_name: 'Grep', tool_input: { pattern: 'x' } }), 'Searched the code');
  assert.strictEqual(describe({ tool_name: 'mcp__claude-in-chrome__navigate', tool_input: {} }), 'chrome: navigate');
  assert.strictEqual(describe({}), '');
});

test('shell commands never leak the command, only its description', () => {
  const secret = 'curl -H "Authorization: Bearer sk-abc123" https://api.example.com';
  assert.strictEqual(describe({ tool_name: 'Bash', tool_input: { command: secret, description: 'Call the API' } }), 'Ran: Call the API');
  assert.strictEqual(describe({ tool_name: 'Bash', tool_input: { command: secret } }), 'Ran a command');
  assert.ok(describe({ tool_name: 'PowerShell', tool_input: { command: 'x', description: 'a'.repeat(200) } }).length <= 60);
});

test('sessions keep the last activity while working and drop it when done', () => {
  const s = createSessions({ ageOutMs: 60000 });
  s.apply({ hook_event_name: 'UserPromptSubmit', session_id: 'a', cwd: 'D:/p/hub', prompt: 'private words' }, 1000);
  assert.strictEqual(s.list(1000)[0].activity, 'Thinking…');
  s.apply({ hook_event_name: 'PostToolUse', session_id: 'a', tool_name: 'Edit', tool_input: { file_path: 'x/app.js' } }, 2000);
  const [w] = s.list(2000);
  assert.strictEqual(w.activity, 'Edited app.js');
  assert.strictEqual(w.activityAt, 2000);
  assert.ok(!JSON.stringify(s.list(2000)).includes('private words'));
  s.apply({ hook_event_name: 'Stop', session_id: 'a' }, 3000);
  assert.strictEqual(s.list(3000)[0].activity, '');
});
