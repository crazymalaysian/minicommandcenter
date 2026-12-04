# Registers (or with -Uninstall removes) the "Command Hub keepalive" scheduled task, which runs
# keepalive.vbs every 2 minutes so the hub comes back if it stops without tray -> Quit.
param([switch]$Uninstall)
$name = 'Command Hub keepalive'
if ($Uninstall) { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue; "Removed '$name'"; return }

$root = Split-Path $PSScriptRoot -Parent
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$root\keepalive.vbs`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 2)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Restarts the Command Hub app on the mini monitor if it stops (not after tray -> Quit).' -Force | Out-Null
"Registered '$name' (every 2 minutes)"
