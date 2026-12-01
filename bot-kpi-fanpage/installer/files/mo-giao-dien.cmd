@echo off
rem Mo giao dien quan ly AZ Bot KPI Fanpage trong trinh duyet (cong that doc tu ui-port.txt, agent tu chon cong neu trung).
set "PF=%ProgramData%\AZBotKpiFanpage-ui\ui-port.txt"
if exist "%ProgramData%\AZBotKpiFanpage-ui\stopped.flag" goto stopped
set /a N=0
:wait
if exist "%PF%" goto open
set /a N+=1
if %N% GEQ 30 goto fail
ping -n 2 127.0.0.1 >nul
goto wait
:open
set /p PORT=<"%PF%"
start "" "http://127.0.0.1:%PORT%/"
exit /b 0
:fail
echo Bot chua chay (khong thay %PF%). Kiem tra: Start Menu ^> AZ Bot KPI Fanpage ^> Kiem tra ket noi
if /i not "%~1"=="quiet" pause
exit /b 1
:stopped
if /i "%~1"=="quiet" exit /b 1
echo Bot dang TAT (da tat bang nut nguon nen khong tu chay lai).
choice /C YN /M "Bat bot ngay bay gio"
if errorlevel 2 exit /b 1
call "%~dp0bat-bot.cmd"
exit /b 0
