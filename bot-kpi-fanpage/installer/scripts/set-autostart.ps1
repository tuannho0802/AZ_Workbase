<#
  Bat/tat "tu chay lai khi may khoi dong / bat lai" = bat/tat trigger cua tac vu "AZ Bot KPI Fanpage".
  Tac vu van con va dang chay thi van chay tiep; chi la lan khoi dong (prod) / dang nhap Windows (local) sau khong tu bat nua.
  Giao dien bot goi script nay; ghi lai lua chon vao bot.env (AUTOSTART) de nang cap bo cai giu nguyen.
  Dung (Administrator hoac SYSTEM): .\set-autostart.ps1 -Enable 1|0
#>
param([int]$Enable = 1, [string]$Mode = '')
$ErrorActionPreference = 'Stop'
$TaskName = 'AZ Bot KPI Fanpage'
$t = Get-ScheduledTask -TaskName $TaskName
$tr = @($t.Triggers)
if ($tr.Count -eq 0) { throw 'Tac vu khong co trigger nao' }
foreach ($x in $tr) { $x.Enabled = [bool]$Enable }
Set-ScheduledTask -TaskName $TaskName -Trigger $tr | Out-Null
$envFile = Join-Path $env:ProgramData 'AZBotKpiFanpage\bot.env'
if (Test-Path -LiteralPath $envFile) {
  $lines = [System.Collections.ArrayList]@([IO.File]::ReadAllLines($envFile))
  $v = if ($Enable) { 'true' } else { 'false' }
  $done = $false
  for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match '^\s*AUTOSTART\s*=') { $lines[$i] = "AUTOSTART=$v"; $done = $true } }
  if (-not $done) { [void]$lines.Add("AUTOSTART=$v") }
  [IO.File]::WriteAllLines($envFile, [string[]]$lines.ToArray(), (New-Object System.Text.UTF8Encoding($false)))
}
Write-Host "AUTOSTART=$Enable"
exit 0
