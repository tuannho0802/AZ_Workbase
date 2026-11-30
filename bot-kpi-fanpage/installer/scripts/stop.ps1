<#
  Dung AZ Bot KPI Fanpage dang chay (de nang cap / doi cau hinh): dung tac vu, tat vong lap run-agent.cmd,
  node.exe va trinh duyet (chrome.exe) NAM TRONG thu muc cai. Khong dung chuong trinh khac cung may.
  Chi dung ky tu ASCII: PowerShell 4 (Server 2012 R2) doc file khong BOM theo bang ma ANSI.
#>
param([string]$InstallDir = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Continue'
$TaskName = 'AZ Bot KPI Fanpage'
try { $InstallDir = (Resolve-Path -LiteralPath $InstallDir -ErrorAction Stop).Path } catch { }
$dir = $InstallDir.TrimEnd('\')

& schtasks.exe /End /TN $TaskName 2>$null | Out-Null

function Stop-Matching([string]$Name, [scriptblock]$Match) {
  try {
    Get-WmiObject Win32_Process -Filter "Name = '$Name'" -ErrorAction Stop |
      Where-Object { & $Match $_ } |
      ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch { } }
  } catch { }
}
function Under([string]$p) { return ($p -and $dir -and $p.StartsWith($dir + '\', [StringComparison]::OrdinalIgnoreCase)) }

for ($i = 0; $i -lt 2; $i++) {
  # Vong lap cmd.exe phai tat TRUOC node.exe, neu khong no bat node lai.
  Stop-Matching 'cmd.exe' { param($p) $p.CommandLine -and $p.CommandLine.IndexOf($dir, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $p.CommandLine -like '*run-agent.cmd*' }
  Stop-Matching 'node.exe' { param($p) Under $p.ExecutablePath }
  Stop-Matching 'chrome.exe' { param($p) Under $p.ExecutablePath }
  Start-Sleep -Seconds 1
}
Remove-Item -LiteralPath (Join-Path $env:ProgramData 'AZBotKpiFanpage\running.lock') -Force -ErrorAction SilentlyContinue
Write-Host "Da dung AZ Bot KPI Fanpage ($dir)."
