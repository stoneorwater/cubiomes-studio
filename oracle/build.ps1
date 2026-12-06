$ErrorActionPreference='Stop'
Push-Location "$PSScriptRoot/.."
try {
    . ./scripts/toolchain.ps1
    $src = 'biomes','layers','noise','biomenoise','generator','finders','util' | ForEach-Object {"vendor/cubiomes/$_.c"}
    $flags = '-O2','-std=gnu11','-fwrapv','-ffp-contract=off','-fno-tree-vectorize','-Ivendor/cubiomes','-static'
    $refDir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("cubiomes-oracle-"+[guid]::NewGuid()))
    try {
        python oracle/spring_tree.py $refDir.FullName
        if ($LASTEXITCODE) {throw 'oracle biome table generation failed'}
        $oracleSources = @($src | Where-Object {$_ -ne 'vendor/cubiomes/biomenoise.c'}) + (Join-Path $refDir.FullName 'biomenoise.c')
        gcc @flags oracle/main.c @oracleSources -o oracle/oracle.exe
        if ($LASTEXITCODE) {throw 'oracle compile failed'}
    } finally {
        foreach ($name in 'biomenoise.c','spring_tree.h') {
            $generated = Join-Path $refDir.FullName $name
            if (Test-Path -LiteralPath $generated) { Remove-Item -LiteralPath $generated }
        }
        Remove-Item -LiteralPath $refDir.FullName
    }
    gcc @flags oracle/upstream_checks.c @src -o oracle/upstream_checks.exe
    if ($LASTEXITCODE) {throw 'upstream checks compile failed'}
    & ./oracle/upstream_checks.exe
    if ($LASTEXITCODE) {throw 'upstream checks failed'}
} finally { Pop-Location }
