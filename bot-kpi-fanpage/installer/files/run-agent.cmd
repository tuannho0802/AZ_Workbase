@echo off
rem AZ Bot KPI Fanpage - vong lap giam sat agent. Tac vu "AZ Bot KPI Fanpage" (SYSTEM, khoi dong cung may) chay file nay.
rem Agent thoat (loi, thieu cau hinh...) thi 30 giay sau tu bat lai.
set "NODE_SKIP_PLATFORM_CHECK=1"
set "AZ_BOT_SERVICE=1"
set "AZ_BOT_DATA=%ProgramData%\AZBotKpiFanpage"
set "AZ_BOT_ENV_FILE=%ProgramData%\AZBotKpiFanpage\bot.env"
cd /d "%~dp0"
if not exist "%AZ_BOT_DATA%\logs" mkdir "%AZ_BOT_DATA%\logs"
:loop
"%~dp0node.exe" "%~dp0src\agent.mjs" 1>nul 2>>"%AZ_BOT_DATA%\logs\agent-error.log"
ping -n 31 127.0.0.1 >nul
goto loop
