#!/usr/bin/env node
// Claude Code hook: forwards the event to the Command Hub. Never prints, always exits 0.
const { post, readStdin } = require('./post');

(async () => {
  try {
    const input = await readStdin();
    JSON.parse(input); // only forward valid JSON
    await post('/hook', input);
  } catch { /* hub down or bad input: ignore */ }
  process.exit(0);
})();
