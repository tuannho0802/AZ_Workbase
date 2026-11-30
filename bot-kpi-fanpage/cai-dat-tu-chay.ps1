# KHUYÊN DÙNG BỘ CÀI AZBotKpiFanpage-Setup.exe cho VPS (chạy bằng SYSTEM, không cần đăng nhập, Server 2012 R2 vẫn chạy). File này chỉ cho máy cá nhân.
# Đăng ký bot tự chạy trên Windows: mỗi khi bạn đăng nhập máy sẽ bật AGENT chạy nền (npm run agent).
# Agent: báo "Online" lên web, nhận lệnh "Quét ngay" từ trang Báo cáo KPI Fanpage, tự quét bù các ngày KPI còn thiếu sau 9:00.
# Agent tự biết ngày nào đã gửi nên không bao giờ gửi trùng. Bị lỗi/tắt ngang thì Windows tự bật lại (tối đa 3 lần).
# Cách chạy: chuột phải file này > "Run with PowerShell".  Gỡ: Unregister-ScheduledTask -TaskName "AZ Bot KPI Fanpage"
# Trước đó nên chạy chay-bot.cmd 1 lần để cài đặt + đăng nhập Facebook + kiểm tra kết nối.
$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$npm = (Get-Command npm.cmd).Source
New-Item -ItemType Directory -Force -Path (Join-Path $dir "data") | Out-Null
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$npm`" run agent >> data\bot-console.log 2>&1" -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
# ExecutionTimeLimit 0 = không giới hạn (agent chạy suốt). Lỗi thì 1 phút sau tự chạy lại.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "AZ Bot KPI Fanpage" -Action $action -Trigger $trigger -Settings $settings -Description "Agent quét Page Facebook và gửi Báo cáo KPI Fanpage lên AZWorkbase (nhận lệnh Quét ngay từ web)" -Force | Out-Null
Start-ScheduledTask -TaskName "AZ Bot KPI Fanpage"
Write-Host "Đã cài và bật agent: bot chạy nền ngay bây giờ và mỗi khi bạn đăng nhập máy." -ForegroundColor Green
Write-Host "Nhật ký: $dir\data\bot-console.log và $dir\data\logs\" -ForegroundColor Green
