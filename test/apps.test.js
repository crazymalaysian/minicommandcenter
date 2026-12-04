const test = require('node:test');
const assert = require('node:assert');
const { appList, DEFAULT_APPS } = require('../src/apps');

test('default shortcuts are WhatsApp, Claude, Teams, Spotify, Chrome, Files, Calculator (no Outlook)', () => {
  assert.deepStrictEqual(appList({}).map(a => a.name), ['WhatsApp', 'Claude', 'Teams', 'Spotify', 'Chrome', 'Files', 'Calculator']);
  assert.deepStrictEqual(appList(null), DEFAULT_APPS);
});

test('config apps replace the defaults and bad entries are dropped', () => {
  const list = appList({ apps: [
    { id: 'notes', name: 'Notes', aumid: 'X!App' },
    { id: '../evil', name: 'Bad', aumid: 'Y' },
    { id: 'noaumid', name: 'No id' },
    null,
  ] });
  assert.deepStrictEqual(list.map(a => a.id), ['notes']);
});

const { cleanStartApps, buildApps } = require('../src/apps');
test('Start-menu list drops uninstallers, links and duplicates, sorted by name', () => {
  const list = cleanStartApps([
    { Name: 'Zoom', AppID: 'zoom.exe' }, { Name: 'Uninstall Zoom', AppID: 'unins.exe' },
    { Name: 'Docs site', AppID: 'https://example.com' }, { Name: 'Notes', AppID: 'notes!App' },
    { Name: 'Notes again', AppID: 'notes!App' }, { Name: 'Readme', AppID: 'C:/tools/readme.txt' },
  ]);
  assert.deepStrictEqual(list, [{ name: 'Notes', aumid: 'notes!App' }, { name: 'Zoom', aumid: 'zoom.exe' }]);
});

test('picked apps keep existing ids/names, new ones get a slug, unknown or too many are refused', () => {
  const installed = [{ name: 'Microsoft Teams', aumid: 'MSTeams!x' }, { name: 'Paint 3D', aumid: 'paint!x' }, { name: 'Paint 3D', aumid: 'paint2!x' }];
  const current = [{ id: 'teams', name: 'Teams', aumid: 'MSTeams!x' }];
  assert.deepStrictEqual(buildApps(['paint!x', 'MSTeams!x', 'paint2!x'], installed, current), [
    { id: 'paint-3d', name: 'Paint 3D', aumid: 'paint!x' },
    { id: 'teams', name: 'Teams', aumid: 'MSTeams!x' },
    { id: 'paint-3d-2', name: 'Paint 3D', aumid: 'paint2!x' },
  ]);
  assert.strictEqual(buildApps(['nope!x'], installed, current), null);
  assert.strictEqual(buildApps(Array(9).fill(0).map((_, i) => 'a' + i), installed, current), null);
  assert.strictEqual(buildApps(['paint!x', 'paint!x'], installed, current), null);
});
