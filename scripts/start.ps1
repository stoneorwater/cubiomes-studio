# Arguments after the script name are forwarded to the native executable.
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot/.."
try {
    if (!(Test-Path 'backend/target/release/cubiomes-server.exe')) { & ./scripts/build.ps1 }
    $options = @($args)
    if (!$options.Count) { $options = @('--open') }
    & ./backend/target/release/cubiomes-server.exe @options
    if ($LASTEXITCODE) { throw "Server exited with $LASTEXITCODE" }
} finally { Pop-Location }
