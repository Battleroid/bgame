# Puts Mesa's software OpenGL and Vulkan for Windows into a folder. Mesa itself releases no programs for Windows; these
# come from github.com/pal1000/mesa-dist-win, pinned by hash. To take another version, change both lines and the key of the
# cache in .github/workflows/drawing.yml.
param([Parameter(Mandatory)] [string] $Downloads, [Parameter(Mandatory)] [string] $Folder)
$ErrorActionPreference = 'Stop'
$version = '26.3.3'
$sha256 = '13e1eac06eae95235d9fc539479e76249aae620073db2a9f3724c25a4d92f48c'

$archive = Join-Path $Downloads "mesa3d-$version-release-msvc.7z"
New-Item -ItemType Directory -Force $Downloads, $Folder | Out-Null
if (-not (Test-Path $archive)) {
    Invoke-WebRequest "https://github.com/pal1000/mesa-dist-win/releases/download/$version/mesa3d-$version-release-msvc.7z" -OutFile $archive -MaximumRetryCount 4 -RetryIntervalSec 10
}
$found = (Get-FileHash $archive -Algorithm SHA256).Hash
if ($found -ne $sha256) { Remove-Item $archive; throw "$archive has the hash $found, not $sha256" }
& 7z e $archive "-o$Folder" -y x64/opengl32.dll x64/libgallium_wgl.dll x64/vulkan_lvp.dll x64/lvp_icd.x86_64.json
if ($LASTEXITCODE) { throw "7z ended with $LASTEXITCODE" }
foreach ($f in 'opengl32.dll', 'libgallium_wgl.dll', 'vulkan_lvp.dll', 'lvp_icd.x86_64.json') { if (-not (Test-Path (Join-Path $Folder $f))) { throw "$f isn't in $archive" } }
