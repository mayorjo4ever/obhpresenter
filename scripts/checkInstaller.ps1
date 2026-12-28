# Runs the built Setup.exe the way an operator would: on a clean computer,
# then again as an update while the app is still open.
$setup = Get-ChildItem out/make/squirrel.windows -Recurse -Filter *Setup.exe | Select-Object -First 1
$root = Join-Path $env:LOCALAPPDATA "obhpresenter"
$log = Join-Path $env:LOCALAPPDATA "SquirrelTemp\SquirrelSetup.log"

function Install($name) {
  Write-Host "== $name"
  $before = Get-Date
  $run = Start-Process $setup.FullName -ArgumentList "--silent" -PassThru
  if (-not $run.WaitForExit(180000)) { throw "$name : the installer did not finish" }
  Start-Sleep 3
  if (Test-Path $log) { Get-Content $log -Tail 40 }
  $exe = Get-ChildItem "$root\app-*" -Filter *.exe -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -notin "squirrel.exe", "Squirrel.exe" } | Select-Object -First 1
  Write-Host "exit code $($run.ExitCode), app: $($exe.FullName)"
  if ($run.ExitCode -ne 0 -or -not $exe) { throw "$name failed" }
  if ((Get-Item $root).CreationTime -lt $before) { Write-Host "note: the old folder was reused" }
  $exe.FullName
}

$app = Install "Clean install" | Select-Object -Last 1
Start-Process $app
Start-Sleep 10
if (-not (Get-Process | Where-Object { $_.Path -eq $app })) { throw "The installed app did not stay open" }
Install "Update while the app is open" | Out-Null
Write-Host "Both installs worked"
exit 0
