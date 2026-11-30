; Bo cai AZ Bot KPI Fanpage cho VPS Windows (Windows Server 2012 R2 tro len, Windows 8.1 / 10 / 11).
; Mot file .exe gom: node.exe + code bot + thu vien + trinh duyet Chromium (khong can cai Node, Git hay Chrome tren VPS).
;   - Windows 10 / Server 2016 tro len: Chromium moi (Playwright hien tai)            -> {app}\browsers
;   - Windows 8.1 / Server 2012 R2: Chromium 109 (ban cuoi chay duoc) + playwright 1.29 -> {app}\browsers-legacy
; Hoi 2 thu luc cai: dia chi API backend + ma bi mat bot (giong FANPAGE_KPI_BOT_SECRET tren Vercel). Nang cap thi tu dien lai gia tri cu.
; Cai xong: tac vu "AZ Bot KPI Fanpage" chay bang SYSTEM luc khoi dong may (khong can dang nhap RDP), tu bat lai khi loi.
; Viec con lai DUY NHAT: dang nhap Facebook 1 lan (o tick san o trang cuoi, hoac Start Menu > AZ Bot KPI Fanpage > Dang nhap Facebook).
;
; Build (CI .github/workflows/release-bot.yml lam het):
;   cd bot-kpi-fanpage && node scripts/pack.mjs          (tao release\az-bot-kpi-fanpage, chay TREN WINDOWS)
;   ISCC /DMyAppVersion=1.2.0 installer\az-bot-kpi.iss   (ra release\AZBotKpiFanpage-Setup.exe)
; Cai im lang (script/CI):
;   AZBotKpiFanpage-Setup.exe /VERYSILENT /SUPPRESSMSGBOXES /APIURL=https://<backend>/api /SECRET=<ma bi mat>
; Du lieu (bot.env, phien dang nhap Facebook, log) o C:\ProgramData\AZBotKpiFanpage: go cai dat / nang cap KHONG xoa.

#ifndef MyAppVersion
  #define MyAppVersion "1.2.0"
#endif
#define MyAppName "AZ Bot KPI Fanpage"
#define Pkg "..\release\az-bot-kpi-fanpage"
#define TaskName "AZ Bot KPI Fanpage"

[Setup]
AppId={{6E2B8F4C-3A71-4D9E-9C55-2F8A1B7D4E60}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=AZWorkbase
DefaultDirName={commonpf}\AZBotKpiFanpage
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
DisableDirPage=yes
DisableReadyPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; 6.3 = Windows 8.1 / Server 2012 R2
MinVersion=6.3
OutputDir=..\release
OutputBaseFilename=AZBotKpiFanpage-Setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#MyAppName}
VersionInfoVersion={#MyAppVersion}
CloseApplications=no
RestartApplications=no
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[InstallDelete]
; Nang cap sach: bo code/thu vien/trinh duyet cu (du lieu o ProgramData khong bi dong toi).
Type: filesandordirs; Name: "{app}\src"
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\browsers"
Type: filesandordirs; Name: "{app}\browsers-legacy"

[Files]
Source: "{#Pkg}\*"; Excludes: "\browsers\*,\browsers-legacy\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Pkg}\browsers\*"; DestDir: "{app}\browsers"; Check: IsModernWindows; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Pkg}\browsers-legacy\*"; DestDir: "{app}\browsers-legacy"; Check: IsLegacyWindows; Flags: ignoreversion recursesubdirs createallsubdirs
; Dung ban dang chay TRUOC khi chep de (PrepareToInstall).
Source: "{#Pkg}\scripts\stop.ps1"; Flags: dontcopy

[Icons]
Name: "{group}\Dang nhap Facebook"; Filename: "{app}\dang-nhap-facebook.cmd"; WorkingDir: "{app}"
Name: "{group}\Kiem tra ket noi"; Filename: "{app}\kiem-tra.cmd"; WorkingDir: "{app}"
Name: "{group}\Sua cau hinh (dia chi backend, ma bi mat)"; Filename: "{app}\sua-cau-hinh.cmd"; WorkingDir: "{app}"
Name: "{group}\Xem log"; Filename: "{win}\explorer.exe"; Parameters: """{commonappdata}\AZBotKpiFanpage\logs"""
Name: "{group}\Go cai dat"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\dang-nhap-facebook.cmd"; Description: "Dang nhap Facebook ngay (bat buoc 1 lan de bot quet duoc)"; Flags: postinstall shellexec skipifsilent nowait

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\uninstall.ps1"" -InstallDir ""{app}"""; Flags: runhidden waituntilterminated; RunOnceId: "RemoveTask"

[Code]
var
  ConfigPage: TInputQueryWizardPage;
  InstallFailed: Boolean;

{ Windows truoc 10 (8.1 / Server 2012 R2): Chromium moi khong chay -> cai Chromium 109. }
function IsLegacyWindows: Boolean;
var
  V: TWindowsVersion;
begin
  GetWindowsVersionEx(V);
  Result := V.Major < 10;
end;

function IsModernWindows: Boolean;
begin
  Result := not IsLegacyWindows;
end;

{ Doc KEY=... trong bot.env da co (nang cap: dien lai gia tri cu). }
function ReadEnvValue(const Key: String): String;
var
  Lines: TArrayOfString;
  I: Integer;
  P, L: String;
begin
  Result := '';
  if not LoadStringsFromFile(ExpandConstant('{commonappdata}\AZBotKpiFanpage\bot.env'), Lines) then Exit;
  P := Key + '=';
  for I := 0 to GetArrayLength(Lines) - 1 do
  begin
    L := Trim(Lines[I]);
    if Pos(P, L) = 1 then
    begin
      Result := Trim(Copy(L, Length(P) + 1, Length(L)));
      Exit;
    end;
  end;
end;

{ Bo khoang trang, xuong dong, dau nhay (dan tu chat hay dinh). }
function Clean(const S: String): String;
var
  I: Integer;
  C: String;
begin
  Result := '';
  for I := 1 to Length(S) do
  begin
    C := Copy(S, I, 1);
    if (C <> ' ') and (C <> #9) and (C <> #13) and (C <> #10) and (C <> '"') and (C <> '''') then Result := Result + C;
  end;
end;

function SetEnvironmentVariableW(Name, Value: String): Boolean; external 'SetEnvironmentVariableW@kernel32.dll stdcall';

procedure InitializeWizard;
var
  Url, Secret: String;
begin
  { Windows 8.1 / Server 2012 R2: Node 22 can bo qua kiem tra nen tang. }
  SetEnvironmentVariableW('NODE_SKIP_PLATFORM_CHECK', '1');

  ConfigPage := CreateInputQueryPage(wpWelcome,
    'Ket noi voi web AZWorkbase',
    'Bot gui so lieu va nhan lenh "Quet ngay" qua API cua BACKEND.',
    'Dia chi API: domain cua project BACKEND tren Vercel + /api (vi du https://<backend>.vercel.app/api), KHONG phai domain trang web. ' +
    'Ma bi mat: giong het bien FANPAGE_KPI_BOT_SECRET dat o Vercel (project backend). Doi sau nay: Start Menu > AZ Bot KPI Fanpage > Sua cau hinh.');
  ConfigPage.Add('Dia chi API backend (AZ_API_URL):', False);
  ConfigPage.Add('Ma bi mat bot (FANPAGE_KPI_BOT_SECRET):', True);

  Url := Clean(ExpandConstant('{param:APIURL|}'));
  if Url = '' then Url := ReadEnvValue('AZ_API_URL');
  Secret := Clean(ExpandConstant('{param:SECRET|}'));
  if Secret = '' then Secret := ReadEnvValue('FANPAGE_KPI_BOT_SECRET');
  ConfigPage.Values[0] := Url;
  ConfigPage.Values[1] := Secret;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Url: String;
begin
  Result := True;
  if CurPageID = ConfigPage.ID then
  begin
    Url := Clean(ConfigPage.Values[0]);
    if (Pos('http://', Lowercase(Url)) <> 1) and (Pos('https://', Lowercase(Url)) <> 1) then
    begin
      MsgBox('Dia chi API phai bat dau bang https:// (vi du https://<backend>.vercel.app/api).', mbError, MB_OK);
      Result := False;
    end
    else if Length(Clean(ConfigPage.Values[1])) < 8 then
    begin
      MsgBox('Nhap ma bi mat bot (giong FANPAGE_KPI_BOT_SECRET tren Vercel).', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

{ Dung bot dang chay truoc khi chep de (node.exe/chrome.exe dang mo se khoa file). }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  RC: Integer;
begin
  Result := '';
  if DirExists(ExpandConstant('{app}')) then
  begin
    ExtractTemporaryFile('stop.ps1');
    Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{tmp}\stop.ps1') + '" -InstallDir "' +
      ExpandConstant('{app}') + '"', '', SW_HIDE, ewWaitUntilTerminated, RC);
  end;
end;

{ 10 dong cuoi cua log de hien ngay trong hop thoai loi. }
function LogTail(const F: String): String;
var
  L: TArrayOfString;
  I, S: Integer;
begin
  Result := '';
  if not LoadStringsFromFile(F, L) then Exit;
  S := GetArrayLength(L) - 10;
  if S < 0 then S := 0;
  for I := S to GetArrayLength(L) - 1 do
    if Trim(L[I]) <> '' then Result := Result + L[I] + #13#10;
end;

procedure RunInstallScript;
var
  RC: Integer;
  EnvIn, LogFile, Args: String;
begin
  ForceDirectories(ExpandConstant('{commonappdata}\AZBotKpiFanpage\logs'));
  LogFile := ExpandConstant('{commonappdata}\AZBotKpiFanpage\logs\install.log');
  { Gia tri moi ghi ra file tam (khong truyen ma bi mat tren dong lenh); install.ps1 gop vao bot.env roi xoa file nay. }
  EnvIn := ExpandConstant('{tmp}\bot.env.in');
  SaveStringToFile(EnvIn, 'AZ_API_URL=' + Clean(ConfigPage.Values[0]) + #13#10 +
    'FANPAGE_KPI_BOT_SECRET=' + Clean(ConfigPage.Values[1]) + #13#10, False);
  Args := '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\scripts\install.ps1') + '" -InstallDir "' +
    ExpandConstant('{app}') + '" -EnvIn "' + EnvIn + '"';
  WizardForm.StatusLabel.Caption := 'Dang dang ky tac vu chay nen va kiem tra ket noi (toi da 1-2 phut)...';
  RC := 1;
  Exec(ExpandConstant('{cmd}'), '/S /C ""powershell.exe" ' + Args + ' > "' + LogFile + '" 2>&1"', ExpandConstant('{app}'),
    SW_HIDE, ewWaitUntilTerminated, RC);
  DeleteFile(EnvIn);
  InstallFailed := RC <> 0;
  if RC <> 0 then
    SuppressibleMsgBox('Cai khong thanh cong (ma ' + IntToStr(RC) + '). Xem chi tiet: ' + LogFile + #13#10#13#10 + LogTail(LogFile),
      mbError, MB_OK, IDOK);
end;

{ Cai im lang (CI/script): buoc dang ky tac vu loi thi bo cai thoat ma 1 de ben goi biet. }
function GetCustomSetupExitCode: Integer;
begin
  if InstallFailed then Result := 1 else Result := 0;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then RunInstallScript;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpWelcome then
    WizardForm.WelcomeLabel2.Caption :=
      'Bo cai se cai bot quet Page Facebook cho Bao cao KPI Fanpage cua AZWorkbase va cho bot chay nen 24/7 tren may nay ' +
      '(tu khoi dong cung may, khong can dang nhap RDP).' + #13#10#13#10 +
      'Ban can: dia chi API backend + ma bi mat bot (lay tu nguoi quan tri web). Cai xong, dang nhap Facebook 1 lan la xong.';
  if (CurPageID = wpFinished) and (not WizardSilent) then
    WizardForm.FinishedLabel.Caption :=
      'Bot da chay nen va tu khoi dong cung may.' + #13#10#13#10 +
      'VIEC CUOI: de nguyen o "Dang nhap Facebook ngay" roi bam Finish. Cua so trinh duyet mo ra, dang nhap tai khoan Facebook ' +
      'theo doi cac Page (ca buoc xac minh neu co). Dang nhap xong bot tu luu va dong cua so.' + #13#10#13#10 +
      'Sau do mo web AZWorkbase > Bao cao KPI Fanpage: the "Bot quet Facebook" hien Online, bam "Quet ngay" de thu.' + #13#10#13#10 +
      'Start Menu > AZ Bot KPI Fanpage: Dang nhap Facebook, Kiem tra ket noi, Sua cau hinh, Xem log.' + #13#10 +
      'Log cai dat: C:\ProgramData\AZBotKpiFanpage\logs\install.log';
end;
