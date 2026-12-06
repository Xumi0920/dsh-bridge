param(
    [string]$Dest = "C:\dsh-bridge",
    [string]$Repo = "G:\DSH WORK"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force $Dest | Out-Null
$source = Join-Path $PSScriptRoot "run-headless.ps1"
$target = Join-Path $Dest "run-headless.ps1"
Copy-Item -LiteralPath $source -Destination $target -Force

"INSTALLED=$Dest"
"WRAPPER=$target"
"REPO=$Repo"
"WRAPPER_PRESENT=$(Test-Path -LiteralPath $target)"
