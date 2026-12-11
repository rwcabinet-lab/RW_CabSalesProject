[CmdletBinding()]
param(
  [string]$DumpFile = "",
  [string]$BackupRoot = "",
  [string]$DbUrl = "",
  [switch]$PickFile,
  [switch]$SkipPreBackup,
  [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "common.ps1")

if (-not $BackupRoot -or -not $BackupRoot.Trim()) {
  $BackupRoot = Get-DefaultBackupRoot
}

$FilesDir = Join-Path $BackupRoot "files"
$LogDir   = Join-Path $BackupRoot "logs"
New-Item -ItemType Directory -Force -Path $FilesDir, $LogDir | Out-Null

$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()

try {
  # 若指定 -PickFile，開啟 Windows 原生檔案選擇視窗挑選 .dump 備份檔
  if ($PickFile -and (-not $DumpFile -or -not $DumpFile.Trim())) {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = "請選擇要還原的資料庫備份檔 (.dump)"
    $dialog.InitialDirectory = $FilesDir
    $dialog.Filter = "PostgreSQL 備份檔 (*.dump)|*.dump|所有檔案 (*.*)|*.*"
    $dialog.Multiselect = $false
    $dialog.CheckFileExists = $true

    $result = $dialog.ShowDialog()
    if ($result -ne [System.Windows.Forms.DialogResult]::OK -or -not $dialog.FileName) {
      Write-Host "已取消選取備份檔案，未執行還原。" -ForegroundColor Yellow
      exit 0
    }
    $DumpFile = $dialog.FileName
  }

  # 若未指定備份檔，列出最近 10 筆供選擇
  if (-not $DumpFile -or -not $DumpFile.Trim()) {
    $candidates = @(Get-ChildItem -Path $FilesDir -Filter "*.dump" -File -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 10)

    if ($candidates.Count -eq 0) {
      throw "在 $FilesDir 找不到任何 .dump 備份檔案。"
    }

    Write-Host ""
    Write-Host "可用的備份檔案（最新 10 筆）：" -ForegroundColor Cyan
    for ($i = 0; $i -lt $candidates.Count; $i++) {
      $item = $candidates[$i]
      $kb = [Math]::Round($item.Length / 1KB, 1)
      Write-Host ("  [{0}] {1}  ({2} KB, {3})" -f ($i + 1), $item.Name, $kb, $item.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"))
    }
    Write-Host ""
    $pick = Read-Host "請輸入要還原的編號（1-$($candidates.Count)），或直接按 Enter 取消"
    if (-not $pick -or -not ($pick -as [int])) {
      Write-Host "已取消還原操作。"
      exit 0
    }
    $pickIdx = [int]$pick - 1
    if ($pickIdx -lt 0 -or $pickIdx -ge $candidates.Count) {
      throw "輸入的編號超出範圍。"
    }
    $DumpFile = $candidates[$pickIdx].FullName
  }

  if (-not (Test-Path -Path $DumpFile)) {
    throw "找不到指定的備份檔案：$DumpFile"
  }

  $dumpItem = Get-Item -Path $DumpFile
  if ($dumpItem.Length -le 0) {
    throw "備份檔案大小為 0，無法還原：$DumpFile"
  }

  $pgRestore = Resolve-PostgresTool -ToolName "pg_restore"
  $dbInfo = Resolve-BackupDbUrl -ExplicitDbUrl $DbUrl
  $maskedTarget = Get-MaskedDbTarget -DbUrl $dbInfo.Url

  if ($dbInfo.Port -eq 6543) {
    Write-BackupLog -Level "WARN" -LogDir $LogDir -Message "偵測到使用 6543 連接埠（Transaction Pooler），還原建議改用 5432（Direct / Session Pooler）。"
  }

  if (-not $Force) {
    Write-Host ""
    Write-Host "⚠️  即將還原並覆蓋目標資料庫的 public 資料表：" -ForegroundColor Yellow
    Write-Host "   目標資料庫：$maskedTarget（來源：$($dbInfo.Source)）"
    Write-Host "   備份檔案：  $($dumpItem.FullName)"
    Write-Host ""
    $confirm = Read-Host "確認繼續請輸入 RESTORE（區分大小寫），其他任意鍵取消"
    if ($confirm -cne "RESTORE") {
      Write-BackupLog -Level "WARN" -LogDir $LogDir -Message "使用者取消還原操作（目標：$maskedTarget，檔案：$($dumpItem.Name)）"
      exit 0
    }
  }

  if (-not $SkipPreBackup) {
    Write-BackupLog -Level "INFO" -LogDir $LogDir -Message "還原前自動建立現況保險備份..."
    $backupScript = Join-Path $PSScriptRoot "backup-supabase.ps1"
    & $backupScript -BackupRoot $BackupRoot -DbUrl $dbInfo.Url -Label "pre-restore"
    if ($LASTEXITCODE -ne 0) {
      throw "還原前保險備份失敗，為確保安全已中止還原操作。"
    }
  }

  Write-BackupLog -Level "INFO" -LogDir $LogDir -Message "開始還原資料庫 | 檔案：$($dumpItem.FullName) | 目標：$maskedTarget"

  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $outputLines = & $pgRestore `
    "--dbname=$($dbInfo.Url)" `
    "--schema=public" `
    "--clean" `
    "--if-exists" `
    "--no-owner" `
    "--no-privileges" `
    $dumpItem.FullName 2>&1
  $exitCode = $LASTEXITCODE
  $ErrorActionPreference = $prevEap

  $hasFatal = $false
  foreach ($line in $outputLines) {
    $text = "$line".Trim()
    if (-not $text) { continue }
    # Supabase 非超管帳號執行 DROP/CREATE SCHEMA public 時常見無害警告，其餘錯誤仍需標記
    if ($text -match "ERROR:" -and $text -notmatch "schema `"public`" already exists" -and $text -notmatch "cannot drop schema public") {
      $hasFatal = $true
      Write-BackupLog -Level "ERROR" -LogDir $LogDir -Message "[pg_restore] $text"
    } else {
      Write-BackupLog -Level "INFO" -LogDir $LogDir -Message "[pg_restore] $text"
    }
  }

  if ($exitCode -ne 0 -and $hasFatal) {
    throw "pg_restore 過程發生錯誤（ExitCode=$exitCode），請檢查上方紀錄。"
  }

  $stopwatch.Stop()
  $elapsedSec = [Math]::Round($stopwatch.Elapsed.TotalSeconds, 2)
  if ($exitCode -ne 0) {
    Write-BackupLog -Level "WARN" -LogDir $LogDir -Message "還原完成（ExitCode=$exitCode，僅含 Supabase 權限略過訊息），耗時：${elapsedSec}s。建議登入系統確認資料是否正確。"
  } else {
    Write-BackupLog -Level "SUCCESS" -LogDir $LogDir -Message "資料庫還原成功！檔案：$($dumpItem.Name)，耗時：${elapsedSec}s"
  }
  exit 0
} catch {
  $stopwatch.Stop()
  Write-BackupLog -Level "ERROR" -LogDir $LogDir -Message "還原失敗：$($_.Exception.Message)"
  exit 1
}
