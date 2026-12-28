# Runs the built Setup.exe the way an operator would: on a clean computer,
# then again as an update while the app is still open.
$setup = Get-ChildItem out/make/squirrel.windows -Recurse -Filter *Setup.exe | Select-Object -First 1
$root = Join-Path $env:LOCALAPPDATA "obhpresenter"

function Install($name) {
  Write-Host "== $name"
  $started = Get-Date
  $run = Start-Process $setup.FullName -ArgumentList "--silent" -PassThru
  $null = $run.Handle # Without this, ExitCode is empty once it has finished.
  if (-not $run.WaitForExit(180000)) { throw "$name : the installer did not finish" }
  Start-Sleep 3
  Write-Host "exit code $($run.ExitCode)"
  foreach ($log in "$root\SquirrelSetup.log", "$env:LOCALAPPDATA\SquirrelTemp\SquirrelSetup.log") {
    if (Test-Path $log) { Write-Host "-- $log"; Get-Content $log -Tail 40 | Write-Host }
  }
  $app = Get-ChildItem "$root\app-*\*.exe" -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -ne "squirrel.exe" } | Select-Object -First 1
  Get-ChildItem "$root\*" -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "   $($_.LastWriteTime) $($_.FullName)" }
  if ($run.ExitCode -ne 0 -or -not $app) { throw "$name failed" }
  # A copy left over from before means that this run installed nothing.
  if ($app.Directory.CreationTime -lt $started) { throw "$name left the old copy in place" }
  $app.FullName
}

$app = Install "Clean install"
Get-Process | Where-Object { $_.Path -like "$root\*" } | Stop-Process -Force
Start-Sleep 2
Start-Process $app
Start-Sleep 10
if (-not (Get-Process | Where-Object { $_.Path -eq $app })) { throw "The installed app did not stay open" }
$null = Install "Update while the app is open"
Write-Host "Both installs worked"
exit 0
