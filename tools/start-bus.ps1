#Requires -Version 7.0
param(
  [Parameter(Mandatory)][string]$AuthRoot,
  [Parameter(Mandatory)][string]$Automator,
  [string]$Cli = "${env:ProgramFiles(x86)}\Tencent\微信web开发者工具\cli.bat",
  [string]$VenueClient
)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$AuthRoot = (Resolve-Path -LiteralPath $AuthRoot).Path
$Automator = (Resolve-Path -LiteralPath $Automator).Path
if ($VenueClient) { $VenueClient = (Resolve-Path -LiteralPath $VenueClient).Path }
$proc = Get-Process -Id $PID
$priority = $proc.PriorityClass
try {
  if ($priority -eq 'Normal') { $proc.PriorityClass = 'BelowNormal' }
  $port = Get-Random -Minimum 49152 -Maximum 65535
  if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
    throw '端口已在使用，请重新启动。'
  }
  & $Cli auto --project $project --auto-port $port | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '未能启动开发者工具自动化连接。' }
  $server = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
  if ($server.Count -ne 1 -or $server[0].LocalAddress -ne '127.0.0.1') {
    throw '未能在指定的本机端口连接项目，请结束旧的自动化调试后重试。'
  }
  node (Join-Path $PSScriptRoot 'query-dev.cjs') $port $AuthRoot $Automator $VenueClient
  if ($LASTEXITCODE -ne 0) { throw '本机只读调试未能正常运行。' }
} finally {
  $proc.PriorityClass = $priority
}
