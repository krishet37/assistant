# Desktop + Start-menu shortcuts that start Friday with no terminal window,
# and a "Friday code" shortcut to this folder.
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'node_modules\electron\dist\electron.exe'
$ws = New-Object -ComObject WScript.Shell
$desk = [Environment]::GetFolderPath('Desktop')
$menu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
foreach ($dir in @($desk, $menu)) {
  $s = $ws.CreateShortcut((Join-Path $dir 'Friday.lnk'))
  $s.TargetPath = $exe
  $s.Arguments = '"' + (Join-Path $root 'ui\app-main.js') + '"'
  $s.WorkingDirectory = $root
  $s.IconLocation = "$exe,0"
  $s.Description = 'Start Friday'
  $s.Save()
}
$c = $ws.CreateShortcut((Join-Path $desk 'Friday code.lnk'))
$c.TargetPath = $root
$c.Description = "Friday's code folder"
$c.Save()
Write-Host ' Shortcuts made: "Friday" on your Desktop and in the Start menu, "Friday code" on your Desktop.'
