' Run every few minutes by the "Command Hub keepalive" scheduled task (scripts/install-keepalive.ps1).
' Starts the hub if it isn't running, unless it was closed on purpose with tray -> Quit.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
If fso.FileExists(dir & "\data\quit-requested") Then WScript.Quit

Set procs = GetObject("winmgmts:\\.\root\cimv2").ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name = 'electron.exe'")
For Each p In procs
  If Not IsNull(p.CommandLine) Then
    If InStr(1, p.CommandLine, dir, vbTextCompare) > 0 Then WScript.Quit
  End If
Next

Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
sh.Run """" & dir & "\node_modules\electron\dist\electron.exe"" """ & dir & """", 0, False
