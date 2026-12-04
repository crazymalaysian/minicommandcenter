# Saves each app's own Start-menu icon as a PNG, via the shell's image factory (the same icons Windows shows).
# Usage: app-icons.ps1 <outDir> <id>=<AppUserModelID> [...]
param([string]$OutDir, [Parameter(ValueFromRemainingArguments)][string[]]$Apps)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public static class ShellIcon {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { void GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; public SIZE(int x, int y) { cx = x; cy = y; } }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItemImageFactory item);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int size, ref BITMAP bm);
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int type, width, height, widthBytes; public short planes, bitsPixel; public IntPtr bits; }

  // Copies the 32-bit DIB by hand: Image.FromHbitmap drops the alpha channel.
  public static void Save(string parsingName, int px, string file) {
    IShellItemImageFactory f;
    SHCreateItemFromParsingName(parsingName, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
    IntPtr hbm; f.GetImage(new SIZE(px, px), 0x1 /* SIIGBF_BIGGERSIZEOK */, out hbm);
    try {
      var bm = new BITMAP(); GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), ref bm);
      using (var img = new Bitmap(bm.width, bm.height, System.Drawing.Imaging.PixelFormat.Format32bppArgb)) {
        var data = img.LockBits(new Rectangle(0, 0, bm.width, bm.height), System.Drawing.Imaging.ImageLockMode.WriteOnly, img.PixelFormat);
        var row = new byte[bm.widthBytes];
        for (int y = 0; y < bm.height; y++) { // the shell hands back a top-down DIB
          Marshal.Copy(bm.bits + y * bm.widthBytes, row, 0, row.Length);
          Marshal.Copy(row, 0, data.Scan0 + y * data.Stride, row.Length);
        }
        img.UnlockBits(data);
        img.Save(file, System.Drawing.Imaging.ImageFormat.Png);
      }
    } finally { DeleteObject(hbm); }
  }
}
'@
New-Item -ItemType Directory -Force $OutDir | Out-Null
# Store apps: the shell only hands back a 44px icon, so take the biggest logo file the package ships with
# (prefer the transparent "unplated" variant of the app-list logo).
function Find-PackageLogo([string]$aumid) {
  if ($aumid -notmatch '^(?<fam>[^!]+)!(?<app>.+)$') { return $null }
  $pkg = Get-AppxPackage | Where-Object PackageFamilyName -eq $Matches.fam | Select-Object -First 1
  if (-not $pkg) { return $null }
  $appId = $Matches.app
  $app = (Get-AppxPackageManifest $pkg).Package.Applications.Application | Where-Object Id -eq $appId | Select-Object -First 1
  $ve = $app.VisualElements
  foreach ($attr in 'Square44x44Logo', 'Square150x150Logo') {
    $rel = $ve.$attr; if (-not $rel) { continue }
    $dir = Join-Path $pkg.InstallLocation (Split-Path $rel -Parent)
    $base = [IO.Path]::GetFileNameWithoutExtension($rel)
    $files = Get-ChildItem $dir -Filter "$base*.png" -ErrorAction SilentlyContinue | Where-Object Name -notmatch 'contrast|lightunplated'
    $best = $files | Sort-Object @{ e = { if ($_.Name -match 'altform-unplated') { 1 } else { 0 } } }, @{ e = {
        $img = [Drawing.Image]::FromFile($_.FullName); $w = $img.Width; $img.Dispose(); $w } } -Descending | Select-Object -First 1
    if ($best) { return $best.FullName }
  }
  $null
}

foreach ($a in $Apps) {
  $id, $aumid = $a -split '=', 2
  $out = Join-Path $OutDir "$id.png"
  try {
    $logo = Find-PackageLogo $aumid
    if ($logo) { Copy-Item $logo $out -Force; "ok $id (package)" }
    else { [ShellIcon]::Save("shell:AppsFolder\$aumid", 256, $out); "ok $id (shell)" }
  } catch { "fail $id $($_.Exception.Message)" }
}
