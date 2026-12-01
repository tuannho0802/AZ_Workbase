@echo off
rem BAT lai AZ Bot KPI Fanpage sau khi da TAT bang nut nguon: xoa co stopped.flag roi chay tac vu Windows.
rem Tac vu chay bang SYSTEM (VPS) nen can quyen Administrator -> tu xin quyen (UAC).
rem   bat-bot.cmd        bat lai + mo giao dien quan ly
rem   bat-bot.cmd quiet  chi bat lai, khong mo giao dien, khong dung cho bam phim (dung cho script / CI)
set "QUIET="
if /i "%~1"=="quiet" set "QUIET=1"
net session >nul 2>&1
if errorlevel 1 (
  if defined QUIET (
    powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList 'quiet' -Verb RunAs"
  ) else (
    powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  )
  exit /b 0
)
del /f /q "%ProgramData%\AZBotKpiFanpage-ui\stopped.flag" >nul 2>&1
schtasks.exe /Run /TN "AZ Bot KPI Fanpage" >nul
if errorlevel 1 (
  echo Khong chay duoc tac vu "AZ Bot KPI Fanpage". Hay cai lai bot bang AZBotKpiFanpage-Setup.exe.
  if not defined QUIET pause
  exit /b 1
)
if defined QUIET exit /b 0
echo Da bat bot. Dang mo giao dien quan ly...
call "%~dp0mo-giao-dien.cmd" quiet
exit /b 0
