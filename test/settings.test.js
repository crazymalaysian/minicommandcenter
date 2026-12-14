const test = require('node:test');
const assert = require('node:assert');
const { readSettings, validate } = require('../src/settings');

test('readSettings fills in defaults', () => {
  assert.deepStrictEqual(readSettings({}), { theme: 'dark', font: 'Segoe UI', background: 'frosted' });
  assert.deepStrictEqual(readSettings({ theme: 'light', font: 'Georgia', background: 'solid' }), { theme: 'light', font: 'Georgia', background: 'solid' });
  assert.deepStrictEqual(readSettings({ theme: 'pink', font: 'Comic Sans', background: 'glitter' }), { theme: 'dark', font: 'Segoe UI', background: 'frosted' });
});

test('validate accepts known values only', () => {
  assert.deepStrictEqual(validate({ theme: 'light' }), { theme: 'light' });
  assert.deepStrictEqual(validate({ background: 'solid' }), { background: 'solid' });
  assert.strictEqual(validate({ background: 'video' }), null);
  assert.deepStrictEqual(validate({ theme: 'system', font: 'Bahnschrift' }), { theme: 'system', font: 'Bahnschrift' });
  assert.strictEqual(validate({ theme: 'pink' }), null);
  assert.strictEqual(validate({ font: 'Comic Sans' }), null);
  assert.strictEqual(validate({}), null);
  assert.strictEqual(validate(null), null);
});

test('calendar colours must come from the swatches', () => {
  assert.deepStrictEqual(validate({ calendarColors: { Outlook: '#ff6b6b' } }), { calendarColors: { Outlook: '#ff6b6b' } });
  for (const bad of [{ Outlook: 'red' }, { Outlook: '#123456' }, {}, [], 'x', null]) {
    assert.strictEqual(validate({ calendarColors: bad }), null);
  }
});
