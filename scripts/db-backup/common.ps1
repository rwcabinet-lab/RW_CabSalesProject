Set-StrictMode -Version Latest

function Get-ProjectRoot {
  $scriptDir = Split-Path -Parent $PSScriptRoot
  return (Split-Path -Parent $scriptDir)
}

function Get-DefaultBackupRoot {
  if ($env:DB_BACKUP_DIR -and $env:DB_BACKUP_DIR.Trim()) {
    return $env:DB_BACKUP_DIR.Trim()
  }
  return (Join-Path (Get-ProjectRoot) "backups")
}

function Write-BackupLog {
  param(
    [Parameter(Mandatory = $true)][string]$Message,
    [Parameter(Mandatory = $true)][string]$LogDir,
    [ValidateSet("INFO", "WARN", "ERROR", "SUCCESS")][string]$Level = "INFO"
  )

  if (-not (Test-Path -Path $LogDir)) {
    New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
  }

  $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  $monthTag = Get-Date -Format "yyyy-MM"
  $logFile = Join-Path $LogDir "db_backup_$monthTag.log"
  $line = "[$timestamp] [$Level] $Message"

  Add-Content -Path $logFile -Value $line -Encoding UTF8

  switch ($Level) {
    "ERROR"   { Write-Host $line -ForegroundColor Red }
    "WARN"    { Write-Host $line -ForegroundColor Yellow }
    "SUCCESS" { Write-Host $line -ForegroundColor Green }
    default   { Write-Host $line }
  }
}

function Resolve-PostgresTool {
  param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("pg_dump", "pg_restore", "psql")]
    [string]$ToolName
  )

  $exeName = "$ToolName.exe"

  if ($env:PG_BIN_DIR -and $env:PG_BIN_DIR.Trim()) {
    $candidate = Join-Path $env:PG_BIN_DIR.Trim() $exeName
    if (Test-Path -Path $candidate) {
      return $candidate
    }
  }

  $cmd = Get-Command $ToolName -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path -Path $cmd.Source)) {
    return $cmd.Source
  }

  $searchRoots = @(
    "C:\Program Files\PostgreSQL\*\bin\$exeName",
    "C:\Program Files (x86)\PostgreSQL\*\bin\$exeName",
    "C:\Program Files\pgAdmin *\runtime\$exeName"
  )

  $found = @()
  foreach ($pattern in $searchRoots) {
    $foundItems = Get-ChildItem -Path $pattern -ErrorAction SilentlyContinue
    if ($foundItems) {
      $found += $foundItems
    }
  }

  if ($found.Count -gt 0) {
    $selected = $found | Sort-Object FullName -Descending | Select-Object -First 1
    return $selected.FullName
  }

  throw "找不到 $exeName。請先安裝 PostgreSQL Command Line Tools（或設定環境變數 PG_BIN_DIR 指向 bin 資料夾）。"
}

function Read-DotEnvValue {
  param(
    [Parameter(Mandatory = $true)][string]$EnvFilePath,
    [Parameter(Mandatory = $true)][string]$Key
  )

  if (-not (Test-Path -Path $EnvFilePath)) {
    return $null
  }

  $lines = Get-Content -Path $EnvFilePath -Encoding UTF8
  foreach ($rawLine in $lines) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    $eqIndex = $line.IndexOf("=")
    if ($eqIndex -le 0) { continue }
    $k = $line.Substring(0, $eqIndex).Trim()
    if ($k -ne $Key) { continue }
    $v = $line.Substring($eqIndex + 1).Trim()
    if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
      $v = $v.Substring(1, $v.Length - 2)
    }
    return $v
  }

  return $null
}

function ConvertTo-SanitizedPgUrl {
  param(
    [Parameter(Mandatory = $true)][string]$RawUrl
  )

  $uriBuilder = [System.UriBuilder]::new($RawUrl.Trim())
  $rawQuery = $uriBuilder.Query.TrimStart("?")
  $keptParams = [System.Collections.Generic.List[string]]::new()

  if ($rawQuery) {
    foreach ($pair in ($rawQuery -split "&")) {
      if (-not $pair) { continue }
      $key = ($pair -split "=", 2)[0].ToLowerInvariant()
      # 移除 Prisma 專用參數，避免 pg_dump / pg_restore 報錯
      if ($key -in @("schema", "pgbouncer", "connection_limit", "pool_timeout")) {
        continue
      }
      $keptParams.Add($pair)
    }
  }

  $isLocal = $uriBuilder.Host -in @("localhost", "127.0.0.1", "::1")
  $hasSslMode = $keptParams | Where-Object { $_.ToLowerInvariant().StartsWith("sslmode=") }
  if (-not $isLocal -and -not $hasSslMode) {
    $keptParams.Add("sslmode=require")
  }

  $uriBuilder.Query = ($keptParams -join "&")
  return $uriBuilder.Uri.AbsoluteUri
}

function Resolve-BackupDbUrl {
  param(
    [string]$ExplicitDbUrl
  )

  $rawUrl = $null
  $source = ""

  if ($ExplicitDbUrl -and $ExplicitDbUrl.Trim()) {
    $rawUrl = $ExplicitDbUrl.Trim()
    $source = "參數 -DbUrl"
  } elseif ($env:SUPABASE_BACKUP_URL -and $env:SUPABASE_BACKUP_URL.Trim()) {
    $rawUrl = $env:SUPABASE_BACKUP_URL.Trim()
    $source = "環境變數 SUPABASE_BACKUP_URL"
  } else {
    $envPath = Join-Path (Get-ProjectRoot) ".env"
    $directUrl = Read-DotEnvValue -EnvFilePath $envPath -Key "DIRECT_URL"
    if ($directUrl) {
      $rawUrl = $directUrl
      $source = ".env (DIRECT_URL)"
    }
  }

  if (-not $rawUrl) {
    throw "未設定資料庫連線字串。請設定環境變數 SUPABASE_BACKUP_URL、於 .env 設定 DIRECT_URL，或透過 -DbUrl 傳入。"
  }

  $sanitized = ConvertTo-SanitizedPgUrl -RawUrl $rawUrl
  $parsedUri = [System.Uri]::new($sanitized)

  return [PSCustomObject]@{
    Url    = $sanitized
    Source = $source
    Port   = $parsedUri.Port
    Host   = $parsedUri.Host
  }
}

function Get-MaskedDbTarget {
  param(
    [Parameter(Mandatory = $true)][string]$DbUrl
  )

  try {
    $u = [System.Uri]::new($DbUrl)
    $userPart = ""
    if ($u.UserInfo) {
      $userName = ($u.UserInfo -split ":", 2)[0]
      $userPart = "${userName}:***@"
    }
    $portPart = if ($u.Port -gt 0) { ":$($u.Port)" } else { "" }
    return "$($u.Scheme)://$userPart$($u.Host)$portPart$($u.AbsolutePath)"
  } catch {
    return "(無法解析連線目標)"
  }
}
