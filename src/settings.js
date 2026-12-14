// Hub appearance settings, stored in config.json and changed from the ⚙ panel on the hub.
const THEMES = ['dark', 'light', 'system'];
const BACKGROUNDS = ['frosted', 'solid']; // frosted: your Windows wallpaper behind glass panels
// Offered as swatches for each calendar.
const CALENDAR_COLORS = ['#7aa2ff', '#4cc9f0', '#4fd1a5', '#a3d65c', '#ffb547', '#ff6b6b', '#ff8fab', '#c792ea'];
// Fonts installed with Windows / Office on this PC (checked with InstalledFontCollection). Sans first, then serif and mono.
const FONTS = [
  'Segoe UI', 'Bahnschrift', 'Calibri', 'Corbel', 'Open Sans',
  'Century Gothic', 'Gill Sans MT', 'Franklin Gothic Medium', 'Tw Cen MT', 'Arial Rounded MT Bold',
  'Candara', 'Trebuchet MS', 'Verdana', 'Leelawadee UI', 'Cascadia Code',
  'Georgia', 'Constantia', 'Rockwell', 'Sitka Display', 'Palatino Linotype',
];

function readSettings(config) {
  const c = config || {};
  return {
    theme: THEMES.includes(c.theme) ? c.theme : 'dark',
    font: FONTS.includes(c.font) ? c.font : 'Segoe UI',
    background: BACKGROUNDS.includes(c.background) ? c.background : 'frosted',
  };
}

// The subset of {theme, font, background, calendarColors} to save, or null if anything is unknown or nothing is given.
function validate(body) {
  if (!body || typeof body !== 'object') return null;
  const out = {};
  if ('theme' in body) { if (!THEMES.includes(body.theme)) return null; out.theme = body.theme; }
  if ('font' in body) { if (!FONTS.includes(body.font)) return null; out.font = body.font; }
  if ('background' in body) { if (!BACKGROUNDS.includes(body.background)) return null; out.background = body.background; }
  if ('calendarColors' in body) {
    const map = body.calendarColors;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
    const picked = Object.entries(map);
    if (!picked.length || !picked.every(([, colour]) => CALENDAR_COLORS.includes(colour))) return null;
    out.calendarColors = Object.fromEntries(picked);
  }
  return Object.keys(out).length ? out : null;
}

module.exports = { THEMES, FONTS, BACKGROUNDS, CALENDAR_COLORS, readSettings, validate };
