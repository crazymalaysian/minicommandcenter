const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const H5 = 5 * 60 * 60 * 1000;
const D7 = 7 * 24 * 60 * 60 * 1000;

// resets_at may be epoch seconds, epoch ms or an ISO string depending on version.
function toMs(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

function limit(x) {
  if (!x || typeof x.used_percentage !== 'number') return null;
  return { pct: x.used_percentage, resetsAt: toMs(x.resets_at) };
}

function fromStatusLine(json) {
  const rl = json && json.rate_limits;
  if (!rl) return null;
  const fiveHour = limit(rl.five_hour);
  const weekly = limit(rl.seven_day);
  if (!fiveHour && !weekly) return null;
  return { fiveHour, weekly };
}

// Response of Anthropic's account usage endpoint (same numbers as claude.ai Settings → Usage).
function fromOAuthUsage(json) {
  if (!json || typeof json !== 'object') return null;
  const read = x => (x && typeof x.utilization === 'number') ? { pct: x.utilization, resetsAt: toMs(x.resets_at) } : null;
  const fiveHour = read(json.five_hour);
  const weekly = read(json.seven_day);
  if (!fiveHour && !weekly) return null;
  return { fiveHour, weekly };
}

function* walk(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.jsonl')) yield p;
  }
}

const HOUR = 60 * 60 * 1000;

// The 5-hour window opens at the hour of the first message after the previous window closed.
function estimateWindow(timestamps, now) {
  let start = null;
  for (const t of [...timestamps].sort((a, b) => a - b)) {
    if (t > now) break;
    if (start === null || t >= start + H5) start = Math.floor(t / HOUR) * HOUR;
  }
  if (start === null || now >= start + H5) return null;
  return { start, resetsAt: start + H5 };
}

// Next occurrence of a known periodic reset at or after now.
function nextReset(knownMs, now, periodMs) {
  if (!knownMs) return null;
  if (knownMs >= now) return knownMs;
  return knownMs + Math.ceil((now - knownMs) / periodMs) * periodMs;
}

// What each log file held last time, so only files that changed are read again.
const logCache = new Map(); // path -> { mtime, size, entries: [[timestamp, tokens]] }

async function readEntries(file) {
  const entries = [];
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes('"usage"')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const u = o.type === 'assistant' && o.message && o.message.usage;
    if (!u) continue;
    entries.push([Date.parse(o.timestamp), (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)]);
  }
  return entries;
}

async function fromLogs(projectsDir, now) {
  let five = 0, week = 0;
  const recent = [];
  const seen = new Set();
  for (const file of walk(projectsDir)) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    if (now - st.mtimeMs > D7) continue;
    let hit = logCache.get(file);
    if (!hit || hit.mtime !== st.mtimeMs || hit.size !== st.size) {
      try { hit = { mtime: st.mtimeMs, size: st.size, entries: await readEntries(file) }; } catch { continue; }
      logCache.set(file, hit);
    }
    seen.add(file);
    for (const [t, n] of hit.entries) {
      const age = now - t;
      if (!(age >= 0 && age <= D7)) continue;
      week += n;
      if (age <= H5) five += n;
      if (age <= 2 * H5) recent.push(t);
    }
  }
  for (const file of logCache.keys()) if (file.startsWith(projectsDir) && !seen.has(file)) logCache.delete(file);
  const win = estimateWindow(recent, now);
  return { fiveHour: { tokens: five, ...(win || {}) }, weekly: { tokens: week } };
}

module.exports = { fromStatusLine, fromOAuthUsage, fromLogs, estimateWindow, nextReset, H5, D7 };
