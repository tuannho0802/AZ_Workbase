<#
  Cai AZ Bot KPI Fanpage (bo cai goi sau khi chep file; cai tay cung dung duoc):
    1. C:\ProgramData\AZBotKpiFanpage: du lieu (chi SYSTEM + Administrators, che do local them nguoi dung hien tai).
       C:\ProgramData\AZBotKpiFanpage-ui: chi chua so cong giao dien (moi nguoi dung doc duoc).
    2. bot.env: tao/cap nhat (giu gia tri cu, chi ghi de cac khoa co trong -EnvIn). Ghi AZ_BOT_MODE, AUTOSTART, UI_PORT.
    3. Cong giao dien: mac dinh 47890, dang bi chuong trinh khac dung thi lay cong ranh ke tiep.
    4. Tac vu "AZ Bot KPI Fanpage":
         -Mode prod  : tai khoan SYSTEM, chay luc khoi dong may (khong can ai dang nhap), trinh duyet chay an.
         -Mode local : tai khoan dang cai, chay khi dang nhap Windows, hien cua so trinh duyet (de thu truoc khi len VPS).
       -Autostart 0: van tao tac vu va chay ngay, nhung tat trigger (khong tu chay lai khi khoi dong / dang nhap).
    5. Bat tac vu, cho agent len, chay kiem tra va in ket qua.
  Dung (PowerShell Administrator): .\install.ps1 -InstallDir "C:\Program Files\AZBotKpiFanpage" [-Mode prod|local] [-Autostart 1|0] [-Port 47890] [-EnvIn file]
  Chi dung ky tu ASCII (PowerShell 4 tren Server 2012 R2).
#>
param(
  [string]$InstallDir = (Split-Path -Parent $PSScriptRoot),
  [string]$EnvIn = '',
  [string]$Mode = '',
  [int]$Autostart = -1,
  [int]$Port = 0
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
$pub = Join-Path $env:ProgramData 'AZBotKpiFanpage-ui'
$envFile = Join-Path $data 'bot.env'
New-Item -ItemType Directory -Force -Path $data, (Join-Path $data 'logs'), $pub | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding($false)

# ---- bot.env ----
if (-not (Test-Path -LiteralPath $envFile)) {
  Copy-Item -LiteralPath (Join-Path $InstallDir 'bot.env.example') -Destination $envFile
  Write-Host "Tao moi $envFile"
}
$lines = New-Object System.Collections.ArrayList
foreach ($l in [IO.File]::ReadAllLines($envFile)) { [void]$lines.Add($l) }
function Get-EnvValue([string]$k) {
  foreach ($l in $lines) { if ($l -match ('^\s*' + $k + '\s*=(.*)$')) { return $Matches[1].Trim() } }
  return ''
}
function Set-EnvValue([string]$k, [string]$v) {
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match ('^\s*' + $k + '\s*=')) { $lines[$i] = "$k=$v"; return }
  }
  [void]$lines.Add("$k=$v")
}
if ($EnvIn -and (Test-Path -LiteralPath $EnvIn)) {
  foreach ($kv in [IO.File]::ReadAllLines($EnvIn)) {
    if ($kv -notmatch '^([A-Z0-9_]+)=(.*)$') { continue }
    $k = $Matches[1]; $v = $Matches[2].Trim()
    if ($v -eq '') { continue }
    Set-EnvValue $k $v
    if ($k -ne 'FANPAGE_KPI_BOT_SECRET') { Write-Host "bot.env: $k=$v" } else { Write-Host 'bot.env: FANPAGE_KPI_BOT_SECRET=(da cap nhat)' }
  }
  Remove-Item -LiteralPath $EnvIn -Force -ErrorAction SilentlyContinue
}
# Tham so > gia tri da luu (nang cap) > mac dinh.
if ($Mode -eq '') { $Mode = Get-EnvValue 'AZ_BOT_MODE' }
if ($Mode -ne 'local') { $Mode = 'prod' }
if ($Autostart -lt 0) { $Autostart = $(if ((Get-EnvValue 'AUTOSTART') -eq 'false') { 0 } else { 1 }) }
if ($Port -le 0) { $Port = [int]('0' + (Get-EnvValue 'UI_PORT')) }
if ($Port -lt 1024 -or $Port -gt 65535) { $Port = 47890 }

# ---- Cong giao dien: tim cong ranh (agent cu da duoc dung truoc khi cai nen cong cua no da ranh) ----
function Test-PortFree([int]$p) {
  try { $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p); $l.Start(); $l.Stop(); return $true } catch { return $false }
}
$chosen = 0
for ($p = $Port; $p -lt $Port + 50 -and $p -le 65535; $p++) { if (Test-PortFree $p) { $chosen = $p; break } }
if ($chosen -eq 0) { throw "Khong tim duoc cong ranh trong khoang $Port-$($Port + 49)" }
if ($chosen -ne $Port) { Write-Host "Cong $Port dang bi chuong trinh khac dung, giao dien dung cong $chosen." }

Set-EnvValue 'AZ_BOT_MODE' $Mode
Set-EnvValue 'AUTOSTART' $(if ($Autostart) { 'true' } else { 'false' })
Set-EnvValue 'UI_PORT' "$chosen"
[IO.File]::WriteAllLines($envFile, [string[]]$lines.ToArray(), $utf8)
[IO.File]::WriteAllText((Join-Path $InstallDir 'mode.txt'), $Mode, (New-Object System.Text.ASCIIEncoding))
Remove-Item -LiteralPath (Join-Path $pub 'ui-port.txt') -Force -ErrorAction SilentlyContinue
# Cai / nang cap = muon bot chay: bo co "da tat bang nut nguon" (neu co) de run-agent.cmd khong thoat ngay.
Remove-Item -LiteralPath (Join-Path $pub 'stopped.flag') -Force -ErrorAction SilentlyContinue

# ---- Quyen thu muc ----
$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
# Du lieu co cookie dang nhap Facebook: chi SYSTEM (S-1-5-18) + Administrators (S-1-5-32-544); che do local them chinh nguoi dung
# (agent chay bang token thuong, khong co quyen Administrators). Khong dung /T: tep con tu nhan quyen ke thua.
$grants = @('*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F')
if ($Mode -eq 'local') { $grants += "${me}:(OI)(CI)M" }
& icacls.exe $data /inheritance:r /grant:r $grants /C /Q | Out-Null
# Thu muc cong giao dien: moi nguoi dung doc (shortcut "Mo giao dien" chay bang tai khoan thuong), agent ghi.
& icacls.exe $pub /grant '*S-1-5-32-545:(OI)(CI)RX' /C /Q | Out-Null
if ($Mode -eq 'local') { & icacls.exe $pub /grant "${me}:(OI)(CI)M" /C /Q | Out-Null }

# ---- Tac vu Windows ----
$desc = 'AZ Bot KPI Fanpage: quet Page Facebook, gui Bao cao KPI Fanpage len AZWorkbase, nhan lenh Quet ngay tu web'
try {
  $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
  if ($Mode -eq 'prod') {
    $action = New-ScheduledTaskAction -Execute $runner -Argument 'prod' -WorkingDirectory $InstallDir
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  } else {
    $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + (Join-Path $InstallDir 'run-hidden.vbs') + '"') -WorkingDirectory $InstallDir
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $me
    $principal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
  }
  $trigger.Enabled = [bool]$Autostart
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $set -Description $desc -Force | Out-Null
  Write-Host "Da dang ky tac vu '$TaskName' (che do $Mode, tu chay khi khoi dong: $([bool]$Autostart))."
} catch {
  Write-Host "Register-ScheduledTask loi ($($_.Exception.Message)), dung schtasks.exe..."
  $ErrorActionPreference = 'Continue'
  if ($Mode -eq 'prod') {
    & schtasks.exe /Create /TN $TaskName /TR "`"$runner`" prod" /SC ONSTART /RU SYSTEM /RL HIGHEST /F | Out-Null
  } else {
    & schtasks.exe /Create /TN $TaskName /TR ("wscript.exe `"" + (Join-Path $InstallDir 'run-hidden.vbs') + "`"") /SC ONLOGON /RU $me /IT /F | Out-Null
  }
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -ne 0) { throw "Khong dang ky duoc tac vu '$TaskName' (schtasks ma $code)" }
  if (-not $Autostart) { try { & (Join-Path $PSScriptRoot 'set-autostart.ps1') -Enable 0 | Out-Null } catch { Write-Host 'Khong tat duoc tu chay (schtasks); tat sau trong giao dien.' } }
  Write-Host "Da dang ky tac vu '$TaskName' bang schtasks.exe."
}
& schtasks.exe /Run /TN $TaskName | Out-Null
Write-Host 'Da bat tac vu. Cho agent khoi dong...'

# ---- Kiem tra ----
$portFile = Join-Path $pub 'ui-port.txt'
$up = $false
for ($i = 0; $i -lt 30 -and -not $up; $i++) { Start-Sleep -Seconds 2; if (Test-Path -LiteralPath $portFile) { $up = $true } }
if ($up) {
  $ui = (Get-Content -LiteralPath $portFile -TotalCount 1).Trim()
  Write-Host "OK: agent dang chay. Giao dien quan ly: http://127.0.0.1:$ui/"
} else {
  Write-Host "CANH BAO: chua thay agent mo giao dien sau 60 giay. Xem $data\logs\agent-error.log"
}
$env:NODE_SKIP_PLATFORM_CHECK = '1'
$env:AZ_BOT_DATA = $data
$env:AZ_BOT_ENV_FILE = $envFile
$env:AZ_BOT_PUBLIC = $pub
$env:AZ_BOT_MODE = $Mode
if ($Mode -eq 'prod') { $env:AZ_BOT_SERVICE = '1' }
Write-Host '---- Ket qua kiem tra ----'
$ErrorActionPreference = 'Continue'
& $node (Join-Path $InstallDir 'src\check.mjs') 2>&1 | ForEach-Object { Write-Host $_ }
Write-Host '--------------------------'
exit 0
