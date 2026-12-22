// Keeps the hub window on the mini monitor. The window only exists while the monitor is connected: a hidden
// one would go on running its timers and animations and holding graphics memory for nobody.
// place() is cheap and safe to call often: it only moves the window when it has drifted (Windows moves windows
// off a monitor that sleeps or reconnects, without any display event).
function followDisplay({ display, create }) {
  let win = null;
  return {
    window: () => win,
    place() {
      const d = display();
      if (!d) {
        if (win) { win.destroy(); win = null; } // destroy() skips the 'close' guard that blocks Alt+F4
        return;
      }
      if (!win) win = create();
      const b = win.getBounds();
      const o = d.bounds;
      if (!b || b.x !== o.x || b.y !== o.y || b.width !== o.width || b.height !== o.height) win.setBounds(o);
      if (!win.isVisible()) win.showInactive(); // don't steal focus from the main screen
    },
  };
}

module.exports = { followDisplay };
