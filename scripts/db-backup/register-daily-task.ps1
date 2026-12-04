[CmdletBinding()]
param(
  [string]$Time = "18:30",
  [string]$TaskName = "CabSales_Supabase_DailyBackup",
  [string]$BackupRoot = "",
  [int]$RetentionDays = 30
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "common.ps1")

if ($Time -notmatch "^([01]\d|2[0-3]):[0-5]\d$") {
  throw "時間格式錯誤，請使用 24 小時制 HH:mm（例如 18:30 或 02:00）。"
}

$backupScript = Join-Path $PSScriptRoot "backup-supabase.ps1"
if (-not (Test-Path -Path $backupScript)) {
  throw "找不到備份腳本：$backupScript"
}

if (-not $BackupRoot -or -not $BackupRoot.Trim()) {
  $BackupRoot = Get-DefaultBackupRoot
}

$argParts = @(
  "-NoProfile",
  "-WindowStyle", "Hidden",
  "-ExecutionPolicy", "Bypass",
  "-File", "`"$backupScript`"",
  "-BackupRoot", "`"$BackupRoot`"",
  "-RetentionDays", "$RetentionDays"
)
$arguments = $argParts -join " "

$action   = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arguments
$trigger  = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "每日定時將正道系統櫃業務系統 Supabase 資料庫備份至本機（$BackupRoot）" `
  -Force | Out-Null

Write-Host "✅ 已成功註冊每日備份排程！" -ForegroundColor Green
Write-Host "   工作名稱：$TaskName"
Write-Host "   執行時間：每天 $Time"
Write-Host "   備份位置：$BackupRoot\files"
Write-Host "   紀錄檔位置：$BackupRoot\logs"
Write-Host ""
Write-Host "您現在可開啟「工作排程器」或執行以下指令立即測試一次："
Write-Host "   Start-ScheduledTask -TaskName `"$TaskName`"" -ForegroundColor Cyan
