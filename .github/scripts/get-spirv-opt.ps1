# Puts spirv-opt into a folder, out of LunarG's Vulkan SDK for Windows, which comes only as an installer. Both are pinned by
# hash. To take another version, change all three lines and the key of the cache in .github/workflows/drawing.yml, there also
# for Linux. The hash of an installer is at https://sdk.lunarg.com/sdk/sha/<version>/windows/<file>.txt.
param([Parameter(Mandatory)] [string] $Folder)
$ErrorActionPreference = 'Stop'
$version = '1.4.370.0'
$sha256 = '05b984f7279c82b5e4cee9db326ade1f759230fa07a37f5f1f486f158f3a4102'
$program = 'cef367030f016049ae522a1635b40b74205ad5a78cefc905cbc8149bee71ec5f'

function Test-Hash([string] $File, [string] $Wanted) {
    $found = (Get-FileHash $File -Algorithm SHA256).Hash
    if ($found -ne $Wanted) { Remove-Item $File; throw "$File has the hash $found, not $Wanted" }
}

$to = Join-Path $Folder 'spirv-opt.exe'
if (-not (Test-Path $to)) {
    $own = Join-Path ([IO.Path]::GetTempPath()) "vulkan-sdk-$PID"
    New-Item -ItemType Directory -Force $own, $Folder | Out-Null
    $installer = Join-Path $own "vulkansdk-windows-X64-$version.exe"
    Invoke-WebRequest "https://sdk.lunarg.com/sdk/download/$version/windows/vulkansdk-windows-X64-$version.exe" -OutFile $installer -MaximumRetryCount 4 -RetryIntervalSec 10
    Test-Hash $installer $sha256
    # copy_only leaves the registry and the environment alone.
    $sdk = Join-Path $own 'sdk'
    $run = Start-Process $installer -ArgumentList '--root', $sdk, '--accept-licenses', '--default-answer', '--confirm-command', 'install', 'copy_only=1' -Wait -PassThru
    if ($run.ExitCode) { throw "the installer ended with $($run.ExitCode)" }
    Copy-Item (Join-Path $sdk 'Bin/spirv-opt.exe') $to
    Remove-Item -Recurse -Force $own
}
Test-Hash $to $program
& $to --version
if ($LASTEXITCODE) { throw "spirv-opt ended with $LASTEXITCODE" }
