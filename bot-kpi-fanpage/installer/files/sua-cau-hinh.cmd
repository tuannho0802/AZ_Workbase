@echo off
rem Mo file cau hinh bot.env bang Notepad. Dong Notepad xong, bot tu khoi dong lai voi cau hinh moi.
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
title Sua cau hinh - AZ Bot KPI Fanpage
echo Dang mo bot.env. Sua xong: Luu (Ctrl+S) roi DONG Notepad.
notepad "%ProgramData%\AZBotKpiFanpage\bot.env"
echo Dang khoi dong lai bot...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop.ps1" -InstallDir "%~dp0."
schtasks /Run /TN "AZ Bot KPI Fanpage" >nul
echo Xong. Kiem tra lai: Start Menu ^> AZ Bot KPI Fanpage ^> Kiem tra ket noi
timeout /t 5 >nul
