@echo off
rem TAT han AZ Bot KPI Fanpage (giong nut nguon trong giao dien): bot KHONG tu chay lai, ke ca khi khoi dong may,
rem cho toi khi bat lai bang Start Menu > AZ Bot KPI Fanpage > Bat bot.
rem 1) Nho giao dien cua bot tu tat (bao web "Da tat"), 2) dung han tien trinh con sot (can quyen Administrator).
net session >nul 2>&1
if errorlevel 1 (
  powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b 0
)
set "PUB=%ProgramData%\AZBotKpiFanpage-ui"
if not exist "%PUB%" mkdir "%PUB%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$f = Join-Path $env:ProgramData 'AZBotKpiFanpage-ui\ui-port.txt'; if (Test-Path $f) { $p = (Get-Content $f -TotalCount 1).Trim(); try { Invoke-RestMethod ('http://127.0.0.1:' + $p + '/api/power-off') -Method Post -Headers @{ 'x-az-bot' = '1' } -ContentType 'application/json' -Body '{\"force\":true}' -TimeoutSec 20 | Out-Null } catch { } }"
echo {"by":"shortcut Tat bot"}> "%PUB%\stopped.flag"
ping -n 4 127.0.0.1 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop.ps1" -InstallDir "%~dp0."
echo Da TAT bot. Bat lai: Start Menu ^> AZ Bot KPI Fanpage ^> Bat bot
pause
exit /b 0
