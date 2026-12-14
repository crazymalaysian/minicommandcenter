const test = require('node:test');
const assert = require('node:assert');
const { lanes, agendaColumns, waitingToShow } = require('../public/view');

const at = (day, h, m = 0) => new Date(2026, 11, day, h, m);
const ev = (title, day, from, to, extra = {}) => ({ title, start: at(day, from), end: at(day, to), allDay: false, ...extra });

test('overlapping meetings go into separate lanes, at most three', () => {
  const list = [ev('a', 14, 9, 11), ev('b', 14, 10, 11), ev('c', 14, 11, 12)];
  assert.strictEqual(lanes(list), 2);
  assert.deepStrictEqual(list.map(e => e.lane), [0, 1, 0]);
  const busy = [ev('a', 14, 9, 12), ev('b', 14, 9, 11), ev('c', 14, 9, 10), ev('d', 14, 9, 10)];
  assert.strictEqual(lanes(busy), 3);
  assert.strictEqual(busy[3].lane, 2); // shares the lane that frees up first
});

test('the agenda splits into today and later, without finished events or the one in the headline', () => {
  const now = at(14, 14, 35);
  const current = ev('now', 14, 14, 15);
  const list = [
    ev('over', 14, 9, 10), current, ev('sync', 14, 16, 17),
    { title: 'leave since last week', start: at(8, 0), end: at(17, 0), allDay: true },
    ev('dentist', 15, 9, 10),
  ];
  const { today, later } = agendaColumns(list, now, current);
  assert.deepStrictEqual(today.map(e => e.title), ['sync', 'leave since last week']);
  assert.deepStrictEqual(later.map(e => e.title), ['dentist']);
});

test('the alert shows the oldest waiting session that has not been dismissed', () => {
  const s = (id, state, since) => ({ id, state, since });
  const list = [s('a', 'waiting', 1), s('b', 'waiting', 2), s('c', 'working', 3)];
  assert.strictEqual(waitingToShow(list, new Set()).session.id, 'a');
  assert.strictEqual(waitingToShow(list, new Set()).others, 1);
  assert.strictEqual(waitingToShow(list, new Set(['a:1'])).session.id, 'b');
  assert.strictEqual(waitingToShow(list, new Set(['a:1', 'b:2'])), null);
  assert.strictEqual(waitingToShow([s('a', 'waiting', 9)], new Set(['a:1'])).session.id, 'a'); // it asked again
});
