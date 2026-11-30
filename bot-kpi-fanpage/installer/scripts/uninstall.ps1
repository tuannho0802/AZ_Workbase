<#
  Go tac vu AZ Bot KPI Fanpage (bo cai goi khi go cai dat). GIU NGUYEN du lieu trong C:\ProgramData\AZBotKpiFanpage
  (bot.env, phien dang nhap Facebook, log). Muon xoa sach: xoa tay thu muc do.
#>
param([string]$InstallDir = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Continue'
& "$PSScriptRoot\stop.ps1" -InstallDir $InstallDir
& schtasks.exe /Delete /TN 'AZ Bot KPI Fanpage' /F 2>$null | Out-Null
Write-Host 'Da go tac vu AZ Bot KPI Fanpage. Du lieu con o C:\ProgramData\AZBotKpiFanpage'
