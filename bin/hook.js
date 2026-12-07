#!/usr/bin/env node
// Claude Code hook: forwards the event to the Command Hub. Never prints, always exits 0.
const { post, readStdin } = require('./post');

// Tool events carry whole file contents and command output. Send only what src/sessions.js and
// src/activity.js read: a big event would be refused by the hub, and nothing else needs to leave Claude Code.
function trim(ev) {
  const pick = (from, keys) => Object.fromEntries(keys.filter(k => from[k] !== undefined).map(k => [k, from[k]]));
  const out = pick(ev, ['hook_event_name', 'session_id', 'cwd', 'message', 'tool_name']);
  if (ev.tool_input && typeof ev.tool_input === 'object') out.tool_input = pick(ev.tool_input, ['file_path', 'notebook_path', 'path', 'description']);
  return out;
}

module.exports = { trim };

if (require.main === module) {
  (async () => {
    try {
      const ev = JSON.parse(await readStdin()); // only forward valid JSON
      await post('/hook', JSON.stringify(trim(ev)));
    } catch { /* hub down or bad input: ignore */ }
    process.exit(0);
  })();
}
