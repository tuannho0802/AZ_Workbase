@echo off
rem Kiem tra cau hinh, ket noi backend, trinh duyet va dang nhap Facebook (mo Facebook an de thu).
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
rem Windows cu (Server 2012 R2, ver 6.x) + chcp 65001 -> loi "write EIO" lam sap cua so: chi doi trang ma o Windows moi.
ver | findstr /c:"Version 6." >nul || chcp 65001 >nul
title Kiem tra - AZ Bot KPI Fanpage
set "NODE_SKIP_PLATFORM_CHECK=1"
set "AZ_BOT_DATA=%ProgramData%\AZBotKpiFanpage"
set "AZ_BOT_ENV_FILE=%ProgramData%\AZBotKpiFanpage\bot.env"
set "AZ_BOT_PUBLIC=%ProgramData%\AZBotKpiFanpage-ui"
set "AZ_BOT_MODE=prod"
if exist "%~dp0mode.txt" set /p AZ_BOT_MODE=<"%~dp0mode.txt"
if /i "%AZ_BOT_MODE%"=="prod" set "AZ_BOT_SERVICE=1"
cd /d "%~dp0"
"%~dp0node.exe" "%~dp0src\check.mjs" --fb
echo.
schtasks /Query /TN "AZ Bot KPI Fanpage" /FO LIST | findstr /I "Status Trang"
echo.
pause
