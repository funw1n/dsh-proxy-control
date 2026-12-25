param(
  [switch]$WorkspaceOnly
)

$ErrorActionPreference = 'Stop'
$cmd = Join-Path $PSScriptRoot 'launch-deepseek-direct.cmd'
if (-not (Test-Path $cmd)) { throw "Launcher not found: $cmd" }
$exe = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\DeepSeek Harness.exe'
$icon = if (Test-Path $exe) { "$exe,0" } else { 'cmd.exe,0' }

$destinations = @()
if ($WorkspaceOnly) {
  $destinations += $PSScriptRoot
} else {
  $desktop = [Environment]::GetFolderPath('Desktop')
  $programs = [Environment]::GetFolderPath('Programs')
  if ($desktop) { $destinations += $desktop }
  if ($programs) { $destinations += $programs }
  $destinations += $PSScriptRoot
}

$shell = New-Object -ComObject WScript.Shell
foreach ($dir in $destinations) {
  $path = Join-Path $dir 'DeepSeek Harness Direct.lnk'
  $shortcut = $shell.CreateShortcut($path)
  $shortcut.TargetPath = $cmd
  $shortcut.WorkingDirectory = $PSScriptRoot
  $shortcut.WindowStyle = 7
  $shortcut.IconLocation = $icon
  $shortcut.Description = 'Launch DeepSeek Harness without inherited proxy variables'
  $shortcut.Save()
  Write-Output "Created: $path"
}
