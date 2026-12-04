$exe = 'D:\EmBeeMap\EmBeeMap\src-tauri\target\debug\embeemap.exe'
$desk = [Environment]::GetFolderPath('Desktop')
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut("$desk\EmBeeMap.lnk")
$lnk.TargetPath = $exe
$lnk.WorkingDirectory = Split-Path $exe
$lnk.IconLocation = "$exe,0"
$lnk.Description = 'EmBeeMap - MB2 all-in-one map editor'
$lnk.Save()
Get-Item "$desk\EmBeeMap.lnk" | Select-Object FullName, LastWriteTime
