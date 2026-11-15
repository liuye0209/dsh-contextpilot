[CmdletBinding()]
param(
  [ValidateSet('web','desktop','headless')][string]$Profile = 'web',
  [switch]$PurgeData
)
$ErrorActionPreference = 'Stop'
$dsh = Get-Command dsh -ErrorAction SilentlyContinue
if ($dsh) {
  & $dsh.Source plugin --profile $Profile remove dsh-contextpilot
  if ($LASTEXITCODE -ne 0) { throw "DSH plugin removal failed with exit code $LASTEXITCODE" }
} else {
  Write-Host "dsh CLI not found; remove manually: dsh plugin --profile $Profile remove dsh-contextpilot" -ForegroundColor Yellow
}
if ($PurgeData) {
  $data = Join-Path ($env:DSH_HOME ?? (Join-Path $env:USERPROFILE '.dsh')) 'contextpilot'
  if (Test-Path -LiteralPath $data) { Remove-Item -LiteralPath $data -Recurse -Force }
  Write-Host "Removed ContextPilot data at $data" -ForegroundColor Green
}
