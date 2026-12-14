const test = require('node:test');
const assert = require('node:assert');
const { calendarList, merge } = require('../src/calendars');

test('calendarList accepts legacy icsUrl plus calendars array, assigns colours', () => {
  const list = calendarList({ icsUrl: 'https://a/x.ics', calendars: [{ name: 'Personal', url: 'https://b/y.ics' }, { name: 'Bad' }] });
  assert.deepStrictEqual(list, [
    { name: 'Outlook', url: 'https://a/x.ics', color: '#7aa2ff' },
    { name: 'Personal', url: 'https://b/y.ics', color: '#4fd1a5' },
  ]);
});

test('calendarList honours explicit colour and skips duplicate urls', () => {
  const list = calendarList({ icsUrl: 'https://a/x.ics', calendars: [{ name: 'Same', url: 'https://a/x.ics' }, { name: 'G', url: 'https://g', color: '#f00' }] });
  assert.deepStrictEqual(list.map(c => [c.name, c.color]), [['Outlook', '#7aa2ff'], ['G', '#f00']]);
});

test('merge tags events with calendar, sorts, and drops cross-calendar duplicates', () => {
  const d = h => new Date(Date.UTC(2026, 11, 2, h));
  const ev = (title, h) => ({ title, start: d(h), end: d(h + 1), allDay: false, location: '' });
  const out = merge([
    { cal: { name: 'Outlook', color: '#1' }, events: [ev('Standup', 2), ev('Lunch', 4)] },
    { cal: { name: 'Google', color: '#2' }, events: [ev('Gym', 3), ev('Lunch', 4)] },
  ]);
  assert.deepStrictEqual(out.map(e => `${e.title}/${e.calendar}/${e.color}`), ['Standup/Outlook/#1', 'Gym/Google/#2', 'Lunch/Outlook/#1']);
});

test('cachedEvents parses again only when a feed, the day or the settings change', () => {
  const { cachedEvents } = require('../src/calendars');
  const cached = cachedEvents();
  const get = (feeds, now, days) => cached(feeds, now, days, { includeEarlierToday: true }); // as the hub calls it
  const cal = { url: 'u', name: 'Outlook', color: '#1' };
  const ics = title => `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:1\nSUMMARY:${title}\nDTSTART:20261202T080000Z\nDTEND:20261202T090000Z\nEND:VEVENT\nEND:VCALENDAR`;
  const at = (day, h) => new Date(2026, 11, day, h);
  const feed = text => [{ cal, text }];
  const first = get(feed(ics('A')), at(2, 9), 3);
  assert.strictEqual(get(feed(ics('A')), at(2, 17), 3), first); // same feed, same day
  const changed = get(feed(ics('B')), at(2, 17), 3);
  assert.deepStrictEqual(changed.map(e => e.title), ['B']);
  assert.notStrictEqual(get(feed(ics('B')), at(3, 0), 3), changed); // past midnight
  const next = get(feed(ics('B')), at(3, 1), 3);
  assert.notStrictEqual(get(feed(ics('B')), at(3, 1), 5), next); // calendarDays changed
});

test('a colour picked on the hub wins over the calendar\'s own', () => {
  const list = calendarList({ icsUrl: 'https://a/x.ics', calendars: [{ name: 'G', url: 'https://g', color: '#f00' }], calendarColors: { Outlook: '#ff6b6b', G: '#4cc9f0' } });
  assert.deepStrictEqual(list.map(c => c.color), ['#ff6b6b', '#4cc9f0']);
});
