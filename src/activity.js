// One short line for "what is this session doing", from a PostToolUse hook event. Shell commands are shown by
// the description Claude writes for them, never the command itself (commands can contain tokens).
const base = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const clip = (s, n = 60) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

function describe(e) {
  const tool = e && e.tool_name;
  if (!tool) return '';
  const i = e.tool_input || {};
  const file = base(i.file_path || i.notebook_path || i.path);
  switch (tool) {
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return file ? `Edited ${file}` : 'Edited a file';
    case 'Write': return file ? `Wrote ${file}` : 'Wrote a file';
    case 'Read': return file ? `Read ${file}` : 'Read a file';
    case 'Bash': case 'PowerShell': return i.description ? `Ran: ${clip(i.description, 52)}` : 'Ran a command';
    case 'Grep': case 'Glob': return 'Searched the code';
    case 'WebSearch': return 'Searched the web';
    case 'WebFetch': return 'Read a web page';
    case 'Task': case 'Agent': return i.description ? `Subagent: ${clip(i.description, 48)}` : 'Ran a subagent';
    case 'TodoWrite': case 'TaskCreate': case 'TaskUpdate': return 'Updated its task list';
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  if (mcp) return clip(`${mcp[1].replace(/^claude[-_]in[-_]/, '').replace(/[-_]/g, ' ')}: ${mcp[2].replace(/_/g, ' ')}`);
  return clip(`Used ${tool}`);
}

module.exports = { describe };
