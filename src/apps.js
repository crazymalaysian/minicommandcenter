// Shortcut row on the hub. `aumid` is the app's Start-menu ID (PowerShell: Get-StartApps); the hub launches it
// with explorer.exe shell:AppsFolder\<aumid>, the same as clicking it in Start, and shows its own icon.
const DEFAULT_APPS = [
  { id: 'whatsapp', name: 'WhatsApp', aumid: '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App' },
  { id: 'claude', name: 'Claude', aumid: 'Claude_pzs8sxrjxfjjc!Claude' },
  { id: 'teams', name: 'Teams', aumid: 'MSTeams_8wekyb3d8bbwe!MSTeams' },
  { id: 'spotify', name: 'Spotify', aumid: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify' },
  { id: 'chrome', name: 'Chrome', aumid: 'Chrome' },
  { id: 'explorer', name: 'Files', aumid: 'Microsoft.Windows.Explorer' },
  { id: 'calculator', name: 'Calculator', aumid: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
];

const ID = /^[a-z0-9-]{1,32}$/;
// config "apps" replaces the default list; entries that aren't well-formed are dropped.
function appList(config) {
  const list = Array.isArray(config && config.apps) ? config.apps : DEFAULT_APPS;
  return list.filter(a => a && ID.test(a.id) && typeof a.name === 'string' && typeof a.aumid === 'string' && a.aumid);
}


// Start-menu entries that aren't apps you'd want as a tile (uninstallers, readmes, web links).
const JUNK = /\b(uninstall|readme|read me|help|documentation|release notes|license|website|manual|changelog)\b/i;
function cleanStartApps(list) {
  const seen = new Set();
  return (list || [])
    .filter(a => a && typeof a.Name === 'string' && typeof a.AppID === 'string' && a.Name && a.AppID)
    .filter(a => !JUNK.test(a.Name) && !/^https?:|\.(url|txt|pdf|chm|html?)$/i.test(a.AppID))
    .map(a => ({ name: a.Name, aumid: a.AppID }))
    .filter(a => !seen.has(a.aumid) && seen.add(a.aumid))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const MAX_APPS = 8;
// Turns the picked Start-menu IDs into config "apps". Apps already on the hub keep their id and short name.
function buildApps(aumids, installed, current) {
  if (!Array.isArray(aumids) || aumids.length > MAX_APPS || new Set(aumids).size !== aumids.length) return null;
  const used = new Set();
  const out = [];
  for (const aumid of aumids) {
    const have = current.find(a => a.aumid === aumid);
    const inst = installed.find(a => a.aumid === aumid);
    if (!have && !inst) return null;
    let id = have ? have.id : (inst.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'app');
    for (let n = 2; used.has(id); n++) id = `${id.replace(/-\d+$/, '')}-${n}`;
    used.add(id);
    out.push({ id, name: have ? have.name : inst.name, aumid });
  }
  return out;
}

module.exports = { appList, DEFAULT_APPS, cleanStartApps, buildApps, MAX_APPS };
