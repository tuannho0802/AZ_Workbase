' Che do local: chay run-agent.cmd khong hien cua so dong lenh (giao dien xem o http://127.0.0.1:<cong>).
Dim sh, dir
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run """" & dir & "\run-agent.cmd"" local", 0, False
