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
