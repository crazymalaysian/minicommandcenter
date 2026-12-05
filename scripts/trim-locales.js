// Electron ships UI strings for ~55 languages. The hub only needs English plus this PC's own language
// (dates follow the Windows region), so the rest are deleted after each install.
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'locales');
const own = Intl.DateTimeFormat().resolvedOptions().locale;
const keep = new Set(['en-US', 'en-GB', own, own.split('-')[0]].map(l => `${l}.pak`));

if (fs.existsSync(dir)) {
  // Other languages of the same family (zh-TW for zh-HK) stay too, so Chromium has something to fall back to.
  const family = `${own.split('-')[0]}-`;
  let removed = 0;
  for (const file of fs.readdirSync(dir)) {
    if (keep.has(file) || file.startsWith(family)) continue;
    fs.rmSync(path.join(dir, file), { force: true });
    removed++;
  }
  console.log(`Removed ${removed} unused Electron language files`);
}
