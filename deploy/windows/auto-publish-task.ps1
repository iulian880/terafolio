# Creates or removes the scheduled task that runs scripts/auto-publish.mjs every 15 minutes.
#   pwsh -File deploy/windows/auto-publish-task.ps1            creates it, turned off
#   pwsh -File deploy/windows/auto-publish-task.ps1 -Enable    creates it, turned on
#   pwsh -File deploy/windows/auto-publish-task.ps1 -Remove    removes it
param([switch]$Enable, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'Terafolio - publicare automata'
if ($Remove) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false
  Write-Output "Removed: $name"
  return
}
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not (Test-Path (Join-Path $root 'dosare-clienti-server\backup.ps1'))) {
  throw 'dosare-clienti-server is missing; this is not the production folder.'
}
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (-not (Test-Path $node)) { throw 'Node.js is missing.' }

# PowerShell only hides the window. The exit code is passed on to Task Scheduler.
$command = "& '$node' scripts/auto-publish.mjs; exit `$LASTEXITCODE"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $root `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -Command `"$command`""
# Minute 7, away from the daily backup at 03:00.
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(7) `
  -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
if (-not $Enable) { $settings.Enabled = $false }
# The current user, without administrator rights: Docker, git and gh use this account.
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" `
  -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Force | Out-Null
Get-ScheduledTask -TaskName $name | Select-Object TaskName, State
