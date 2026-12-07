// Compiles bridge/media.cs (+ volume.cs) into bridge/media.exe with the C# compiler that ships with Windows,
// so there's no binary in the repo and nothing extra to install. If it can't build, the hub keeps using
// bridge/media.ps1, which does the same job with more memory.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const win = process.env.WINDIR || 'C:\\Windows';
const fw = path.join(win, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const meta = path.join(win, 'System32', 'WinMetadata');
const bridge = path.join(__dirname, '..', 'bridge');
const out = path.join(bridge, 'media.exe');

function build() {
  const csc = path.join(fw, 'csc.exe');
  if (process.platform !== 'win32' || !fs.existsSync(csc)) return 'no C# compiler found';
  const refs = [path.join(fw, 'System.Runtime.dll'),
    path.join(meta, 'Windows.Media.winmd'), path.join(meta, 'Windows.Foundation.winmd'), path.join(meta, 'Windows.Storage.winmd')];
  const missing = refs.find(r => !fs.existsSync(r));
  if (missing) return `missing ${path.basename(missing)}`;
  execFileSync(csc, ['/nologo', '/optimize+', '/target:exe', `/out:${out}`, ...refs.map(r => `/r:${r}`),
    path.join(bridge, 'media.cs'), path.join(bridge, 'volume.cs')], { stdio: 'pipe', windowsHide: true });
  return '';
}

try {
  const why = build();
  console.log(why ? `Media bridge not built (${why}); using the PowerShell version.` : 'Built bridge/media.exe');
} catch (e) {
  console.log('Media bridge not built; using the PowerShell version.');
  console.log(String(e.stdout || e.message).split('\n').slice(0, 8).join('\n'));
}
