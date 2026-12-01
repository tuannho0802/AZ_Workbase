; Bo cai AZ Bot KPI Fanpage (Windows Server 2012 R2 tro len, Windows 8.1 / 10 / 11).
; Mot file .exe gom: node.exe + code bot + giao dien quan ly + thu vien + trinh duyet Chromium (khong can cai Node, Git hay Chrome).
;   - Windows 10 / Server 2016 tro len: Chromium moi                                   -> {app}\browsers
;   - Windows 8.1 / Server 2012 R2: Chromium 109 (ban cuoi chay duoc) + playwright 1.29 -> {app}\browsers-legacy
;
; Cac trang cua bo cai:
;   1. Che do: Production (VPS, chay bang SYSTEM luc khoi dong may, khong can dang nhap) hoac Local test (may ca nhan, chay khi ban
;      dang nhap Windows, hien cua so trinh duyet de xem bot lam gi) - thu Local truoc roi moi cai Production len VPS.
;   2. Ket noi: dia chi API backend + ma bi mat bot (co nut "Thu ket noi"), toggle "Tu chay lai khi may khoi dong / bat lai"
;      (mac dinh BAT), cong giao dien quan ly (mac dinh 47890; trung cong thi tu lay cong ranh ke tiep).
; Cai xong: giao dien quan ly http://127.0.0.1:<cong> (Start Menu / Desktop "AZ Bot KPI Fanpage") de xem trang thai, doi cau hinh,
; bat/tat tu chay, quet ngay, xem nhat ky. Viec con lai: dang nhap Facebook 1 lan.
;
; Build: CI .github/workflows/release-bot.yml (commit co [release]). Tay: node scripts/pack.mjs && ISCC /DMyAppVersion=x.y.z installer\az-bot-kpi.iss
; Cai im lang: AZBotKpiFanpage-Setup.exe /VERYSILENT /SUPPRESSMSGBOXES /MODE=prod|local /APIURL=https://<backend>/api /SECRET=<ma>
;              [/AUTOSTART=1|0] [/PORT=47890]     (bo trong = giu gia tri da luu khi nang cap)
; Du lieu (bot.env, phien dang nhap Facebook, log) o C:\ProgramData\AZBotKpiFanpage: nang cap / go cai dat KHONG xoa.

#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif
#define MyAppName "AZ Bot KPI Fanpage"
#define Pkg "..\release\az-bot-kpi-fanpage"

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
WizardSizePercent=110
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
Type: filesandordirs; Name: "{app}\ui"
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\browsers"
Type: filesandordirs; Name: "{app}\browsers-legacy"
Type: files; Name: "{app}\sua-cau-hinh.cmd"

[Files]
Source: "{#Pkg}\*"; Excludes: "\browsers,\browsers-legacy"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Pkg}\browsers\*"; DestDir: "{app}\browsers"; Check: IsModernWindows; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Pkg}\browsers-legacy\*"; DestDir: "{app}\browsers-legacy"; Check: IsLegacyWindows; Flags: ignoreversion recursesubdirs createallsubdirs
; Giai nen tam (khong cai) de: dung ban dang chay truoc khi chep de, va nut "Thu ket noi" o trang cau hinh.
Source: "{#Pkg}\scripts\stop.ps1"; Flags: dontcopy
Source: "{#Pkg}\node.exe"; Flags: dontcopy
Source: "{#Pkg}\src\api.mjs"; Flags: dontcopy
Source: "{#Pkg}\scripts\test-connection.mjs"; Flags: dontcopy

[Icons]
Name: "{group}\Mo giao dien quan ly"; Filename: "{app}\mo-giao-dien.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\node.exe"
Name: "{commondesktop}\AZ Bot KPI Fanpage"; Filename: "{app}\mo-giao-dien.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\node.exe"
Name: "{group}\Dang nhap Facebook"; Filename: "{app}\dang-nhap-facebook.cmd"; WorkingDir: "{app}"
Name: "{group}\Kiem tra ket noi"; Filename: "{app}\kiem-tra.cmd"; WorkingDir: "{app}"
Name: "{group}\Bat bot"; Filename: "{app}\bat-bot.cmd"; WorkingDir: "{app}"
Name: "{group}\Tat bot (khong tu chay lai)"; Filename: "{app}\tat-bot.cmd"; WorkingDir: "{app}"
Name: "{group}\Xem log"; Filename: "{win}\explorer.exe"; Parameters: """{commonappdata}\AZBotKpiFanpage\logs"""
Name: "{group}\Go cai dat"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\mo-giao-dien.cmd"; Parameters: "quiet"; Description: "Mo giao dien quan ly bot"; Flags: postinstall shellexec skipifsilent nowait runhidden
Filename: "{app}\dang-nhap-facebook.cmd"; Description: "Dang nhap Facebook ngay (bat buoc 1 lan de bot quet duoc)"; Flags: postinstall shellexec skipifsilent nowait

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\uninstall.ps1"" -InstallDir ""{app}"""; Flags: runhidden waituntilterminated; RunOnceId: "RemoveTask"

[UninstallDelete]
Type: files; Name: "{app}\mode.txt"

[Code]
const
  DEFAULT_PORT = 47890;
  LOCAL_API = 'http://localhost:3001/api';

var
  ModePage: TInputOptionWizardPage;
  CfgPage: TWizardPage;
  UrlEdit, SecretEdit, PortEdit: TNewEdit;
  ShowSecretBox, AutoStartBox: TNewCheckBox;
  TestBtn: TNewButton;
  TestLabel, ModeNote: TNewStaticText;
  InstallFailed, TestFilesReady: Boolean;

function SetEnvironmentVariableW(Name, Value: String): Boolean; external 'SetEnvironmentVariableW@kernel32.dll stdcall';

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

function IsLocalMode: Boolean;
begin
  Result := ModePage.SelectedValueIndex = 1;
end;

function PortValue: Integer;
begin
  Result := StrToIntDef(Clean(PortEdit.Text), DEFAULT_PORT);
end;

function AddText(Page: TWizardPage; Top: Integer; const Caption: String; Bold: Boolean): TNewStaticText;
begin
  Result := TNewStaticText.Create(Page);
  Result.Parent := Page.Surface;
  Result.Top := ScaleY(Top);
  Result.Left := 0;
  Result.AutoSize := False;
  Result.WordWrap := True;
  Result.Width := Page.SurfaceWidth;
  Result.Height := ScaleY(16);
  Result.Caption := Caption;
  if Bold then Result.Font.Style := [fsBold];
end;

function AddEdit(Page: TWizardPage; Top, Width: Integer): TNewEdit;
begin
  Result := TNewEdit.Create(Page);
  Result.Parent := Page.Surface;
  Result.Top := ScaleY(Top);
  Result.Left := 0;
  Result.Width := Width;
end;

procedure ShowSecretClick(Sender: TObject);
begin
  if ShowSecretBox.Checked then SecretEdit.PasswordChar := #0 else SecretEdit.PasswordChar := '*';
end;

{ "Thu ket noi": chay node.exe (giai nen tam) + test-connection.mjs; dia chi va ma bi mat truyen qua bien moi truong. }
procedure TestClick(Sender: TObject);
var
  RC: Integer;
  OutFile: String;
  S: AnsiString;
begin
  TestLabel.Caption := 'Dang thu ket noi...';
  TestBtn.Enabled := False;
  try
    if not TestFilesReady then
    begin
      ExtractTemporaryFile('node.exe');
      ExtractTemporaryFile('api.mjs');
      ExtractTemporaryFile('test-connection.mjs');
      TestFilesReady := True;
    end;
    OutFile := ExpandConstant('{tmp}\test-connection.txt');
    DeleteFile(OutFile);
    SetEnvironmentVariableW('AZ_TEST_URL', Clean(UrlEdit.Text));
    SetEnvironmentVariableW('AZ_TEST_SECRET', Clean(SecretEdit.Text));
    Exec(ExpandConstant('{cmd}'), '/S /C ""' + ExpandConstant('{tmp}\node.exe') + '" "' + ExpandConstant('{tmp}\test-connection.mjs') +
      '" > "' + OutFile + '" 2>&1"', ExpandConstant('{tmp}'), SW_HIDE, ewWaitUntilTerminated, RC);
    SetEnvironmentVariableW('AZ_TEST_SECRET', '');
    if LoadStringFromFile(OutFile, S) then TestLabel.Caption := Trim(String(S))
    else TestLabel.Caption := 'Khong chay duoc buoc thu ket noi (ma ' + IntToStr(RC) + ').';
  finally
    TestBtn.Enabled := True;
  end;
end;

procedure InitializeWizard;
var
  M, Url, Secret, Auto, Port: String;
  Y: Integer;
  T: TNewStaticText;
begin
  { Windows 8.1 / Server 2012 R2: Node 22 can bo qua kiem tra nen tang (ca node.exe cua nut "Thu ket noi"). }
  SetEnvironmentVariableW('NODE_SKIP_PLATFORM_CHECK', '1');

  { ---- Trang 1: che do ---- }
  ModePage := CreateInputOptionPage(wpWelcome, 'Che do cai dat', 'Cai len VPS that hay cai thu tren may nay truoc?',
    'Nen cai "Local test" tren may cua ban de thu (xem duoc cua so trinh duyet), on roi moi cai "Production" len VPS.', True, False);
  ModePage.Add('Production - VPS chay 24/7: tai khoan he thong, tu chay khi may khoi dong, khong can ai dang nhap, trinh duyet chay an');
  ModePage.Add('Local test - may ca nhan: chay khi ban dang nhap Windows, hien cua so trinh duyet de xem bot lam gi');
  M := Lowercase(ExpandConstant('{param:MODE|}'));
  if M = '' then M := ReadEnvValue('AZ_BOT_MODE');
  if M = 'local' then ModePage.SelectedValueIndex := 1 else ModePage.SelectedValueIndex := 0;

  { ---- Trang 2: ket noi + tuy chon ---- }
  CfgPage := CreateCustomPage(ModePage.ID, 'Ket noi voi web AZWorkbase',
    'Bot gui so lieu va nhan lenh "Quet ngay" qua API cua BACKEND. Doi lai bat cu luc nao trong giao dien quan ly.');
  Y := 0;
  AddText(CfgPage, Y, 'Dia chi API backend (AZ_API_URL)', True);
  UrlEdit := AddEdit(CfgPage, Y + 18, CfgPage.SurfaceWidth);
  T := AddText(CfgPage, Y + 42, 'Domain cua project BACKEND tren Vercel + /api (khong phai domain trang web). Thu local: ' + LOCAL_API, False);
  T.Font.Color := clGray;

  Y := 66;
  AddText(CfgPage, Y, 'Ma bi mat bot (giong FANPAGE_KPI_BOT_SECRET tren Vercel)', True);
  SecretEdit := AddEdit(CfgPage, Y + 18, CfgPage.SurfaceWidth - ScaleX(70));
  SecretEdit.PasswordChar := '*';
  ShowSecretBox := TNewCheckBox.Create(CfgPage);
  ShowSecretBox.Parent := CfgPage.Surface;
  ShowSecretBox.Top := ScaleY(Y + 20);
  ShowSecretBox.Left := CfgPage.SurfaceWidth - ScaleX(62);
  ShowSecretBox.Width := ScaleX(62);
  ShowSecretBox.Caption := 'Hien';
  ShowSecretBox.OnClick := @ShowSecretClick;

  Y := 112;
  TestBtn := TNewButton.Create(CfgPage);
  TestBtn.Parent := CfgPage.Surface;
  TestBtn.Top := ScaleY(Y);
  TestBtn.Left := 0;
  TestBtn.Width := ScaleX(110);
  TestBtn.Height := ScaleY(24);
  TestBtn.Caption := 'Thu ket noi';
  TestBtn.OnClick := @TestClick;
  TestLabel := AddText(CfgPage, Y + 2, '', False);
  TestLabel.Left := ScaleX(120);
  TestLabel.Width := CfgPage.SurfaceWidth - ScaleX(120);
  TestLabel.Height := ScaleY(32);

  Y := 152;
  AutoStartBox := TNewCheckBox.Create(CfgPage);
  AutoStartBox.Parent := CfgPage.Surface;
  AutoStartBox.Top := ScaleY(Y);
  AutoStartBox.Left := 0;
  AutoStartBox.Width := CfgPage.SurfaceWidth;
  AutoStartBox.Caption := 'Tu chay lai khi may khoi dong / bat lai (khuyen bat cho VPS)';
  ModeNote := AddText(CfgPage, Y + 20, '', False);
  ModeNote.Font.Color := clGray;

  Y := 196;
  T := AddText(CfgPage, Y + 3, 'Cong giao dien quan ly (trung thi tu lay cong ke tiep):', False);
  T.Width := ScaleX(300);
  PortEdit := AddEdit(CfgPage, Y, ScaleX(70));
  PortEdit.Left := ScaleX(305);

  { Gia tri: tham so cai im lang > bot.env da co (nang cap) > mac dinh. }
  Url := Clean(ExpandConstant('{param:APIURL|}'));
  if Url = '' then Url := ReadEnvValue('AZ_API_URL');
  Secret := Clean(ExpandConstant('{param:SECRET|}'));
  if Secret = '' then Secret := ReadEnvValue('FANPAGE_KPI_BOT_SECRET');
  Auto := ExpandConstant('{param:AUTOSTART|}');
  if Auto = '' then Auto := ReadEnvValue('AUTOSTART');
  Port := Clean(ExpandConstant('{param:PORT|}'));
  if Port = '' then Port := ReadEnvValue('UI_PORT');
  if Port = '' then Port := IntToStr(DEFAULT_PORT);
  UrlEdit.Text := Url;
  SecretEdit.Text := Secret;
  AutoStartBox.Checked := (Auto <> '0') and (Lowercase(Auto) <> 'false');
  PortEdit.Text := Port;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = CfgPage.ID then
  begin
    if IsLocalMode then
    begin
      if Clean(UrlEdit.Text) = '' then UrlEdit.Text := LOCAL_API;
      ModeNote.Caption := 'Local test: bot tu chay moi khi ban dang nhap Windows tren may nay.';
    end
    else
    begin
      if Clean(UrlEdit.Text) = LOCAL_API then UrlEdit.Text := '';
      ModeNote.Caption := 'Production: VPS reset hay tat/bat thi bot tu chay lai, khong can ai dang nhap RDP.';
    end;
  end;
  if CurPageID = wpWelcome then
    WizardForm.WelcomeLabel2.Caption :=
      'Bo cai se cai bot quet Page Facebook cho Bao cao KPI Fanpage cua AZWorkbase, kem giao dien quan ly tren may nay.' + #13#10#13#10 +
      'Ban can: dia chi API backend + ma bi mat bot (lay tu nguoi quan tri web). Cai xong, dang nhap Facebook 1 lan la xong.';
  if (CurPageID = wpFinished) and (not WizardSilent) then
    WizardForm.FinishedLabel.Caption :=
      'Bot da chay nen.' + #13#10#13#10 +
      'Giao dien quan ly (Desktop / Start Menu > "AZ Bot KPI Fanpage"): trang thai, doi dia chi API + ma bi mat, ' +
      'bat/tat tu chay khi khoi dong, quet ngay, xem nhat ky.' + #13#10#13#10 +
      'VIEC CUOI: de nguyen o "Dang nhap Facebook ngay", bam Finish va dang nhap tai khoan Facebook theo doi cac Page ' +
      'trong cua so trinh duyet hien ra. Dang nhap xong bot tu luu va dong cua so.' + #13#10#13#10 +
      'Log cai dat: C:\ProgramData\AZBotKpiFanpage\logs\install.log';
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Url: String;
  P: Integer;
begin
  Result := True;
  if CurPageID = CfgPage.ID then
  begin
    Url := Lowercase(Clean(UrlEdit.Text));
    P := StrToIntDef(Clean(PortEdit.Text), -1);
    if (Pos('http://', Url) <> 1) and (Pos('https://', Url) <> 1) then
    begin
      SuppressibleMsgBox('Dia chi API phai bat dau bang https:// (vi du https://<backend>.vercel.app/api).', mbError, MB_OK, IDOK);
      Result := False;
    end
    else if Length(Clean(SecretEdit.Text)) < 8 then
    begin
      SuppressibleMsgBox('Nhap ma bi mat bot (giong FANPAGE_KPI_BOT_SECRET tren Vercel).', mbError, MB_OK, IDOK);
      Result := False;
    end
    else if (P < 1024) or (P > 65535) then
    begin
      SuppressibleMsgBox('Cong giao dien phai la so tu 1024 den 65535 (mac dinh 47890).', mbError, MB_OK, IDOK);
      Result := False;
    end
    else if (not IsLocalMode) and ((Pos('localhost', Url) > 0) or (Pos('127.0.0.1', Url) > 0)) and (not WizardSilent) then
      Result := MsgBox('Ban dang cai Production nhung dia chi API la localhost. Tiep tuc?', mbConfirmation, MB_YESNO) = IDYES;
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
  EnvIn, LogFile, Args, ModeArg, AutoArg: String;
begin
  ForceDirectories(ExpandConstant('{commonappdata}\AZBotKpiFanpage\logs'));
  LogFile := ExpandConstant('{commonappdata}\AZBotKpiFanpage\logs\install.log');
  { Gia tri moi ghi ra file tam (khong truyen ma bi mat tren dong lenh); install.ps1 gop vao bot.env roi xoa file nay. }
  EnvIn := ExpandConstant('{tmp}\bot.env.in');
  SaveStringToFile(EnvIn, 'AZ_API_URL=' + Clean(UrlEdit.Text) + #13#10 +
    'FANPAGE_KPI_BOT_SECRET=' + Clean(SecretEdit.Text) + #13#10, False);
  if IsLocalMode then ModeArg := 'local' else ModeArg := 'prod';
  if AutoStartBox.Checked then AutoArg := '1' else AutoArg := '0';
  Args := '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\scripts\install.ps1') + '" -InstallDir "' +
    ExpandConstant('{app}') + '" -EnvIn "' + EnvIn + '" -Mode ' + ModeArg + ' -Autostart ' + AutoArg + ' -Port ' + IntToStr(PortValue);
  WizardForm.StatusLabel.Caption := 'Dang dang ky tac vu chay nen, mo giao dien va kiem tra ket noi (toi da 1-2 phut)...';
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
