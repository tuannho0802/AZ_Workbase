# Đăng ký bot tự chạy trên Windows: 1) mỗi khi bạn đăng nhập máy, 2) lúc 9:00 hằng ngày (phòng khi máy để qua đêm).
# Bot tự chờ tới 9:00 và tự biết hôm nay đã gửi chưa, nên chạy 2 lịch cũng không bị gửi trùng.
# Cách chạy: chuột phải file này > "Run with PowerShell".  Gỡ: Unregister-ScheduledTask -TaskName "AZ Bot KPI Fanpage"
$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$npm = (Get-Command npm.cmd).Source
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$npm`" start >> data\bot-console.log 2>&1" -WorkingDirectory $dir
$triggers = @(
  (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME),
  (New-ScheduledTaskTrigger -Daily -At 9:00am)
)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 3)
Register-ScheduledTask -TaskName "AZ Bot KPI Fanpage" -Action $action -Trigger $triggers -Settings $settings -Description "Quét Page Facebook và gửi Báo cáo KPI Fanpage lên AZWorkbase" -Force | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $dir "data") | Out-Null
Write-Host "Đã cài: bot sẽ tự chạy khi bạn đăng nhập máy và lúc 9:00 mỗi ngày." -ForegroundColor Green
