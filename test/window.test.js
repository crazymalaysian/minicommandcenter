const test = require('node:test');
const assert = require('node:assert');
const { followDisplay } = require('../electron/window');

// Stands in for an Electron BrowserWindow.
function setup() {
  const made = [];
  const screens = { display: { bounds: { x: 0, y: 0, width: 1920, height: 720 } } };
  const create = () => {
    const w = {
      visible: false, destroyed: false, bounds: null,
      setBounds(b) { this.bounds = b; }, isVisible() { return this.visible; },
      showInactive() { this.visible = true; }, destroy() { this.destroyed = true; },
    };
    made.push(w);
    return w;
  };
  return { made, screens, hub: followDisplay({ display: () => screens.display, create }) };
}

test('opens on the mini monitor, and only once', () => {
  const { made, screens, hub } = setup();
  hub.place();
  hub.place();
  assert.strictEqual(made.length, 1);
  assert.strictEqual(made[0].bounds, screens.display.bounds);
  assert.ok(made[0].visible);
  assert.strictEqual(hub.window(), made[0]);
});

test('closes the window when the monitor goes, and opens a new one when it returns', () => {
  const { made, screens, hub } = setup();
  hub.place();
  const display = screens.display;
  screens.display = null;
  hub.place();
  hub.place();
  assert.ok(made[0].destroyed);
  assert.strictEqual(hub.window(), null);
  screens.display = display;
  hub.place();
  assert.strictEqual(made.length, 2);
  assert.ok(made[1].visible);
});

test('makes no window when started without the monitor', () => {
  const { made, screens, hub } = setup();
  screens.display = null;
  hub.place();
  assert.strictEqual(made.length, 0);
});
