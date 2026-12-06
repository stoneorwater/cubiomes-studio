$ErrorActionPreference = 'Stop'
foreach ($package in 'Git.Git','OpenJS.NodeJS.LTS','BrechtSanders.WinLibs.POSIX.UCRT','Rustlang.Rustup') {
    $options = @('install','--exact','--id',$package,'--source','winget','--silent','--disable-interactivity','--accept-package-agreements','--accept-source-agreements')
    if ($package -eq 'Rustlang.Rustup') { $options += @('--custom','--default-host x86_64-pc-windows-gnu --profile minimal') }
    winget @options
    # WinGet also reports APPINSTALLER_CLI_ERROR_UPDATE_NOT_APPLICABLE for an installed package.
    if ($LASTEXITCODE -notin @(0,-1978335189)) { throw "winget failed for $package ($LASTEXITCODE)" }
}
. "$PSScriptRoot/toolchain.ps1"
rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal
if ($LASTEXITCODE) { throw 'Rust GNU toolchain unavailable' }
git --version
node --version
npm.cmd --version
gcc --version
g++ --version
rustc +stable-x86_64-pc-windows-gnu -Vv
cargo +stable-x86_64-pc-windows-gnu -V
