#!/usr/bin/env node
// Claude Code status line: forwards input to the Command Hub and prints a short line.
const { post, readStdin } = require('./post');

(async () => {
  let line = '';
  try {
    const input = await readStdin();
    const j = JSON.parse(input);
    const parts = [];
    if (j.model && j.model.display_name) parts.push(j.model.display_name);
    const rl = j.rate_limits || {};
    if (rl.five_hour && typeof rl.five_hour.used_percentage === 'number') parts.push(`5h ${Math.round(rl.five_hour.used_percentage)}%`);
    if (rl.seven_day && typeof rl.seven_day.used_percentage === 'number') parts.push(`wk ${Math.round(rl.seven_day.used_percentage)}%`);
    line = parts.join(' · ');
    await post('/statusline', input, 300);
  } catch { /* ignore */ }
  process.stdout.write(line);
  process.exit(0);
})();
