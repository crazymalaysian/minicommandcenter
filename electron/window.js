// Keeps the hub window on the mini monitor. The window only exists while the monitor is connected: a hidden
// one would go on running its timers and animations and holding graphics memory for nobody.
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
      win.setBounds(d.bounds);
      if (!win.isVisible()) win.showInactive(); // don't steal focus from the main screen
    },
  };
}

module.exports = { followDisplay };
