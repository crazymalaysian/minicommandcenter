const fs = require('node:fs');
const path = require('node:path');
const { upcoming } = require('./calendar');

const PALETTE = ['#7aa2ff', '#4fd1a5', '#c792ea', '#ffb547', '#ff8fab'];

// Config supports the original single `icsUrl` (treated as Outlook) plus a `calendars` array.
function calendarList(config) {
  const raw = [];
  if (config.icsUrl) raw.push({ name: 'Outlook', url: config.icsUrl });
  for (const c of config.calendars || []) if (c && c.url) raw.push(c);
  const seen = new Set();
  return raw
    .filter(c => !seen.has(c.url) && seen.add(c.url))
    .map((c, i) => ({ name: c.name || `Calendar ${i + 1}`, url: c.url, color: config.calendarColors?.[c.name || `Calendar ${i + 1}`] || c.color || PALETTE[i % PALETTE.length] }));
}

async function fetchIcs(url, root) {
  if (/^https?:|^webcal:/i.test(url)) {
    const r = await fetch(url.replace(/^webcal:/i, 'https:'), { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  }
  return fs.readFileSync(path.resolve(root, url), 'utf8'); // local .ics file (testing)
}

// results: [{ cal, events }] in calendar order; earlier calendars win duplicates.
function merge(results) {
  const seen = new Set();
  const all = [];
  for (const { cal, events } of results) {
    for (const e of events) {
      const k = `${e.title.trim().toLowerCase()}|${+e.start}`;
      if (seen.has(k)) continue;
      seen.add(k);
      // Stable id so the page can ask for this event's details / join link.
      const id = require('node:crypto').createHash('sha1').update(`${cal.name}|${e.uid || e.title}|${+e.start}`).digest('hex').slice(0, 12);
      const { uid, ...rest } = e;
      all.push({ ...rest, id, calendar: cal.name, color: cal.color });
    }
  }
  return all.sort((a, b) => a.start - b.start);
}

function eventsFor(texts, now, days, opts) {
  return merge(texts.filter(t => t.text).map(t => {
    let events = [];
    try { events = upcoming(t.text, now, days, opts); } catch {}
    return { cal: t.cal, events };
  }));
}

// eventsFor, remembering the last answer: parsing a few MB of ICS takes real time and memory, and the result
// only changes when a feed or the calendar settings change, or the date rolls over.
function cachedEvents() {
  let key = '', texts = [], events = [];
  return (feeds, now, days, opts) => {
    const nextKey = JSON.stringify([new Date(now).toDateString(), days, opts, feeds.map(f => f.cal)]);
    if (nextKey !== key || feeds.length !== texts.length || feeds.some((f, i) => f.text !== texts[i])) {
      events = eventsFor(feeds, now, days, opts);
      key = nextKey;
      texts = feeds.map(f => f.text);
    }
    return events;
  };
}

module.exports = { calendarList, fetchIcs, merge, eventsFor, cachedEvents };
