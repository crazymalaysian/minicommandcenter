# Streams now-playing state as JSON lines; reads commands (toggle|play|pause|next|prev|shuffle|repeat|mute|volume N) from stdin.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -Path (Join-Path $PSScriptRoot 'volume.cs')  # [HubVolume]: Windows master volume
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) {
  $task = $asTaskGeneric.MakeGenericMethod($t).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { return $null }
  $task.Result
}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.RandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime] | Out-Null
$MgrT = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$PropsT = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Await ($MgrT::RequestAsync()) $MgrT

$asTaskProgress = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperationWithProgress`2' })[0]
$copyAsync = [Windows.Storage.Streams.RandomAccessStream].GetMethod('CopyAsync',
  [type[]]@([Windows.Storage.Streams.IInputStream], [Windows.Storage.Streams.IOutputStream]))

function Get-Art($props) {
  try {
    if (-not $props.Thumbnail) { return '' }
    $ras = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if (-not $ras) { return '' }
    # PowerShell sees the thumbnail stream as a bare COM object with no usable methods, so copy it into
    # an in-memory stream through reflection (which does the interface cast) and read that instead.
    $mem = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
    $task = $asTaskProgress.MakeGenericMethod([uint64], [uint64]).Invoke($null, @($copyAsync.Invoke($null, @($ras, $mem))))
    if (-not $task.Wait(3000) -or -not $mem.Size) { return '' }
    $reader = [Windows.Storage.Streams.DataReader]::new($mem.GetInputStreamAt(0))
    $n = Await ($reader.LoadAsync([uint32]$mem.Size)) ([uint32])
    $bytes = New-Object byte[] $n
    $reader.ReadBytes($bytes); $reader.Dispose(); $mem.Dispose()
    $type = if ($bytes.Length -gt 1 -and $bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8) { 'image/jpeg' } else { 'image/png' }
    "data:$type;base64," + [Convert]::ToBase64String($bytes)
  } catch { '' }
}

# Console.In.ReadLineAsync is synchronous on .NET Framework; a StreamReader over the raw stream is not.
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
$lastKey = $null; $lastLine = $null; $art = ''; $artTries = 0

while ($true) {
  if ($pending.IsCompleted) {
    $cmd = $pending.Result
    if ($null -eq $cmd) { exit 0 }  # parent closed stdin
    $c = $cmd.Trim()
    # Volume works with or without a player.
    if ($c -match '^volume (\d{1,3})$') { # like Windows' own slider, moving it also unmutes
      try { [HubVolume]::SetLevel([int]$Matches[1]); if ([HubVolume]::GetMute()) { [HubVolume]::SetMute($false) } } catch {} }
    elseif ($c -eq 'mute') { try { [HubVolume]::SetMute(-not [HubVolume]::GetMute()) } catch {} }
    $s = $mgr.GetCurrentSession()
    if ($s) {
      switch ($c) {
        'toggle' { Await ($s.TryTogglePlayPauseAsync()) ([bool]) | Out-Null }
        'play'   { Await ($s.TryPlayAsync()) ([bool]) | Out-Null }
        'pause'  { Await ($s.TryPauseAsync()) ([bool]) | Out-Null }
        'next'   { Await ($s.TrySkipNextAsync()) ([bool]) | Out-Null }
        'prev'   { Await ($s.TrySkipPreviousAsync()) ([bool]) | Out-Null }
        'shuffle' {
          $on = $s.GetPlaybackInfo().IsShuffleActive
          Await ($s.TryChangeShuffleActiveAsync(-not $on)) ([bool]) | Out-Null
        }
        'repeat' { # off -> all -> one -> off, like most players
          $next = switch ("$($s.GetPlaybackInfo().AutoRepeatMode)") { 'List' { 'Track' } 'Track' { 'None' } default { 'List' } }
          Await ($s.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]$next)) ([bool]) | Out-Null
        }
      }
    }
    $pending = $stdin.ReadLineAsync()
    Start-Sleep -Milliseconds 150
  }

  $state = @{ app = ''; title = ''; artist = ''; status = 'None'; pos = 0; end = 0; updated = 0; art = $null; shuffle = $null; repeat = $null }
  try { $state.volume = [HubVolume]::GetLevel(); $state.muted = [HubVolume]::GetMute() } catch { $state.volume = $null; $state.muted = $false }
  try {
    $s = $mgr.GetCurrentSession()
    if ($s) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) $PropsT
      $t = $s.GetTimelineProperties()
      $state.app = $s.SourceAppUserModelId
      $info = $s.GetPlaybackInfo()
      $state.status = $info.PlaybackStatus.ToString()
      # null when the player doesn't support it, so the hub can hide the button
      $state.shuffle = if ($info.Controls.IsShuffleEnabled) { [bool]$info.IsShuffleActive } else { $null }
      $state.repeat = if ($info.Controls.IsRepeatEnabled) { "$($info.AutoRepeatMode)" } else { $null }
      $state.pos = [math]::Round($t.Position.TotalSeconds, 1)
      $state.end = [math]::Round($t.EndTime.TotalSeconds, 1)
      $state.updated = $t.LastUpdatedTime.ToUnixTimeMilliseconds()
      if ($p) {
        $state.title = $p.Title; $state.artist = $p.Artist
        $key = "$($state.app)|$($p.Title)|$($p.Artist)"
        if ($key -ne $lastKey) { $art = Get-Art $p; $lastKey = $key; $state.art = $art; $artTries = 0 }
        elseif (-not $art -and $artTries -lt 10) { # players often publish the title before the cover
          $artTries++; $art = Get-Art $p; if ($art) { $state.art = $art } }
      }
    } elseif ($lastKey) { $lastKey = $null; $state.art = '' }
  } catch { $state.error = $_.Exception.Message }

  $cmp = ($state.Clone()); $cmp.Remove('art')
  $line = $cmp | ConvertTo-Json -Compress
  if ($line -ne $lastLine -or $null -ne $state.art) {
    $lastLine = $line
    if ($null -eq $state.art) { $state.Remove('art') }
    [Console]::Out.WriteLine(($state | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
  $pending.Wait(1000) | Out-Null  # poll once a second, but wake at once when a button is tapped
}
