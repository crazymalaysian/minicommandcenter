const ical = require('node-ical');

const DAY = 24 * 60 * 60 * 1000;
// Outlook publishes events you declined or that were canceled with these title prefixes.
const SKIP_PREFIX = /^\s*(Declined|Canceled|Cancelled)\s*:/i;

const text = v => (v && typeof v === 'object' && 'val' in v ? String(v.val) : v ? String(v) : '');
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

// Plain text for the details card: Outlook's Teams join block (it starts with a line of underscores) and
// HTML from Google are removed, and it's capped so one long invite can't bloat the hub's updates.
function cleanDescription(raw) {
  let s = text(raw).replace(/\r\n?/g, '\n');
  const cut = s.search(/^_{10,}\s*$/m);
  if (cut >= 0) s = s.slice(0, cut);
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, k) => ENTITIES[k])
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > 1200 ? s.slice(0, 1200).trimEnd() + '…' : s;
}

// Online meeting link, only from hosts we know (the hub opens it when you tap Join).
const JOIN_HOSTS = /^(teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|([\w-]+\.)?zoom\.us)$/i;
function joinLink(...sources) {
  for (const src of sources) {
    for (const m of text(src).matchAll(/https:\/\/[^\s<>"')\]]+/g)) {
      let u; try { u = new URL(m[0]); } catch { continue; }
      if (!JOIN_HOSTS.test(u.hostname)) continue;
      if (/teams\./i.test(u.hostname) && !/^\/(l\/meetup-join|meet)\//.test(u.pathname)) continue;
      if (/zoom\.us$/i.test(u.hostname) && !/^\/(j|my)\//.test(u.pathname)) continue;
      return m[0];
    }
  }
  return '';
}

function details(src, fallback = {}) {
  const pick = k => src[k] || fallback[k];
  const org = pick('organizer');
  const att = pick('attendee');
  const description = pick('description');
  return {
    description: cleanDescription(description),
    organizer: org ? text((org.params && org.params.CN) || org).replace(/^mailto:/i, '') : '',
    attendees: Array.isArray(att) ? att.length : att ? 1 : 0,
    join: joinLink(description, pick('location'), pick('GOOGLE-CONFERENCE')),
    uid: text(pick('uid')),
  };
}

// Out-of-office and leave are often booked with times ("08:00 to 08:00 next week"). Anything a day or longer is
// shown as all day, so it doesn't fill the timeline or take the "Now" card from a real meeting.
const isAllDay = (dateOnly, start, end) => dateOnly || end - start >= DAY;

// includeEarlierToday keeps today's events that already ended (for the day timeline); the agenda hides them.
function upcoming(icsText, now, days = 3, { includeEarlierToday = false } = {}) {
  const data = ical.sync.parseICS(icsText);
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const from = includeEarlierToday ? startOfToday : new Date(now);
  const to = new Date(startOfToday.getTime() + days * DAY);
  const out = [];

  for (const ev of Object.values(data)) {
    if (!ev || ev.type !== 'VEVENT' || !ev.start) continue;
    if (ev.status === 'CANCELLED') continue;
    const dateOnly = ev.datetype === 'date';
    const dur = (ev.end ? +ev.end : +ev.start + (dateOnly ? DAY : 0)) - +ev.start;
    const push = (start, src) => {
      const end = new Date(+start + dur);
      if (end <= from || start >= to) return;
      out.push({ title: String(src.summary || '(no title)'), start, end, allDay: isAllDay(dateOnly, start, end), location: text(src.location), ...details(src) });
    };

    if (ev.rrule) {
      const excluded = new Set(Object.values(ev.exdate || {}).map(d => +d));
      const overrides = ev.recurrences || {};
      const overriddenStarts = new Set(Object.values(overrides).map(o => +o.recurrenceid || 0));
      for (const occ of ev.rrule.between(new Date(+startOfToday - dur - DAY), to, true)) {
        const start = new Date(occ);
        if (excluded.has(+start) || overriddenStarts.has(+start)) continue;
        push(start, ev);
      }
      for (const o of Object.values(overrides)) {
        if (o.status === 'CANCELLED' || !o.start) continue;
        const odur = (o.end ? +o.end : +o.start) - +o.start;
        const end = new Date(+o.start + odur);
        if (end <= from || o.start >= to) continue;
        out.push({ title: String(o.summary || ev.summary || '(no title)'), start: o.start, end, allDay: isAllDay(dateOnly, o.start, end), location: text(o.location || ev.location), ...details(o, ev) });
      }
    } else {
      push(ev.start, ev);
    }
  }
  const seen = new Set();
  return out
    .filter(e => !SKIP_PREFIX.test(e.title))
    .sort((a, b) => a.start - b.start)
    .filter(e => {
      const k = `${e.title.trim()}|${+e.start}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

module.exports = { upcoming, cleanDescription, joinLink };
