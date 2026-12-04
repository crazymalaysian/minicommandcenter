const test = require('node:test');
const assert = require('node:assert');
const { upcoming } = require('../src/calendar');

const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:Microsoft Exchange Server 2010
BEGIN:VTIMEZONE
TZID:Singapore Standard Time
BEGIN:STANDARD
DTSTART:16010101T000000
TZOFFSETFROM:+0800
TZOFFSETTO:+0800
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:one
SUMMARY:Vendor call
LOCATION:Teams
DTSTART;TZID=Singapore Standard Time:20261202T140000
DTEND;TZID=Singapore Standard Time:20261202T150000
END:VEVENT
BEGIN:VEVENT
UID:past
SUMMARY:Already over
DTSTART;TZID=Singapore Standard Time:20261202T080000
DTEND;TZID=Singapore Standard Time:20261202T090000
END:VEVENT
BEGIN:VEVENT
UID:standup
SUMMARY:Standup
RRULE:FREQ=DAILY
EXDATE;TZID=Singapore Standard Time:20261203T093000
DTSTART;TZID=Singapore Standard Time:20261125T093000
DTEND;TZID=Singapore Standard Time:20261125T100000
END:VEVENT
BEGIN:VEVENT
UID:allday
SUMMARY:Public holiday
DTSTART;VALUE=DATE:20261203
DTEND;VALUE=DATE:20261204
END:VEVENT
END:VCALENDAR`;

// 2026-12-02 09:45 Malaysia time = 01:45Z
const now = new Date('2026-12-02T01:45:00Z');

test('expands recurrences, drops ended, honours EXDATE, sorts', () => {
  const ev = upcoming(ics, now, 3);
  const keys = ev.map(e => `${e.title}@${e.start.toISOString()}`);
  assert.deepStrictEqual(keys, [
    'Standup@2026-12-02T01:30:00.000Z', // in progress, kept
    'Vendor call@2026-12-02T06:00:00.000Z',
    'Public holiday@' + ev.find(e => e.allDay).start.toISOString(),
    'Standup@2026-12-04T01:30:00.000Z', // 12-03 excluded
  ]);
});

test('hides declined/canceled Outlook events and duplicates', () => {
  const ev = (uid, title) => `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:${title}\nDTSTART;TZID=Singapore Standard Time:20261202T160000\nDTEND;TZID=Singapore Standard Time:20261202T170000\nEND:VEVENT`;
  const text = ics.replace('END:VCALENDAR', [ev('d1', 'Declined: Vendor sync'), ev('c1', 'Canceled: Roadmap review'), ev('c2', 'Cancelled: Other'), ev('x1', 'Weekly check-in'), ev('x2', 'Weekly check-in')].join('\n') + '\nEND:VCALENDAR');
  const titles = upcoming(text, now, 3).filter(e => e.start.toISOString() === '2026-12-02T08:00:00.000Z').map(e => e.title);
  assert.deepStrictEqual(titles, ['Weekly check-in']);
});

test('carries location and allDay', () => {
  const ev = upcoming(ics, now, 3);
  assert.strictEqual(ev.find(e => e.title === 'Vendor call').location, 'Teams');
  assert.strictEqual(ev.find(e => e.title === 'Public holiday').allDay, true);
  assert.strictEqual(ev.find(e => e.title === 'Vendor call').allDay, false);
});

test('includeEarlierToday keeps today\'s ended events (for the day timeline)', () => {
  const titles = upcoming(ics, now, 3, { includeEarlierToday: true }).map(e => e.title);
  assert.ok(titles.includes('Already over'));
  assert.ok(!upcoming(ics, now, 3).map(e => e.title).includes('Already over'));
});
