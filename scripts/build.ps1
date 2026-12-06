$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot/.."
try {
    . ./scripts/toolchain.ps1
    $commit = 'e61f90580cbdd883214a8054670dacae655e59c0'
    if (!(Test-Path -LiteralPath 'vendor/cubiomes/generator.c')) {
        New-Item -ItemType Directory -Force vendor/cubiomes | Out-Null
        git -C vendor/cubiomes init
        if ($LASTEXITCODE) { throw 'Git init failed' }
        git -C vendor/cubiomes fetch --depth=1 https://github.com/Cubitect/cubiomes.git $commit
        if ($LASTEXITCODE) { throw 'Git fetch failed' }
        git -C vendor/cubiomes checkout --detach FETCH_HEAD
        if ($LASTEXITCODE) { throw 'Git checkout failed' }
    }
    python scripts/verify-vendor.py
    if ($LASTEXITCODE) { throw 'Upstream source verification failed' }
    & ./oracle/build.ps1
    cargo +stable-x86_64-pc-windows-gnu build --release --locked --manifest-path backend/Cargo.toml
    if ($LASTEXITCODE) { throw 'Backend build failed' }
    & ./backend/target/release/cubiomes-server.exe --version
    if ($LASTEXITCODE) { throw 'Startup failed' }
} finally { Pop-Location }
