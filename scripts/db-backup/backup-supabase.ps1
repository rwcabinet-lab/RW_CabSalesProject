[CmdletBinding()]
param(
  [string]$BackupRoot = "",
  [int]$RetentionDays = 30,
  [string]$DbUrl = "",
  [string]$Label = "daily"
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
$outFile = $null

try {
  Write-BackupLog -Level "INFO" -LogDir $LogDir -Message "開始執行資料庫備份（標籤：$Label，保留天數：$RetentionDays 天）"

  $pgDump = Resolve-PostgresTool -ToolName "pg_dump"
  $dbInfo = Resolve-BackupDbUrl -ExplicitDbUrl $DbUrl
  $maskedTarget = Get-MaskedDbTarget -DbUrl $dbInfo.Url

  Write-BackupLog -Level "INFO" -LogDir $LogDir -Message "連線來源：$($dbInfo.Source) | 目標：$maskedTarget"
  if ($dbInfo.Port -eq 6543) {
    Write-BackupLog -Level "WARN" -LogDir $LogDir -Message "偵測到使用 6543 連接埠（Transaction Pooler），建議改用 5432（Direct / Session Pooler）以確保備份穩定。"
  }

  $safeLabel = ($Label -replace "[^a-zA-Z0-9_-]", "")
  if (-not $safeLabel) { $safeLabel = "backup" }
  $dateTag = Get-Date -Format "yyyy-MM-dd_HHmmss"
  $outFile = Join-Path $FilesDir "cab_sales_${safeLabel}_${dateTag}.dump"

  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $outputLines = & $pgDump `
    "--dbname=$($dbInfo.Url)" `
    "--format=custom" `
    "--compress=6" `
    "--schema=public" `
    "--no-owner" `
    "--no-privileges" `
    "--file=$outFile" 2>&1
  $exitCode = $LASTEXITCODE
  $ErrorActionPreference = $prevEap

  foreach ($line in $outputLines) {
    $text = "$line".Trim()
    if ($text) {
      Write-BackupLog -Level $(if ($exitCode -ne 0) { "ERROR" } else { "INFO" }) -LogDir $LogDir -Message "[pg_dump] $text"
    }
  }

  if ($exitCode -ne 0) {
    throw "pg_dump 執行失敗（ExitCode=$exitCode）"
  }

  if (-not (Test-Path -Path $outFile)) {
    throw "未產生備份檔案：$outFile"
  }

  $fileInfo = Get-Item -Path $outFile
  if ($fileInfo.Length -le 0) {
    throw "產生的備份檔案大小為 0：$outFile"
  }

  $sizeKB = [Math]::Round($fileInfo.Length / 1KB, 2)
  $sizeMB = [Math]::Round($fileInfo.Length / 1MB, 2)
  $sizeText = if ($sizeMB -ge 1) { "$sizeMB MB" } else { "$sizeKB KB" }

  # 清理超過保留天數的舊備份檔
  $removedCount = 0
  if ($RetentionDays -gt 0) {
    $cutoff = (Get-Date).AddDays(-$RetentionDays)
    $expiredFiles = Get-ChildItem -Path $FilesDir -Filter "*.dump" -File -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTime -lt $cutoff }
    foreach ($expired in $expiredFiles) {
      Remove-Item -Path $expired.FullName -Force
      $removedCount++
      Write-BackupLog -Level "INFO" -LogDir $LogDir -Message "已清理過期備份檔：$($expired.Name)"
    }
  }

  $stopwatch.Stop()
  $elapsedSec = [Math]::Round($stopwatch.Elapsed.TotalSeconds, 2)
  Write-BackupLog -Level "SUCCESS" -LogDir $LogDir -Message "備份成功！檔案：$outFile（大小：$sizeText，耗時：${elapsedSec}s，已清理過期檔：$removedCount 個）"
  exit 0
} catch {
  $stopwatch.Stop()
  if ($outFile -and (Test-Path -Path $outFile)) {
    $broken = Get-Item -Path $outFile
    if ($broken.Length -eq 0) {
      Remove-Item -Path $outFile -Force -ErrorAction SilentlyContinue
    }
  }
  Write-BackupLog -Level "ERROR" -LogDir $LogDir -Message "備份失敗：$($_.Exception.Message)"
  exit 1
}
