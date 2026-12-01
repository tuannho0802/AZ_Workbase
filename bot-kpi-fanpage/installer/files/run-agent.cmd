@echo off
rem AZ Bot KPI Fanpage - vong lap giam sat agent. Tac vu Windows "AZ Bot KPI Fanpage" chay file nay.
rem   run-agent.cmd prod   VPS: tai khoan SYSTEM, chay luc khoi dong may, trinh duyet chay an
rem   run-agent.cmd local  May ca nhan de thu: tai khoan dang dang nhap, hien cua so trinh duyet
rem Agent thoat thi tu bat lai (thoat binh thuong: 3 giay, loi: 30 giay).
rem NGOAI TRU khi da TAT bang nut nguon (co file stopped.flag): thoat han, khong bat lai (ke ca khi khoi dong may)
rem cho toi khi bat lai bang Start Menu > AZ Bot KPI Fanpage > Bat bot (xoa co + chay tac vu).
set "NODE_SKIP_PLATFORM_CHECK=1"
set "AZ_BOT_MODE=%~1"
if "%AZ_BOT_MODE%"=="" set "AZ_BOT_MODE=prod"
set "AZ_BOT_SERVICE="
if /i "%AZ_BOT_MODE%"=="prod" set "AZ_BOT_SERVICE=1"
set "AZ_BOT_DATA=%ProgramData%\AZBotKpiFanpage"
set "AZ_BOT_ENV_FILE=%ProgramData%\AZBotKpiFanpage\bot.env"
set "AZ_BOT_PUBLIC=%ProgramData%\AZBotKpiFanpage-ui"
cd /d "%~dp0"
if not exist "%AZ_BOT_DATA%\logs" mkdir "%AZ_BOT_DATA%\logs"
set "STOP_FLAG=%AZ_BOT_PUBLIC%\stopped.flag"
:loop
if exist "%STOP_FLAG%" exit /b 0
"%~dp0node.exe" "%~dp0src\agent.mjs" 1>nul 2>>"%AZ_BOT_DATA%\logs\agent-error.log"
if exist "%STOP_FLAG%" exit /b 0
if errorlevel 1 (ping -n 31 127.0.0.1 >nul) else (ping -n 4 127.0.0.1 >nul)
goto loop
