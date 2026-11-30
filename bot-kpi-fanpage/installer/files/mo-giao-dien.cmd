@echo off
rem Mo giao dien quan ly AZ Bot KPI Fanpage trong trinh duyet (cong that doc tu ui-port.txt, agent tu chon cong neu trung).
set "PF=%ProgramData%\AZBotKpiFanpage-ui\ui-port.txt"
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
