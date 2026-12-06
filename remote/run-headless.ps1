param(
    [switch]$Status,
    [switch]$Json,
    [string]$SessionId,
    [string]$Cli = "F:\Deepseek Harness\resources\runtime\cli\bin\dsh.cmd",
    [string]$Repo = "G:\DSH WORK"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8

function Resolve-DshCli {
    $candidates = @(
        $Cli,
        "F:\Deepseek Harness\resources\runtime\cli\bin\dsh.cmd",
        (Join-Path $env:LOCALAPPDATA "Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"),
        "C:\Program Files\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
    }
    return $null
}

$resolvedCli = Resolve-DshCli
$userKey = [Environment]::GetEnvironmentVariable("DEEPSEEK_API_KEY", "User")
$credential = if ($env:DEEPSEEK_API_KEY -or $userKey) { "present" } else { "missing" }

if ($Status) {
    [pscustomobject]@{
        ok         = $true
        host       = $env:COMPUTERNAME
        user       = $env:USERNAME
        repo       = $Repo
        repoExists = (Test-Path -LiteralPath $Repo)
        cli        = $resolvedCli
        cliPresent = [bool]$resolvedCli
        credential = $credential
        wrapper    = $PSCommandPath
    } | ConvertTo-Json -Compress
    exit 0
}

if (-not $resolvedCli) {
    Write-Error "DSH CLI not found. Set -Cli or install the DSH desktop app."
    exit 2
}

if (-not $env:DEEPSEEK_API_KEY -and $userKey) {
    $env:DEEPSEEK_API_KEY = $userKey
}

if ($credential -ne "present") {
    [pscustomobject]@{
        ok    = $false
        error = "MISSING_CREDENTIAL"
        hint  = "Set DEEPSEEK_API_KEY as a user environment variable on this peer."
    } | ConvertTo-Json -Compress
    exit 3
}

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$task = $reader.ReadToEnd()
if (-not $task.Trim()) {
    Write-Error "empty task"
    exit 2
}

Set-Location -LiteralPath $Repo

$dshArgs = @("headless")
if ($Json) { $dshArgs += "--json" }
if ($SessionId) { $dshArgs += "--session-id"; $dshArgs += $SessionId }
$dshArgs += $task

& $resolvedCli @dshArgs
exit $LASTEXITCODE
