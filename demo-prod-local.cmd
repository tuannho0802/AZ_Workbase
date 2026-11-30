@echo off
REM ===== AZWorkbase - DEMO PROD TREN MAY LOCAL (1 click) =====
REM Build ban production cua backend + frontend (giong code chay tren Vercel), chay migration,
REM bat 3 cua so: Backend :3001, Frontend :3000, Bot KPI Fanpage (agent) -> mo trang Bao cao KPI Fanpage.
REM Yeu cau: Node.js 20+, MySQL local dang chay, backend\.env.development da dien DB_* va FANPAGE_KPI_BOT_SECRET.
REM Them tham so "nobuild" de bo qua buoc build (chay lai nhanh): demo-prod-local.cmd nobuild
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title AZWorkbase - Demo prod local

where node >nul 2>nul || (echo [LOI] Chua cai Node.js ^(https://nodejs.org^). & pause & exit /b 1)

if not exist backend\.env.development (
  copy /y backend\.env.development.example backend\.env.development >nul
  echo [!!] Vua tao backend\.env.development tu file mau. Dien DB_* va FANPAGE_KPI_BOT_SECRET roi chay lai.
  notepad backend\.env.development
  exit /b 1
)

REM Lay FANPAGE_KPI_BOT_SECRET tu backend\.env.development
set "SECRET="
for /f "usebackq tokens=1,* delims==" %%a in ("backend\.env.development") do (
  if /i "%%a"=="FANPAGE_KPI_BOT_SECRET" set "SECRET=%%b"
)
if "!SECRET!"=="" (
  echo [LOI] backend\.env.development chua co FANPAGE_KPI_BOT_SECRET. Dien 1 chuoi ngau nhien ^>= 20 ky tu roi chay lai.
  notepad backend\.env.development
  exit /b 1
)

REM ---------- Backend ----------
pushd backend
if not exist node_modules (echo === Backend: cai thu vien === & call npm ci --no-audit --no-fund || goto :fail)
if /i not "%~1"=="nobuild" (echo === Backend: build === & call npm run build || goto :fail)
echo === Backend: chay migration ^(tao bang con thieu^) ===
call npm run migration:run || goto :fail
start "AZ Backend :3001" cmd /k "npm run start:prod"
popd

REM ---------- Frontend ----------
pushd frontend
if not exist .env.local (echo NEXT_PUBLIC_API_URL=http://localhost:3001/api> .env.local)
if not exist node_modules (echo === Frontend: cai thu vien === & call npm ci --no-audit --no-fund || goto :fail)
if /i not "%~1"=="nobuild" (echo === Frontend: build ban production ^(vai phut^) === & call npm run build || goto :fail)
start "AZ Frontend :3000" cmd /k "npm run start"
popd

REM ---------- Bot ----------
if not exist bot-kpi-fanpage\.env (
  copy /y bot-kpi-fanpage\.env.example bot-kpi-fanpage\.env >nul
  powershell -NoProfile -Command "(Get-Content 'bot-kpi-fanpage\.env') -replace '^AZ_API_URL=.*','AZ_API_URL=http://localhost:3001/api' -replace '^FANPAGE_KPI_BOT_SECRET=.*','FANPAGE_KPI_BOT_SECRET=!SECRET!' | Set-Content -Encoding UTF8 'bot-kpi-fanpage\.env'"
  echo [OK] Da tao bot-kpi-fanpage\.env tro vao backend local, secret lay tu backend\.env.development
)

echo === Cho backend khoi dong... ===
set /a tries=0
:waitbe
set /a tries+=1
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://localhost:3001/api/keep-alive | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  if !tries! GEQ 40 (echo [LOI] Backend chua len sau 2 phut, xem cua so "AZ Backend". & goto :fail)
  timeout /t 3 /nobreak >nul
  goto :waitbe
)
echo [OK] Backend da chay.

start "AZ Bot KPI Fanpage" cmd /c "bot-kpi-fanpage\chay-bot.cmd"
timeout /t 8 /nobreak >nul
start "" http://localhost:3000/bao-cao-kpi-fanpage

echo.
echo ================================================================
echo  Demo prod local dang chay:
echo    Web      : http://localhost:3000  ^(dang nhap tai khoan Admin^)
echo    API      : http://localhost:3001/api   Swagger: /api/docs
echo    Bot      : cua so "AZ Bot KPI Fanpage" - tren web thay "Bot: Online", bam "Quet ngay"
echo  Dung: dong 3 cua so AZ Backend / AZ Frontend / AZ Bot.
echo ================================================================
pause
exit /b 0

:fail
echo [LOI] Co buoc bi loi, xem thong bao o tren.
pause
exit /b 1
