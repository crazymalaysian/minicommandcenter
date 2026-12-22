(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let S = null;          // last state from the hub
  let skew = 0;          // server clock - local clock
  let lastWaiting = 0;
  let version = null;

  // ---- stray-touch guards ----
  ['contextmenu', 'gesturestart', 'dragstart', 'selectstart'].forEach(e => document.addEventListener(e, ev => ev.preventDefault()));
  // A finger drag does nothing, except on the lists that scroll.
  document.addEventListener('touchmove', e => { if (!e.target.closest('.daytl, .agenda, .desc, .applist, #pane-calendars')) e.preventDefault(); }, { passive: false });
  document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });

  // ---- formatting ----
  const two = n => String(n).padStart(2, '0');
  const mmss = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${two(s % 60)}`; };
  const hhmm = d => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const dur = ms => {
    const m = Math.max(0, Math.round(ms / 60000));
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ${two(m % 60)}m`;
    return `${Math.floor(h / 24)}d ${h % 24}h`;
  };
  const tokens = n => n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n);
  const now = () => Date.now() + skew;
  const dayKey = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  // ---- marquee: text marked .mq that doesn't fit scrolls slowly in a loop (pausing at the start) ----
  function marquee(el) {
    const html = el.dataset.mq ?? el.innerHTML;
    el.dataset.mq = html;
    el.classList.remove('mq-on');
    el.innerHTML = html;
    const w = el.scrollWidth;
    if (w <= el.clientWidth + 1) return;
    const gap = 64;
    el.innerHTML = `<span class="mq-in"><span>${html}</span><span aria-hidden="true">${html}</span></span>`;
    el.style.setProperty('--mq-shift', `${-(w + gap)}px`);
    el.style.setProperty('--mq-dur', `${((w + gap) / 40 / 0.8).toFixed(1)}s`); // ~40px/s while moving; 20% of the loop is the pause
    el.classList.add('mq-on');
  }
  const marquees = root => root.querySelectorAll('.mq').forEach(marquee);
  // Set text/HTML only when it changed, so running marquees aren't restarted by the 1-second redraws.
  function setText(el, text) {
    if (el._text === text) return;
    el._text = text; delete el.dataset.mq; el.textContent = text;
    if (el.classList.contains('mq')) marquee(el);
  }
  function setHTML(el, html) {
    if (el._html === html) return;
    el._html = html; el.innerHTML = html; marquees(el);
  }
  // Fonts and sizes change widths: re-measure everything.
  let mqTimer = null;
  const remeasure = () => { clearTimeout(mqTimer); mqTimer = setTimeout(() => marquees(document), 300); };
  window.addEventListener('resize', remeasure);
  if (document.fonts) document.fonts.addEventListener('loadingdone', remeasure);
  const appName = id => {
    if (!id) return 'Music';
    const s = id.toLowerCase();
    if (s.includes('spotify')) return 'Spotify';
    if (s.includes('chrome')) return 'Chrome';
    if (s.includes('msedge')) return 'Edge';
    if (s.includes('firefox')) return 'Firefox';
    if (s.includes('zune') || s.includes('media')) return 'Media Player';
    return id.split(/[!\\.]/).filter(Boolean).pop().replace(/\.exe$/i, '');
  };

  // ---- music ----
  document.querySelectorAll('[data-cmd]').forEach(b => {
    b.addEventListener('pointerdown', () => b.classList.add('pressed'));
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(e => b.addEventListener(e, () => b.classList.remove('pressed')));
    b.addEventListener('click', () => {
      fetch('/media/' + b.dataset.cmd, { method: 'POST' }).catch(() => {});
      if (b.dataset.cmd === 'toggle' && S) { // optimistic flip
        S.media.status = S.media.status === 'Playing' ? 'Paused' : 'Playing';
        renderMusic();
      }
      if (b.dataset.cmd === 'shuffle' && S) { S.media.shuffle = !S.media.shuffle; renderMusic(); }
      if (b.dataset.cmd === 'repeat' && S) { S.media.repeat = { List: 'Track', Track: 'None' }[S.media.repeat] || 'List'; renderMusic(); }
    });
  });
  let lastArt = null;
  function renderMusic() {
    const m = S.media || {};
    const idle = !m.title && m.status === 'None';
    const col = $('music');
    col.classList.toggle('idle', idle);
    col.classList.toggle('playing', m.status === 'Playing');
    setText($('title'), idle ? 'Nothing playing' : (m.title || 'Unknown'));
    setText($('artist'), idle ? '' : (m.artist || ''));
    $('app').textContent = idle ? 'Music' : appName(m.app);
    if (m.art !== lastArt) {
      lastArt = m.art;
      $('art').style.backgroundImage = m.art ? `url("${m.art}")` : '';
      $('art').classList.toggle('has-img', !!m.art);
    }
    // Shuffle / repeat only show when the player supports them (null otherwise).
    $('shuffle').hidden = m.shuffle == null;
    $('shuffle').classList.toggle('on', !!m.shuffle);
    $('repeat').hidden = m.repeat == null;
    $('repeat').classList.toggle('on', m.repeat === 'List' || m.repeat === 'Track');
    $('repeat').classList.toggle('one', m.repeat === 'Track');
    $('repeat').setAttribute('aria-label', { List: 'Repeat all', Track: 'Repeat one' }[m.repeat] || 'Repeat off');
    renderProgress();
  }

  // ---- volume ----
  let volDrag = null;        // level while your finger is on the slider
  let volHoldUntil = 0;      // ignore the bridge's (older) level for a moment after you let go
  let volSent = 0, volTimer = null;
  function drawVolume(level, muted) {
    $('vfill').style.width = `${level}%`;
    $('vthumb').style.left = `${level}%`;
    $('vpct').textContent = `${level}`;
    $('vol').classList.toggle('muted', !!muted);
    $('vtrack').setAttribute('aria-valuenow', level);
  }
  function renderVolume() {
    const m = S.media || {};
    $('vol').hidden = m.volume == null;
    if (volDrag != null || now() < volHoldUntil) return;
    if (m.volume != null) drawVolume(m.volume, m.muted);
  }
  function sendVolume(level, final) {
    const go = () => { volSent = Date.now(); volTimer = null; fetch('/volume?level=' + level, { method: 'POST' }).catch(() => {}); };
    clearTimeout(volTimer);
    if (final || Date.now() - volSent > 80) go(); else volTimer = setTimeout(go, 80); // at most ~12 updates a second
  }
  function levelAt(ev) {
    const r = $('vtrack').getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * 100);
  }
  $('vtrack').addEventListener('pointerdown', ev => {
    $('vtrack').setPointerCapture(ev.pointerId);
    volDrag = levelAt(ev); drawVolume(volDrag, false); sendVolume(volDrag);
  });
  $('vtrack').addEventListener('pointermove', ev => {
    if (volDrag == null) return;
    volDrag = levelAt(ev); drawVolume(volDrag, false); sendVolume(volDrag);
  });
  ['pointerup', 'pointercancel'].forEach(t => $('vtrack').addEventListener(t, () => {
    if (volDrag == null) return;
    sendVolume(volDrag, true);
    volDrag = null; volHoldUntil = now() + 1500;
  }));

  // ---- app shortcuts ----
  let lastApps = '';
  function renderApps() {
    const key = JSON.stringify(S.apps || []);
    if (key === lastApps) return;
    lastApps = key;
    const nav = $('apps');
    nav.replaceChildren(...(S.apps || []).map(a => {
      const b = document.createElement('button');
      b.className = 'tile';
      const ph = document.createElement('div'); ph.className = 'ph'; ph.textContent = a.name[0]; // until the icon exists
      let pic = ph;
      if (a.icon) {
        pic = document.createElement('img'); pic.alt = ''; pic.src = `/icons/${a.id}.png`;
        pic.onerror = () => pic.replaceWith(ph);
      }
      b.setAttribute('aria-label', a.name);
      b.append(pic);
      b.addEventListener('pointerdown', () => b.classList.add('pressed'));
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(e => b.addEventListener(e, () => b.classList.remove('pressed')));
      b.addEventListener('click', () => fetch('/open/' + a.id, { method: 'POST' }).catch(() => {}));
      return b;
    }));
  }
  function renderProgress() {
    const m = (S && S.media) || {};
    let pos = m.pos || 0;
    if (m.status === 'Playing' && m.updated) pos += (now() - m.updated) / 1000;
    if (m.end) pos = Math.min(pos, m.end);
    $('fill').style.width = m.end ? `${(pos / m.end) * 100}%` : '0';
    $('pos').textContent = mmss(pos);
    $('end').textContent = mmss(m.end);
  }

  // ---- claude ----
  const STATE_LABEL = { waiting: 'Needs you', working: 'Working', done: 'Your turn' };
  function renderClaude() {
    const list = S.sessions || [];
    const waiting = list.filter(s => s.state === 'waiting').length;
    $('claude').classList.toggle('alert', waiting > 0);
    if (S.chime && waiting > lastWaiting) chime();
    lastWaiting = waiting;

    const MAX = 3; // what fits in the shorter panel; the rest show as "+N more"
    const sub = s => s.state === 'waiting' ? s.message
      : s.state === 'working' && s.activity ? `${s.activity}${s.activityAt ? ` · ${now() - s.activityAt < 60000 ? 'just now' : dur(now() - s.activityAt) + ' ago'}` : ''}` : '';
    const rows = list.slice(0, MAX).map(s => `
      <li class="s ${s.state}">
        <span class="dot"></span>
        <div style="min-width:0"><div class="name mq">${esc(s.project)}</div>${sub(s) ? `<div class="msg mq">${esc(sub(s))}</div>` : ''}</div>
        <span class="st">${STATE_LABEL[s.state]}${s.state !== 'working' ? `<br>${dur(now() - s.since)}` : ''}</span>
      </li>`).join('');
    setHTML($('sessions'), list.length
      ? rows + (list.length > MAX ? `<li class="more">+${list.length - MAX} more</li>` : '')
      : '<li class="empty">No active Claude sessions</li>');

    $('usage').innerHTML = renderUsage(S.usage || {});
    renderNeeds();
  }

  // ---- a waiting session takes over ----
  const dismissed = new Set();
  let shownWait = '';
  function renderNeeds() {
    const w = view.waitingToShow(S.sessions || [], dismissed);
    $('needs').hidden = !w;
    $('claude').style.visibility = $('cal').style.visibility = w ? 'hidden' : '';
    if (!w) return;
    const s = w.session, waited = now() - s.since;
    shownWait = `${s.id}:${s.since}`;
    $('needsWhat').textContent = `${s.project}: ${s.message || 'waiting for you'}`;
    $('needsSince').textContent = `${waited < 60000 ? 'Just now' : `Waiting ${dur(waited)}`}. Answer it on your computer.` +
      (w.others ? ` ${w.others} more waiting.` : '');
  }
  $('needsDismiss').addEventListener('click', () => { dismissed.add(shownWait); renderNeeds(); });

  // One row per limit: usage (% when live, tokens otherwise) and where we are in the window until it resets.
  const WINDOW = { fiveHour: 5 * 3600000, weekly: 7 * 86400000 };
  const TAG = { live: '', remembered: 'last seen' };
  function resetText(r) {
    const left = r.at - now();
    const when = left < 86400000 ? hhmm(new Date(r.at)) : new Date(r.at).toLocaleDateString([], { weekday: 'short' }) + ' ' + hhmm(new Date(r.at));
    return `Resets <b>${when}</b><br>in ${dur(left)}${TAG[r.source] ? ` <i>${TAG[r.source]}</i>` : ''}`;
  }
  // The big number is the share used when live, or the tokens counted otherwise.
  function usageRow(label, key, u) {
    const lim = u.limits && u.limits[key];
    const r = u.resets && u.resets[key];
    const pct = lim ? Math.max(0, Math.min(100, lim.pct)) : 0;
    const cls = pct >= 85 ? 'high' : pct >= 60 ? 'mid' : '';
    const num = lim ? `${Math.round(pct)}%` : u.logs ? tokens(u.logs[key].tokens) : '—';
    let elapsed = '';
    if (r) {
      const start = r.start || r.at - WINDOW[key];
      const frac = Math.max(0, Math.min(1, (now() - start) / (r.at - start)));
      elapsed = `<span class="elapsed" style="left:${frac * 100}%"></span>`;
    }
    const when = r ? resetText(r)
      : lim ? 'Starts with your next message'
      : u.liveError ? `Live usage paused: ${esc(u.liveError)}`
      : 'Waiting for Anthropic…';
    return `<div class="u"><div class="u-head${lim ? '' : ' tok'}"><span class="num ${cls}">${num}</span><span class="k">${label}${lim ? '' : ' tokens'}</span></div>
      <div class="track ${cls}"><div class="val" style="width:${pct}%"></div>${elapsed}</div><div class="when">${when}</div></div>`;
  }
  function renderUsage(u) {
    return usageRow('5 hr', 'fiveHour', u) + usageRow('week', 'weekly', u);
  }

  // ---- calendar ----
  const longDay = d => d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
  function renderCalendar() {
    const d = new Date(now());
    $('clock').textContent = hhmm(d);
    $('date').textContent = longDay(d);
    const cal = S.calendar || {};
    const evs = (cal.events || []).map(e => ({ ...e, start: new Date(e.start), end: new Date(e.end) }))
      .filter(e => e.end > d);
    const timed = evs.filter(e => !e.allDay);
    const current = timed.find(e => e.start <= d);
    const next = timed.find(e => e.start > d);

    // Headline: the meeting you're in, or the next one.
    const hero = $('hero');
    hero.dataset.id = (current || next || {}).id || '';
    if (current) {
      hero.className = 'status now';
      setHTML(hero, `<b>${dur(current.end - d)} left</b> · ${esc(current.title)}` +
        (next ? `<span>then ${esc(next.title)} at ${hhmm(next.start)}</span>` : ''));
    } else if (next) {
      const soon = next.start - d < 86400000;
      hero.className = 'status';
      setHTML(hero, `<b>${soon ? `In ${dur(next.start - d)}` : longDay(next.start)}</b> · ${esc(next.title)}` +
        `<span>${hhmm(next.start)}–${hhmm(next.end)}${next.location ? ', ' + esc(next.location) : ''}</span>`);
    } else {
      hero.className = 'status none';
      setHTML(hero, cal.fetchedAt ? 'Nothing else coming up' : 'Calendar not loaded yet');
    }

    // "then …" is shown only when it fits whole; the agenda lists it anyway.
    hero.classList.remove('tight');
    if (hero.scrollWidth > hero.clientWidth) hero.classList.add('tight');

    const multi = (cal.calendars || []).length > 1;
    const row = e => {
      const dot = multi ? `<i class="cdot" style="background:${esc(e.color)}"></i>` : '';
      return `<div class="ev" data-id="${esc(e.id)}"><span class="t">${hhmm(e.start)}</span><span class="n">${dot}${esc(e.title)}</span></div>`;
    };
    // All-day events (leave, holidays) sit together as tags, so several share a line and all stay readable.
    const dayRows = list => {
      const tags = list.filter(e => e.allDay).map(e => `<span class="tag" data-id="${esc(e.id)}"${e.color ? ` style="--c:${esc(e.color)}"` : ''}>${esc(e.title)}</span>`).join('');
      return (tags ? `<div class="alldays"><b>All day</b>${tags}</div>` : '') + list.filter(e => !e.allDay).map(row).join('');
    };
    const { today, later } = view.agendaColumns(evs, d, current);
    setHTML($('agToday'), '<div class="day-name">Today</div>' + (dayRows(today) || '<div class="nothing">Nothing more today</div>'));
    const tomorrow = dayKey(new Date(d.getTime() + 86400000));
    const days = new Map();
    for (const e of later) days.set(dayKey(e.start), [...(days.get(dayKey(e.start)) || []), e]);
    const html = [...days].map(([k, list]) => `<div class="day-name">${k === tomorrow ? 'Tomorrow' : longDay(list[0].start)}</div>${dayRows(list)}`).join('');
    setHTML($('agLater'), html || '<div class="day-name">Later</div><div class="nothing">Nothing yet</div>');
    renderTimeline(cal, d);
    $('calErr').textContent = cal.error || '';
  }

  // A swiped list goes back to what's next after a minute, so the dashboard doesn't stay scrolled away.
  document.querySelectorAll('.agcol').forEach(col => {
    let home;
    col.addEventListener('scroll', () => {
      clearTimeout(home);
      home = setTimeout(() => col.scrollTo({ top: 0, behavior: 'smooth' }), 60000);
    }, { passive: true });
  });

  // ---- chime ----
  let actx;
  function chime() {
    try {
      actx = actx || new AudioContext();
      [660, 880].forEach((f, i) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.frequency.value = f; o.type = 'sine';
        const t = actx.currentTime + i * 0.18;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.4);
      });
    } catch {}
  }

  // ---- settings (theme, font) ----
  const FONT_STACK = { 'Segoe UI': '"Segoe UI Variable Display", "Segoe UI"' };
  let pending = null; // choice tapped but not yet echoed back by the server
  let lastWall = 0, lastFont = '';
  // The wallpaper is only ever seen blurred, so draw a small copy: a 4K one costs about 33 MB of graphics memory.
  let wallUrl = '';
  async function showWallpaper(version) {
    const full = `/wallpaper?v=${version}`;
    let url = full;
    try {
      const blob = await (await fetch(full)).blob();
      const small = await createImageBitmap(blob, { resizeWidth: 640, resizeQuality: 'high' });
      const canvas = Object.assign(document.createElement('canvas'), { width: small.width, height: small.height });
      canvas.getContext('2d').drawImage(small, 0, 0);
      small.close();
      url = URL.createObjectURL(await new Promise((ok, fail) => canvas.toBlob(b => (b ? ok(b) : fail()), 'image/jpeg', 0.85)));
    } catch {} // fall back to the original picture
    if (version !== lastWall) return; // changed again while we were working
    $('wall').style.backgroundImage = `url("${url}")`;
    if (wallUrl) URL.revokeObjectURL(wallUrl);
    wallUrl = url === full ? '' : url;
  }
  function applySettings(s) {
    const cur = { ...(s || {}), ...(pending || {}) };
    if (pending && s && Object.keys(pending).every(k => s[k] === pending[k])) pending = null;
    const theme = cur.theme || 'dark', font = cur.font || 'Segoe UI', bg = cur.background || 'frosted';
    document.documentElement.dataset.theme = theme;
    // Frosted needs the wallpaper; without one (not found) the hub stays solid.
    const wall = S && S.wallpaper;
    document.documentElement.dataset.bg = bg === 'frosted' && wall ? 'frosted' : 'solid';
    if (wall && wall !== lastWall) { lastWall = wall; showWallpaper(wall); }
    document.querySelectorAll('#bgOpts .opt').forEach(b => b.classList.toggle('on', b.dataset.bg === bg));
    document.documentElement.style.setProperty('--font', FONT_STACK[font] || `"${font}"`);
    if (font !== lastFont) { if (lastFont) remeasure(); lastFont = font; } // new font, new text widths
    document.querySelectorAll('#themeOpts .opt').forEach(b => b.classList.toggle('on', b.dataset.theme === theme));
    document.querySelectorAll('#fontOpts .opt').forEach(b => b.classList.toggle('on', b.dataset.font === font));
  }
  function choose(change) {
    pending = { ...(pending || {}), ...change };
    applySettings(S && S.settings);
    fetch('/settings', { method: 'POST', body: JSON.stringify(change) }).catch(() => {});
  }
  document.querySelectorAll('#themeOpts .opt').forEach(b => b.addEventListener('click', () => choose({ theme: b.dataset.theme })));
  document.querySelectorAll('#bgOpts .opt').forEach(b => b.addEventListener('click', () => choose({ background: b.dataset.bg })));
  let lastFonts = '';
  function renderFonts() {
    const key = JSON.stringify(S.fonts || []);
    if (key === lastFonts) return;
    lastFonts = key;
    $('fontOpts').replaceChildren(...(S.fonts || []).map(f => {
      const b = document.createElement('button');
      b.className = 'opt'; b.dataset.font = f; b.textContent = f;
      b.style.fontFamily = FONT_STACK[f] || `"${f}"`; // each option shown in its own font
      b.addEventListener('click', () => choose({ font: f }));
      return b;
    }));
    applySettings(S.settings);
  }

  // One row of colour swatches per calendar. The tapped one is marked at once; the hub's next update confirms it.
  let lastCals = '';
  function renderCalendarColors() {
    const cals = (S.calendar && S.calendar.calendars) || [];
    const swatches = S.calendarSwatches || [];
    const key = JSON.stringify([cals, swatches]);
    if (key === lastCals) return;
    lastCals = key;
    const el = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text || '' });
    $('pane-calendars').replaceChildren(...cals.map(cal => {
      const row = el('div', 'calrow'), picks = el('div', 'swatches');
      picks.append(...swatches.map((colour, i) => {
        const b = el('button', colour === cal.color ? 'swatch on' : 'swatch');
        b.style.background = colour;
        b.setAttribute('aria-label', `${cal.name} colour ${i + 1}`);
        b.addEventListener('click', () => {
          picks.querySelectorAll('.swatch').forEach(x => x.classList.toggle('on', x === b));
          fetch('/settings', { method: 'POST', body: JSON.stringify({ calendarColors: { [cal.name]: colour } }) }).catch(() => {});
        });
        return b;
      }));
      row.append(el('span', 'calname', cal.name), picks);
      return row;
    }));
    if (!cals.length) $('pane-calendars').append(el('p', 'calnone', 'Add a calendar to config.json, then pick its colour here.'));
  }

  // Tabs: Look / Shortcuts / Calendars
  document.querySelectorAll('#tabs .tab').forEach(t => t.addEventListener('click', () => {
    document.querySelectorAll('#tabs .tab').forEach(x => x.classList.toggle('on', x === t));
    $('pane-look').hidden = t.dataset.tab !== 'look';
    $('pane-shortcuts').hidden = t.dataset.tab !== 'shortcuts';
    $('pane-calendars').hidden = t.dataset.tab !== 'calendars';
    if (t.dataset.tab === 'shortcuts') loadInstalled();
  }));

  // ---- shortcut picker ----
  let installed = null;      // every app in the Start menu, loaded when the Shortcuts tab opens
  let pendingApps = null;    // tapped but not yet echoed back by the server
  function currentApps() { return pendingApps || (S.apps || []); }
  function loadInstalled() {
    if (installed) return renderPicker();
    $('appsAll').innerHTML = '<div class="note">Loading your apps…</div>';
    fetch('/installed-apps').then(r => r.json()).then(list => { installed = list; renderPicker(); })
      .catch(() => { $('appsAll').innerHTML = '<div class="note">Couldn\'t load the app list.</div>'; });
  }
  function saveApps(list) {
    pendingApps = list;
    renderPicker();
    fetch('/apps', { method: 'POST', body: JSON.stringify({ aumids: list.map(a => a.aumid) }) })
      .then(r => { if (!r.ok) throw new Error(); })
      .catch(() => { pendingApps = null; renderPicker(); });
  }
  let lastPicker = '';
  function renderPicker() {
    if (pendingApps && S.apps && JSON.stringify(S.apps.map(a => a.aumid)) === JSON.stringify(pendingApps.map(a => a.aumid))) pendingApps = null;
    const on = currentApps(), max = S.maxApps || 8;
    // Redraw only when something changed, so the app list keeps its scroll position.
    const key = JSON.stringify([on.map(a => [a.aumid, a.icon]), installed ? installed.length : 0]);
    if (key === lastPicker) return;
    lastPicker = key;
    $('appCount').textContent = `(${on.length} of ${max})`;
    $('appsOn').replaceChildren(...on.map(a => {
      const b = document.createElement('button');
      b.className = 'chip';
      const pic = a.icon ? Object.assign(document.createElement('img'), { src: `/icons/${a.id}.png`, alt: '' })
        : Object.assign(document.createElement('div'), { className: 'ph', textContent: a.name[0] });
      b.append(pic, Object.assign(document.createElement('span'), { textContent: a.name }), Object.assign(document.createElement('b'), { textContent: '×' }));
      b.addEventListener('click', () => saveApps(currentApps().filter(x => x.aumid !== a.aumid)));
      return b;
    }));
    if (!installed) return;
    const onIds = new Set(on.map(a => a.aumid));
    $('appsAll').replaceChildren(...installed.map(a => {
      const b = document.createElement('button');
      b.className = 'opt'; b.textContent = a.name;
      b.classList.toggle('on', onIds.has(a.aumid));
      b.disabled = !onIds.has(a.aumid) && on.length >= max;
      b.addEventListener('click', () => {
        const cur = currentApps();
        saveApps(cur.some(x => x.aumid === a.aumid) ? cur.filter(x => x.aumid !== a.aumid) : [...cur, { ...a, id: '', icon: false }]);
      });
      return b;
    }));
  }

  $('gear').addEventListener('click', () => $('settings').classList.add('show'));
  $('settingsDone').addEventListener('click', () => $('settings').classList.remove('show'));
  $('settings').addEventListener('click', e => { if (e.target === $('settings')) $('settings').classList.remove('show'); });

  // ---- pixel shift (burn-in protection): the layout drifts a few px around a ring every 3 minutes ----
  const RING = Array.from({ length: 8 }, (_, i) => [Math.round(6 * Math.cos(i * Math.PI / 4)), Math.round(6 * Math.sin(i * Math.PI / 4))]);
  let shiftStep = 0;
  setInterval(() => {
    shiftStep = (shiftStep + 1) % RING.length;
    const [x, y] = RING[shiftStep];
    document.querySelector('.hub').style.transform = `translate(${x}px, ${y}px)`;
  }, 3 * 60 * 1000);

  // ---- wiring ----
  // ---- day timeline: today's meetings as blocks on an hour scale, with a "now" line ----
  // The whole day is one strip, swiped sideways. It keeps "now" near the left edge; after you move it, it returns in a minute.
  const HOUR_PX = 220;
  const timeline = $('timeline');
  const nowLeft = () => { const d = new Date(now()); return (d.getHours() + d.getMinutes() / 60) * HOUR_PX - timeline.clientWidth / 4; };
  let browsing = null;
  const holdTimeline = () => {
    clearTimeout(browsing);
    browsing = setTimeout(() => { browsing = null; timeline.scrollTo({ left: nowLeft(), behavior: 'smooth' }); }, 60000);
  };
  ['pointerdown', 'touchstart'].forEach(e => timeline.addEventListener(e, holdTimeline, { passive: true }));
  timeline.addEventListener('scroll', () => { if (browsing) holdTimeline(); }, { passive: true });
  timeline.addEventListener('wheel', e => { // a mouse wheel moves it sideways too
    if (e.ctrlKey) return;
    e.preventDefault();
    holdTimeline();
    timeline.scrollLeft += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  }, { passive: false });

  let lastTimeline = '';
  function renderTimeline(cal, d) {
    const today = dayKey(d);
    const evs = (cal.events || []).filter(e => !e.allDay).map(e => ({ ...e, start: new Date(e.start), end: new Date(e.end) }))
      .filter(e => dayKey(e.start) === today || (e.start < d && e.end > d));
    const day0 = new Date(d); day0.setHours(0, 0, 0, 0);
    const hourOf = t => (t - day0) / 3600000;
    const nowH = hourOf(d);
    const pct = h => `${(Math.max(0, Math.min(24, h)) / 24) * 100}%`;
    const n = Math.max(2, view.lanes(evs)); // two rows even on a quiet day, so blocks keep one size
    const hours = Array.from({ length: 25 }, (_, h) => h);
    const key = JSON.stringify([today, Math.floor(nowH * 60), evs.map(e => [e.id, +e.start, +e.end, e.color, e.title])]);
    if (key === lastTimeline) return;
    lastTimeline = key;
    const blocks = evs.map(e => {
      const state = e.end <= d ? 'done' : e.start <= d ? 'cur' : '';
      const left = pct(hourOf(e.start)), width = `calc(${pct(hourOf(e.end))} - ${left} - 3px)`;
      const colour = e.color && state !== 'cur' ? `--c:${esc(e.color)};` : '';
      return `<div class="blk ${state}" data-id="${esc(e.id)}" style="${colour}left:${left};width:${width};top:${(e.lane / n) * 100}%;height:calc(${100 / n}% - 3px)"><b>${esc(e.title)}</b><small>${hhmm(e.start)}–${hhmm(e.end)}</small></div>`;
    }).join('');
    const strip = timeline.firstElementChild;
    strip.style.width = `${24 * HOUR_PX}px`;
    strip.innerHTML = hours.map((h, i) => `<div class="grid" style="left:${pct(h)}"></div><span class="hour${i === 0 ? ' first' : i === hours.length - 1 ? ' last' : ''}" style="left:${pct(h)}">${h}</span>`).join('') +
      `<div class="lanes${n > 2 ? ' three' : ''}">${blocks}</div>` +
      `<div class="now" style="left:${pct(nowH)}"></div>`;
    if (!browsing) timeline.scrollLeft = nowLeft();
  }

  // ---- event details ----
  document.querySelector('.hub').addEventListener('click', e => {
    const el = e.target.closest('[data-id]');
    if (el && el.dataset.id) showEvent(el.dataset.id);
  });
  function showEvent(id) {
    const e = ((S.calendar || {}).events || []).find(x => x.id === id);
    if (!e) return;
    const start = new Date(e.start), end = new Date(e.end);
    const day = dt => dt.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
    let when;
    if (e.allDay) {
      const last = new Date(end.getTime() - 1);
      when = dayKey(start) === dayKey(last) ? `${day(start)} · All day` : `${day(start)} – ${day(last)} · All day`;
    } else {
      when = `${day(start)} · ${hhmm(start)}–${hhmm(end)} · ${dur(end - start)}`;
    }
    const facts = [];
    if (e.location) facts.push(`📍 ${esc(e.location)}`);
    if (e.organizer) facts.push(`Organiser: ${esc(e.organizer)}${e.attendees ? ` · ${e.attendees} invited` : ''}`);
    else if (e.attendees) facts.push(`${e.attendees} invited`);
    $('evCard').innerHTML = `
      <div class="top"><span class="label evcal"><i style="background:${esc(e.color || '')}"></i>${esc(e.calendar || 'Calendar')}</span></div>
      <h2>${esc(e.title)}</h2>
      <div class="when">${esc(when)}</div>
      ${facts.length ? `<div class="facts">${facts.map(f => `<div>${f}</div>`).join('')}</div>` : ''}
      ${e.description ? `<div class="desc">${esc(e.description)}</div>` : ''}
      <div class="actions">
        ${e.join ? '<button class="join" id="evJoin">Join meeting</button>' : ''}
        <button class="done" id="evClose">Close</button>
      </div>`;
    $('evClose').addEventListener('click', closeEvent);
    if (e.join) $('evJoin').addEventListener('click', () => { fetch('/join?id=' + encodeURIComponent(e.id), { method: 'POST' }).catch(() => {}); closeEvent(); });
    $('evSheet').classList.add('show');
  }
  function closeEvent() { $('evSheet').classList.remove('show'); }
  $('evSheet').addEventListener('click', e => { if (e.target === $('evSheet')) closeEvent(); });

  function render() { if (!S) return; applySettings(S.settings); renderFonts(); renderCalendarColors(); renderMusic(); renderVolume(); renderApps(); renderClaude(); renderCalendar(); if (!$('pane-shortcuts').hidden) renderPicker(); }
  function connect() {
    const es = new EventSource('/events');
    es.onmessage = e => {
      S = JSON.parse(e.data);
      if (S.version) {
        if (version && S.version !== version) return location.reload(); // server restarted: pick up new code
        version = S.version;
      }
      if (S.now) skew = S.now - Date.now();
      $('offline').classList.remove('show');
      render();
    };
    es.onerror = () => $('offline').classList.add('show'); // EventSource retries itself
  }
  // The hub only sends when something changes, so the "2m ago" and reset countdowns are redrawn from here.
  let ticks = 0;
  setInterval(() => { if (S) { renderProgress(); renderCalendar(); if (++ticks % 10 === 0) renderClaude(); } }, 1000);
  connect();
})();
