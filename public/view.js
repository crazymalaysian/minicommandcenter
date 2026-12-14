// The layout's decisions, kept apart from the drawing so they can be tested (test/view.test.js).
(out => {
  // Overlapping meetings go side by side in the day ribbon: sets e.lane (up to 3) and returns how many are used.
  out.lanes = events => {
    const ends = [];
    for (const e of events) {
      let i = ends.findIndex(end => end <= e.start);
      if (i < 0) i = ends.length < 3 ? ends.length : ends.indexOf(ends.reduce((a, b) => (b < a ? b : a)));
      ends[i] = e.end;
      e.lane = i;
    }
    return ends.length;
  };

  // The agenda's two columns. Something that started earlier and is still on counts as today.
  out.agendaColumns = (events, now, headline) => {
    const tonight = new Date(now);
    tonight.setHours(24, 0, 0, 0);
    const left = events.filter(e => e !== headline && e.end > now);
    return { today: left.filter(e => e.start < tonight), later: left.filter(e => e.start >= tonight) };
  };

  // Which waiting session takes over the screen. Dismissing hides that wait, not the next one.
  out.waitingToShow = (sessions, dismissed) => {
    const open = sessions.filter(s => s.state === 'waiting' && !dismissed.has(`${s.id}:${s.since}`));
    return open.length ? { session: open[0], others: open.length - 1 } : null;
  };
})(typeof module !== 'undefined' ? module.exports : (window.view = {}));
