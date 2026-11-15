[CmdletBinding()]
param(
  [ValidateSet('web','desktop','headless')][string]$Profile = 'web',
  [string]$Package = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($Package)) { $Package = Join-Path $root 'dsh-contextpilot-1.0.0.tgz' }
if (-not (Test-Path -LiteralPath $Package)) {
  Write-Host "Package not found. Build it first: npm pack" -ForegroundColor Yellow
  exit 2
}
$dsh = Get-Command dsh -ErrorAction SilentlyContinue
if (-not $dsh) {
  Write-Host "dsh CLI not found; no files changed." -ForegroundColor Yellow
  Write-Host "Run when available: dsh plugin --profile $Profile add `"$Package`""
  exit 0
}
& $dsh.Source plugin --profile $Profile add $Package
if ($LASTEXITCODE -ne 0) { throw "DSH plugin installation failed with exit code $LASTEXITCODE" }
Write-Host "Installed dsh-contextpilot into profile $Profile. Restart DSH to load it." -ForegroundColor Green
