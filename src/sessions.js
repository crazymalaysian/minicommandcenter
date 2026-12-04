const { describe } = require('./activity');

const STATE_BY_EVENT = {
  SessionStart: 'done',
  UserPromptSubmit: 'working',
  PreToolUse: 'working',
  PostToolUse: 'working',
  Notification: 'waiting',
  Stop: 'done',
};
const ORDER = { waiting: 0, working: 1, done: 2 };
const WAITING_MAX_MS = 8 * 60 * 60 * 1000;

function projectName(cwd) {
  if (!cwd) return 'unknown';
  const parts = String(cwd).split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] || 'unknown';
}

function createSessions({ ageOutMs }) {
  const map = new Map();

  function apply(e, now) {
    const id = e && e.session_id;
    if (!id) return;
    if (e.hook_event_name === 'SessionEnd') { map.delete(id); return; }
    const state = STATE_BY_EVENT[e.hook_event_name];
    if (!state) return;
    const prev = map.get(id);
    map.set(id, {
      id,
      project: projectName(e.cwd || (prev && prev.project)),
      state,
      since: prev && prev.state === state ? prev.since : now,
      message: state === 'waiting' ? (e.message || '') : '',
      ...activity(e, prev, state, now),
      lastSeen: now,
    });
  }

  // Latest step while working (from tool events); a new prompt shows "Thinking…" until the first tool runs.
  function activity(e, prev, state, now) {
    if (state !== 'working') return { activity: '', activityAt: 0 };
    const text = e.hook_event_name === 'UserPromptSubmit' ? 'Thinking…' : describe(e);
    if (text) return { activity: text, activityAt: now };
    return { activity: (prev && prev.activity) || '', activityAt: (prev && prev.activityAt) || 0 };
  }

  function list(now) {
    for (const [id, s] of map) {
      const limit = s.state === 'waiting' ? WAITING_MAX_MS : ageOutMs;
      if (now - s.lastSeen > limit) map.delete(id);
    }
    return [...map.values()]
      .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.since - b.since)
      .map(({ lastSeen, ...rest }) => rest);
  }

  return { apply, list };
}

module.exports = { createSessions, projectName };
