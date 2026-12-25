# Brings an existing BeurIPS database up to date without touching its data: drops and recreates the
# views and triggers from db/02_views.sql and db/03_triggers.sql. The tables have not changed.
#
# Connection settings: the same environment variables as scripts/db-reset.ps1
# (BEURIPS_DB_HOST, BEURIPS_DB_PORT, BEURIPS_DB_USER, BEURIPS_DB_PASSWORD, BEURIPS_DB_NAME).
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

Write-Host "Updating the views and triggers of '$db' on ${h}:$p ..."
$sql = (Get-Content -Raw (Join-Path $root 'db\02_views.sql')) + "`n" + (Get-Content -Raw (Join-Path $root 'db\03_triggers.sql'))
$drops = [regex]::Matches($sql, 'CREATE (VIEW|TRIGGER) (\w+)') |
         ForEach-Object { "DROP $($_.Groups[1].Value) IF EXISTS $($_.Groups[2].Value);" }
& $mysql @args $db -e ($drops -join ' ')
if ($LASTEXITCODE -ne 0) { throw 'could not drop the old views and triggers' }
foreach ($f in '02_views.sql', '03_triggers.sql') {
    Write-Host "  $f"
    $path = (Join-Path $root "db\$f") -replace '\\', '/'
    & $mysql @args $db -e "source $path"
    if ($LASTEXITCODE -ne 0) { throw "$f failed" }
}
Write-Host 'Done. The data was not changed.'
