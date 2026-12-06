[CmdletBinding()]
param([switch]$RebuildFrontend)

$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot/.."
try {
    . ./scripts/toolchain.ps1
    $index = Get-Item frontend/dist/index.html -ErrorAction SilentlyContinue
    $needsBuild = $RebuildFrontend -or !$index
    if (!$needsBuild) {
        $inputs = @(Get-ChildItem frontend/src,frontend/public -File -Recurse -ErrorAction SilentlyContinue)
        $inputs += Get-Item frontend/index.html,frontend/vite.config.ts,frontend/tsconfig.json,frontend/package*.json
        $needsBuild = @($inputs | Where-Object LastWriteTimeUtc -gt $index.LastWriteTimeUtc).Count -gt 0
        $assets = [regex]::Matches([IO.File]::ReadAllText($index.FullName), '(?:src|href)="(/assets/[^"]+)"')
        if (!$assets.Count) { $needsBuild = $true }
        foreach ($asset in $assets) {
            if (!(Test-Path -LiteralPath ("frontend/dist" + $asset.Groups[1].Value))) { $needsBuild = $true }
        }
    }
    if ($needsBuild) {
        Push-Location frontend
        try {
            npm.cmd ci --no-audit --no-fund
            if ($LASTEXITCODE) { throw 'Frontend dependency installation failed' }
            npm.cmd run build
            if ($LASTEXITCODE) { throw 'Frontend build failed' }
        } finally { Pop-Location }
    }

    & ./scripts/build.ps1
    $version = (& ./backend/target/release/cubiomes-server.exe --version).Split(' ')[-1]
    if ($LASTEXITCODE -or $version -notmatch '^\d+\.\d+\.\d+$') { throw 'Cannot read release version' }
    $name = "CubiomesStudio-v$version-win64"
    $out = (New-Item -ItemType Directory -Force dist-release).FullName
    $bundle = (New-Item -ItemType Directory -Force (Join-Path $out $name)).FullName
    $files = 'backend/target/release/CubiomesStudio.exe','LICENSE','THIRD_PARTY_LICENSES.md','README.md'
    $zipName = "$name-portable.zip"
    $zipPath = Join-Path $out $zipName
    $tempZip = Join-Path $out ([guid]::NewGuid().ToString() + '.tmp')
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    try {
        $zip = [IO.Compression.ZipFile]::Open($tempZip, 'Create')
        try {
            foreach ($file in $files) {
                $leaf = Split-Path -Leaf $file
                $dest = Join-Path $bundle $leaf
                Copy-Item -LiteralPath $file -Destination $dest -Force
                [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dest, "$name/$leaf", 'Optimal') | Out-Null
            }
        } finally { $zip.Dispose() }
        Move-Item -LiteralPath $tempZip -Destination $zipPath -Force
    } finally {
        if (Test-Path -LiteralPath $tempZip) { Remove-Item -LiteralPath $tempZip }
    }
    $sums = foreach ($path in $zipName,"$name/CubiomesStudio.exe") {
        $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $out $path)).Hash.ToLowerInvariant()
        "$hash  $path"
    }
    $sums | Set-Content -LiteralPath (Join-Path $out 'SHA256SUMS.txt') -Encoding ASCII
    $sums
} finally { Pop-Location }
