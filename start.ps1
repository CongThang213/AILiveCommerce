# Khoi dong AI Live Commerce: database, backend, dashboard.
# Chuot phai > Run with PowerShell. Giu cua so nay mo trong suot phien live.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$url = 'http://127.0.0.1:3001/'

function Test-Backend {
    try { return (Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2).StatusCode -eq 200 } catch { return $false }
}
function Open-Dashboard {
    try { Start-Process msedge $url } catch { Start-Process $url }
}

try {
    if (Test-Backend) {
        Write-Host 'Backend dang chay san.'
        Open-Dashboard
        return
    }
    Write-Host '1/3 Bat database (can mo Docker Desktop)...'
    Push-Location (Join-Path $root 'db')
    docker compose up -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'Khong bat duoc database. Mo Docker Desktop, doi no chay xong roi thu lai.' }
    Pop-Location

    Write-Host '2/3 Build backend...'
    Set-Location (Join-Path $root 'backend')
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Build backend that bai.' }

    Write-Host '3/3 Chay backend. Dashboard se tu mo trong Edge.'
    Start-Job -ScriptBlock {
        param($u)
        foreach ($i in 1..60) {
            try { Invoke-WebRequest -UseBasicParsing -Uri $u -TimeoutSec 2 | Out-Null; Start-Process msedge $u; break }
            catch { Start-Sleep -Seconds 1 }
        }
    } -ArgumentList $url | Out-Null

    # Restart the backend if it crashes, so a live session recovers by itself.
    while ($true) {
        node dist/main.js
        Write-Host 'Backend bi dung. Khoi dong lai sau 3 giay (Ctrl+C de thoat)...'
        Start-Sleep -Seconds 3
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    Read-Host 'Nhan Enter de dong'
}
