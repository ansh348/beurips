# Drops and recreates the BeurIPS database, then runs db/01_schema.sql, 02_views.sql,
# 03_triggers.sql and (unless -NoSeed) 04_seed.sql with the mysql command-line client.
#
# Connection settings come from the environment, defaulting to the private server of
# scripts/db-local.ps1:
#   BEURIPS_DB_HOST=127.0.0.1  BEURIPS_DB_PORT=3307  BEURIPS_DB_USER=root
#   BEURIPS_DB_PASSWORD=       BEURIPS_DB_NAME=beurips
param([switch]$NoSeed)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$h  = if ($env:BEURIPS_DB_HOST) { $env:BEURIPS_DB_HOST } else { '127.0.0.1' }
$p  = if ($env:BEURIPS_DB_PORT) { $env:BEURIPS_DB_PORT } else { '3307' }
$u  = if ($env:BEURIPS_DB_USER) { $env:BEURIPS_DB_USER } else { 'root' }
$db = if ($env:BEURIPS_DB_NAME) { $env:BEURIPS_DB_NAME } else { 'beurips' }

$mysql = (Get-Command mysql.exe -ErrorAction SilentlyContinue).Source
if (-not $mysql -and $env:MYSQL_BIN) { $mysql = Join-Path $env:MYSQL_BIN 'mysql.exe' }
if (-not $mysql) {
    $guess = Get-ChildItem 'C:\Program Files\MySQL' -Directory -ErrorAction SilentlyContinue |
             Where-Object { Test-Path (Join-Path $_.FullName 'bin\mysql.exe') } | Select-Object -First 1
    if ($guess) { $mysql = Join-Path $guess.FullName 'bin\mysql.exe' }
}
if (-not $mysql) { throw 'mysql.exe not found. Install MySQL 8 or set MYSQL_BIN.' }

$args = @("--host=$h", "--port=$p", "--user=$u", '--default-character-set=utf8mb4')
if ($env:BEURIPS_DB_PASSWORD) { $env:MYSQL_PWD = $env:BEURIPS_DB_PASSWORD }

Write-Host "Recreating database '$db' on ${h}:$p ..."
& $mysql @args -e "DROP DATABASE IF EXISTS ``$db``; CREATE DATABASE ``$db`` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
if ($LASTEXITCODE -ne 0) { throw 'could not recreate the database' }

$files = '01_schema.sql', '02_views.sql', '03_triggers.sql'
if (-not $NoSeed) { $files += '04_seed.sql' }
foreach ($f in $files) {
    Write-Host "  $f"
    $path = (Join-Path $root "db\$f") -replace '\\', '/'
    & $mysql @args $db -e "source $path"
    if ($LASTEXITCODE -ne 0) { throw "$f failed" }
}

# Uploaded PDFs belong to the papers that were just dropped; new papers reuse their ids.
$uploads = Join-Path $root 'server\BeurIPS.Api\storage\papers'
if (Test-Path $uploads) {
    Remove-Item -Recurse -Force $uploads
    Write-Host '  removed the uploaded PDFs'
}
Write-Host 'Done.'
