@echo off
REM ===== Bot KPI Fanpage - CHAY 1 CLICK (bam dup file nay) =====
REM Tu lam het: cai thu vien -> tai Chromium -> tao .env -> dang nhap Facebook (lan dau) -> kiem tra ket noi web -> chay agent.
REM Agent chay nen: web hien "Bot: Online", Admin bam "Quet ngay" tren trang Bao cao KPI Fanpage la bot quet,
REM va tu quet bu cac ngay KPI con thieu sau 9:00 moi ngay. Dong cua so nay = dung bot.
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Bot KPI Fanpage - AZWorkbase

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Node.js. Tai ban LTS tai https://nodejs.org roi chay lai file nay.
  pause
  exit /b 1
)

if not exist node_modules (
  echo === Cai thu vien lan dau ^(1-2 phut^) ===
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :fail
)

node -e "const{chromium}=require('playwright');process.exit(process.env.BROWSER_PATH||require('fs').existsSync(chromium.executablePath())?0:1)" 2>nul
if errorlevel 1 (
  echo === Tai trinh duyet Chromium cho bot ^(lan dau^) ===
  call npm run setup
  if errorlevel 1 goto :fail
)

if not exist .env (
  copy /y .env.example .env >nul
  echo.
  echo === Lan dau: dien AZ_API_URL ^(domain BACKEND + /api^) va FANPAGE_KPI_BOT_SECRET vao file .env ===
  echo     Notepad se mo ra. Luu lai roi DONG Notepad de tiep tuc.
  notepad .env
)

if not exist data\fb-session.json if not exist profile (
  echo.
  echo === Lan dau: dang nhap tai khoan Facebook theo doi cac Page trong cua so vua mo, xong thi DONG cua so do ===
  call npm run login
)

echo.
call npm run check
if errorlevel 1 (
  echo Sua cac loi o tren ^(thuong la file .env^) roi chay lai file nay.
  pause
  exit /b 1
)

echo === Bot dang chay. De cua so nay mo. Dong cua so = dung bot. ===
call npm run agent
pause
exit /b 0

:fail
echo [LOI] Co buoc bi loi, xem thong bao o tren.
pause
exit /b 1
