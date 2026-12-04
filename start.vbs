' Starts the Command Hub app (Electron) without a console window. A shortcut to this file in
' shell:startup runs it at login. Running it again while the hub is open just puts the window back.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
' Starting it by hand undoes a tray -> Quit, so keepalive.vbs looks after it again.
If fso.FileExists(dir & "\data\quit-requested") Then fso.DeleteFile dir & "\data\quit-requested"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
sh.Run """" & dir & "\node_modules\electron\dist\electron.exe"" """ & dir & """", 0, False
