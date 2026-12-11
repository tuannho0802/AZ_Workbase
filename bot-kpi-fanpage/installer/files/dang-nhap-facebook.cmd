@echo off
rem Dang nhap Facebook cho bot (chay qua RDP tren chinh VPS). Bot luu phien vao C:\ProgramData\AZBotKpiFanpage\fb-session.json
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
rem Windows cu (Server 2012 R2, ver 6.x) + chcp 65001 -> loi "write EIO" lam sap cua so: chi doi trang ma o Windows moi.
ver | findstr /c:"Version 6." >nul || chcp 65001 >nul
title Dang nhap Facebook - AZ Bot KPI Fanpage
set "NODE_SKIP_PLATFORM_CHECK=1"
set "AZ_BOT_DATA=%ProgramData%\AZBotKpiFanpage"
set "AZ_BOT_ENV_FILE=%ProgramData%\AZBotKpiFanpage\bot.env"
set "AZ_BOT_PUBLIC=%ProgramData%\AZBotKpiFanpage-ui"
cd /d "%~dp0"
"%~dp0node.exe" "%~dp0src\login.mjs"
echo.
pause
