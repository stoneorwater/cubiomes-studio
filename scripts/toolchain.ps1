$ErrorActionPreference = 'Stop'
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:ProgramFiles\Git\cmd;$env:ProgramFiles\nodejs;$env:Path"
$winlibs = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages","$env:ProgramFiles\WinGet\Packages" -Filter "BrechtSanders.WinLibs.POSIX.UCRT_*" -Directory -ErrorAction SilentlyContinue | ForEach-Object {Get-ChildItem $_.FullName -Filter gcc.exe -Recurse | Select-Object -First 1}
if ($winlibs) { $env:Path = "$(@($winlibs)[0].DirectoryName);$env:Path" }
$env:CC='gcc'
$env:AR='ar'
$env:CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER='gcc'
