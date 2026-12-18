# Starts a private MySQL 8 server for BeurIPS on 127.0.0.1:3307, with its data in
# .mysql/ inside the repository. It uses the mysqld.exe of an installed MySQL 8 and
# does not touch any MySQL service already running on the machine.
#
#   powershell -ExecutionPolicy Bypass -File scripts/db-local.ps1          # start
#   powershell -ExecutionPolicy Bypass -File scripts/db-local.ps1 -Stop    # stop
param([switch]$Stop, [int]$Port = 3307)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$dir  = Join-Path $root '.mysql'
$data = Join-Path $dir 'data'

function Find-MySqlBin {
    if ($env:MYSQL_BIN) { return $env:MYSQL_BIN }
    $cmd = Get-Command mysqld.exe -ErrorAction SilentlyContinue
    if ($cmd) { return Split-Path $cmd.Source }
    $cmd = Get-Command mysql.exe -ErrorAction SilentlyContinue
    if ($cmd) { return Split-Path $cmd.Source }
    $guess = Get-ChildItem 'C:\Program Files\MySQL' -Directory -ErrorAction SilentlyContinue |
             Where-Object { Test-Path (Join-Path $_.FullName 'bin\mysqld.exe') } | Select-Object -First 1
    if ($guess) { return (Join-Path $guess.FullName 'bin') }
    throw 'mysqld.exe not found. Install MySQL 8 or set MYSQL_BIN to its bin folder.'
}

$bin = Find-MySqlBin
$mysqld = Join-Path $bin 'mysqld.exe'
$mysqladmin = Join-Path $bin 'mysqladmin.exe'

if ($Stop) {
    & $mysqladmin --host=127.0.0.1 --port=$Port --user=root shutdown
    Write-Host "MySQL on port $Port stopped."
    return
}

New-Item -ItemType Directory -Force $dir | Out-Null
if (-not (Test-Path $data)) {
    Write-Host "Initialising a new data directory in $data ..."
    & $mysqld --no-defaults --initialize-insecure "--datadir=$data" --console
    if ($LASTEXITCODE -ne 0) { throw 'mysqld --initialize-insecure failed' }
}

Write-Host "Starting mysqld on 127.0.0.1:$Port (log: .mysql\error.log) ..."
Start-Process -FilePath $mysqld -WindowStyle Hidden -ArgumentList @(
    '--no-defaults', "--datadir=$data", "--port=$Port", '--bind-address=127.0.0.1',
    '--mysqlx=OFF', "--log-error=$(Join-Path $dir 'error.log')",
    '--character-set-server=utf8mb4', '--collation-server=utf8mb4_0900_ai_ci')

$ErrorActionPreference = 'Continue'   # PowerShell 5.1 turns a native program's stderr into errors
for ($i = 0; $i -lt 60; $i++) {
    cmd /c "`"$mysqladmin`" --host=127.0.0.1 --port=$Port --user=root ping >nul 2>nul"
    if ($LASTEXITCODE -eq 0) { Write-Host 'MySQL is up (user root, no password).'; return }
    Start-Sleep -Milliseconds 500
}
throw 'MySQL did not start; see .mysql\error.log'
