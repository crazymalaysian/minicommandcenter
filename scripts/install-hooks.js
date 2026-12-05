// Adds Command Hub hooks + status line to ~/.claude/settings.json. Idempotent; backs up first.
// Usage: node scripts/install-hooks.js [--uninstall]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');
const BIN = path.resolve(__dirname, '..', 'bin').replace(/\\/g, '/');
const HOOK_CMD = `node "${BIN}/hook.js"`;
const STATUS_CMD = `node "${BIN}/statusline.js"`;
const EVENTS = ['UserPromptSubmit', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd'];
const uninstall = process.argv.includes('--uninstall');
// Ours are the commands that run a script from this copy's bin folder, whatever the folder is called.
const isOurs = command => String(command || '').toLowerCase().includes(`"${BIN}/`.toLowerCase());

const raw = fs.existsSync(SETTINGS) ? fs.readFileSync(SETTINGS, 'utf8') : '{}';
const s = JSON.parse(raw);
fs.writeFileSync(`${SETTINGS}.bak-command-hub`, raw);

s.hooks = s.hooks || {};
for (const ev of EVENTS) {
  const groups = (s.hooks[ev] || [])
    .map(g => ({ ...g, hooks: (g.hooks || []).filter(h => !isOurs(h.command)) }))
    .filter(g => g.hooks.length);
  if (!uninstall) groups.push({ hooks: [{ type: 'command', command: HOOK_CMD, timeout: 5 }] });
  if (groups.length) s.hooks[ev] = groups; else delete s.hooks[ev];
}
if (!Object.keys(s.hooks).length) delete s.hooks;

const ours = s.statusLine && isOurs(s.statusLine.command);
if (uninstall) { if (ours) delete s.statusLine; }
else if (!s.statusLine || ours) s.statusLine = { type: 'command', command: STATUS_CMD };
else console.log('Kept your existing statusLine; usage % will come from log totals instead.');

fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
console.log(`${uninstall ? 'Removed' : 'Installed'} Command Hub hooks in ${SETTINGS} (backup: settings.json.bak-command-hub)`);
