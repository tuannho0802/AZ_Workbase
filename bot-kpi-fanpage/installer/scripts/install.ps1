<#
  Cai AZ Bot KPI Fanpage thanh tac vu chay nen 24/7 (bo cai goi sau khi chep file; cai tay cung dung duoc):
    1. Tao C:\ProgramData\AZBotKpiFanpage (chi SYSTEM + Administrators doc duoc: chua phien dang nhap Facebook).
    2. Tao/cap nhat bot.env (giu nguyen gia tri cu, chi ghi de cac khoa co trong -EnvIn).
    3. Dang ky tac vu "AZ Bot KPI Fanpage": tai khoan SYSTEM, chay luc khoi dong may (khong can ai dang nhap RDP),
       khong gioi han thoi gian, loi thi tu bat lai. Duong du phong: schtasks.exe (Server 2012 R2).
    4. Bat tac vu, cho agent len, chay kiem tra (src\check.mjs) va in ket qua.
  Dung (PowerShell Administrator): .\install.ps1 -InstallDir "C:\Program Files\AZBotKpiFanpage" [-EnvIn file]
  Chi dung ky tu ASCII (PowerShell 4 tren Server 2012 R2).
#>
param(
  [string]$InstallDir = (Split-Path -Parent $PSScriptRoot),
  [string]$EnvIn = ''
)
$ErrorActionPreference = 'Stop'
$TaskName = 'AZ Bot KPI Fanpage'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Hay chay bang quyen Administrator.'
}
$InstallDir = (Resolve-Path -LiteralPath $InstallDir).Path.TrimEnd('\')
$node = Join-Path $InstallDir 'node.exe'
$runner = Join-Path $InstallDir 'run-agent.cmd'
foreach ($f in $node, $runner, (Join-Path $InstallDir 'src\agent.mjs')) {
  if (-not (Test-Path -LiteralPath $f)) { throw "Thieu tep $f (goi cai dat bi hong?)" }
}
$data = Join-Path $env:ProgramData 'AZBotKpiFanpage'
$envFile = Join-Path $data 'bot.env'
New-Item -ItemType Directory -Force -Path $data, (Join-Path $data 'logs') | Out-Null
# Chi SYSTEM (S-1-5-18) va Administrators (S-1-5-32-544): thu muc nay co cookie dang nhap Facebook.
# Khong dung /T: tep con (ke ca tep dang mo nhu install.log) tu nhan quyen ke thua tu thu muc.
& icacls.exe $data /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /C /Q | Out-Null

# ---- bot.env ----
$utf8 = New-Object System.Text.UTF8Encoding($false)
if (-not (Test-Path -LiteralPath $envFile)) {
  Copy-Item -LiteralPath (Join-Path $InstallDir 'bot.env.example') -Destination $envFile
  Write-Host "Tao moi $envFile"
}
if ($EnvIn -and (Test-Path -LiteralPath $EnvIn)) {
  $lines = New-Object System.Collections.ArrayList
  foreach ($l in [IO.File]::ReadAllLines($envFile)) { [void]$lines.Add($l) }
  foreach ($kv in [IO.File]::ReadAllLines($EnvIn)) {
    if ($kv -notmatch '^([A-Z0-9_]+)=(.*)$') { continue }
    $k = $Matches[1]; $v = $Matches[2].Trim()
    if ($v -eq '') { continue }
    $done = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -match ('^\s*' + $k + '\s*=')) { $lines[$i] = "$k=$v"; $done = $true; break }
    }
    if (-not $done) { [void]$lines.Add("$k=$v") }
    Write-Host "Cap nhat $k trong bot.env"
  }
  [IO.File]::WriteAllLines($envFile, [string[]]$lines.ToArray(), $utf8)
  Remove-Item -LiteralPath $EnvIn -Force -ErrorAction SilentlyContinue
}

# ---- Tac vu Windows ----
try {
  $action = New-ScheduledTaskAction -Execute $runner -WorkingDirectory $InstallDir
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
    -Description 'AZ Bot KPI Fanpage: quet Page Facebook, gui Bao cao KPI Fanpage len AZWorkbase, nhan lenh Quet ngay tu web' -Force | Out-Null
  Write-Host "Da dang ky tac vu '$TaskName' (SYSTEM, khoi dong cung may)."
} catch {
  Write-Host "Register-ScheduledTask loi ($($_.Exception.Message)), dung schtasks.exe..."
  $ErrorActionPreference = 'Continue'
  & schtasks.exe /Create /TN $TaskName /TR "`"$runner`"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F | Out-Null
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -ne 0) { throw "Khong dang ky duoc tac vu '$TaskName' (schtasks ma $code)" }
  Write-Host "Da dang ky tac vu '$TaskName' bang schtasks.exe."
}
& schtasks.exe /Run /TN $TaskName | Out-Null
Write-Host 'Da bat tac vu. Cho agent khoi dong...'

# ---- Kiem tra ----
$env:NODE_SKIP_PLATFORM_CHECK = '1'
$env:AZ_BOT_DATA = $data
$env:AZ_BOT_ENV_FILE = $envFile
$log = Join-Path $data ('logs\' + (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd') + '.log')
$up = $false
for ($i = 0; $i -lt 30 -and -not $up; $i++) {
  Start-Sleep -Seconds 2
  if ((Test-Path -LiteralPath $log) -and ((Get-Content -LiteralPath $log -Tail 20 -ErrorAction SilentlyContinue) -match 'Agent bot KPI Fanpage')) { $up = $true }
}
if ($up) { Write-Host 'OK: agent dang chay nen.' } else { Write-Host "CANH BAO: chua thay agent ghi log sau 60 giay. Xem $data\logs\agent-error.log" }
Write-Host '---- Ket qua kiem tra ----'
$ErrorActionPreference = 'Continue'
& $node (Join-Path $InstallDir 'src\check.mjs') 2>&1 | ForEach-Object { Write-Host $_ }
Write-Host '--------------------------'
Write-Host 'Viec tiep theo (neu chua lam): Start Menu > AZ Bot KPI Fanpage > Dang nhap Facebook.'
exit 0
