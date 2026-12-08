# ==============================================================================
# scripts/launch-all.ps1 - Arranque en 1 clic del ecosistema POS Odoo 20
# Funciona tanto CON Docker/Odoo activo como SIN Docker (Modo Local Autonomo).
# Levanta Backend .NET (5038), Frontend React (5173) y abre el proyecto.
# ==============================================================================
[CmdletBinding()]
param(
    [switch]$NoBrowser,
    [switch]$DryRun,
    [switch]$ForceStandalone
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

function Test-PortListening {
    param([int]$Port)
    try {
        $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        if ($conn) { return $true }
    } catch {}

    foreach ($addr in @('127.0.0.1', '::1')) {
        $client = $null
        try {
            $family = if ($addr -eq '::1') { [System.Net.Sockets.AddressFamily]::InterNetworkV6 } else { [System.Net.Sockets.AddressFamily]::InterNetwork }
            $client = New-Object System.Net.Sockets.TcpClient($family)
            $iar = $client.BeginConnect($addr, $Port, $null, $null)
            if ($iar.AsyncWaitHandle.WaitOne(350, $false)) {
                $client.EndConnect($iar) | Out-Null
                return $true
            }
        } catch {} finally {
            if ($client) { $client.Close() }
        }
    }
    return $false
}

function Wait-PortListening {
    param([int]$Port, [string]$Label, [int]$MaxSeconds = 60)
    Write-Host "    Esperando $Label (puerto $Port)..." -ForegroundColor Gray
    $deadline = (Get-Date).AddSeconds($MaxSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-PortListening -Port $Port) {
            Write-Host "    [OK] $Label disponible en puerto $Port." -ForegroundColor Green
            return $true
        }
        Start-Sleep -Milliseconds 600
    }
    Write-Host "    [AVISO] $Label tardo mas de $MaxSeconds s en responder en puerto $Port." -ForegroundColor Yellow
    return $false
}

function Resolve-PythonCommand {
    if (Get-Command py -ErrorAction SilentlyContinue) { return 'py -B' }
    if (Get-Command python -ErrorAction SilentlyContinue) { return 'python -B' }
    return $null
}

function Ensure-LocalBackendConfig {
    param([string]$RootPath)
    $localConfigPath = Join-Path $RootPath 'infra\backend.env.local'
    if (Test-Path -LiteralPath $localConfigPath) {
        return $localConfigPath
    }

    $bytes = New-Object byte[] 36
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $jwtKey = [Convert]::ToBase64String($bytes)

    $config = [ordered]@{
        'Jwt__Key'                     = $jwtKey
        'Auth__Operators__0__Username' = 'admin'
        'Auth__Operators__0__Password' = 'admin'
        'Auth__Operators__0__Role'     = 'Admin'
        'Auth__Operators__1__Username' = 'cajero'
        'Auth__Operators__1__Password' = 'cajero'
        'Auth__Operators__1__Role'     = 'Cashier'
    }

    $infraDir = Split-Path -Parent $localConfigPath
    if (-not (Test-Path -LiteralPath $infraDir)) {
        New-Item -ItemType Directory -Path $infraDir -Force | Out-Null
    }
    $json = $config | ConvertTo-Json -Depth 3
    [System.IO.File]::WriteAllText($localConfigPath, $json, [System.Text.UTF8Encoding]::new($false))
    return $localConfigPath
}

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "   POS ODOO 20 - ARRANQUE COMPLETO EN UN SOLO CLIC" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "Repositorio: $RepoRoot" -ForegroundColor DarkGray

if ($DryRun) {
    Write-Host "`n[DRY-RUN] Verificacion de estructura sin iniciar servicios ni abrir navegador:" -ForegroundColor Yellow
    Write-Host "  - docker-compose.yml   : $(Test-Path (Join-Path $RepoRoot 'infra/docker-compose.yml'))"
    Write-Host "  - compose.env.local    : $(Test-Path (Join-Path $RepoRoot 'infra/compose.env.local'))"
    Write-Host "  - infra/.env           : $(Test-Path (Join-Path $RepoRoot 'infra/.env'))"
    Write-Host "  - infra/backend.env.local: $(Test-Path (Join-Path $RepoRoot 'infra/backend.env.local'))"
    Write-Host "  - scripts/run-week3.py : $(Test-Path (Join-Path $RepoRoot 'scripts/run-week3.py'))"
    Write-Host "  - frontend/package.json: $(Test-Path (Join-Path $RepoRoot 'frontend/package.json'))"
    Write-Host "  - Puerto 5038 activo   : $(Test-PortListening -Port 5038)"
    Write-Host "  - Puerto 5173 activo   : $(Test-PortListening -Port 5173)"
    Write-Host "  - Puerto 8069 activo   : $(Test-PortListening -Port 8069)"
    Write-Host "  - Python detectado     : $(Resolve-PythonCommand)"
    exit 0
}

# ------------------------------------------------------------------------------
# 1. Deteccion de Docker / Odoo (sin bloquear si Docker esta apagado)
# ------------------------------------------------------------------------------
Write-Host "`n[1/4] Verificando modo de ejecucion (Odoo Docker vs. Modo Local)..." -ForegroundColor Cyan
$envFile = Join-Path $RepoRoot 'infra\.env'
$composeBase = Join-Path $RepoRoot 'infra\docker-compose.yml'
$composeLocal = Join-Path $RepoRoot 'infra\compose.env.local'
$useStandalone = $true

if (-not $ForceStandalone -and (Test-Path $envFile) -and (Test-Path $composeLocal) -and (Get-Command docker -ErrorAction SilentlyContinue)) {
    $dockerReady = $false
    try {
        docker info *> $null
        if ($LASTEXITCODE -eq 0) { $dockerReady = $true }
    } catch { $dockerReady = $false }

    if ($dockerReady) {
        Write-Host "    Docker activo: levantando contenedores patrones-semana3 (Odoo + PostgreSQL)..." -ForegroundColor Gray
        & docker compose -p patrones-semana3 --env-file $envFile -f $composeBase -f $composeLocal up -d
        if ($LASTEXITCODE -eq 0) {
            Write-Host "    [OK] Contenedores Odoo y PostgreSQL iniciados." -ForegroundColor Green
            $useStandalone = $false
        }
    }
}

if ($useStandalone) {
    Write-Host "    [OK] Docker/Odoo no activo -> iniciando en MODO LOCAL AUTONOMO (sin Docker)." -ForegroundColor Green
    Ensure-LocalBackendConfig -RootPath $RepoRoot | Out-Null
}

# ------------------------------------------------------------------------------
# 2. Backend ASP.NET Core (.NET 10) en puerto 5038
# ------------------------------------------------------------------------------
Write-Host "`n[2/4] Verificando Backend API (.NET 10 - puerto 5038)..." -ForegroundColor Cyan
if (Test-PortListening -Port 5038) {
    Write-Host "    [OK] El puerto 5038 ya esta escuchando; se reutiliza la instancia activa." -ForegroundColor Green
} else {
    $pyCmd = Resolve-PythonCommand
    $standaloneFlag = if ($useStandalone) { 'true' } else { 'false' }
    if ($pyCmd) {
        $backendCmd = "Set-Location -LiteralPath '$RepoRoot'; `$env:Pos__StandaloneMode='$standaloneFlag'; Write-Host '=== BACKEND POS API (Puerto 5038 | Standalone=$standaloneFlag) ===' -ForegroundColor Cyan; $pyCmd scripts/run-week3.py"
    } else {
        $backendCmd = "Set-Location -LiteralPath '$RepoRoot'; `$env:Pos__StandaloneMode='$standaloneFlag'; Write-Host '=== BACKEND POS API (Puerto 5038 | Standalone=$standaloneFlag) ===' -ForegroundColor Cyan; dotnet run --no-launch-profile --project backend/src/Pos.Api --urls http://localhost:5038"
    }
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $backendCmd) | Out-Null
    Write-Host "    [+] Ventana de Backend API lanzada." -ForegroundColor Green
}

# ------------------------------------------------------------------------------
# 3. Frontend React + Vite en puerto 5173
# ------------------------------------------------------------------------------
Write-Host "`n[3/4] Verificando Frontend POS (React + Vite - puerto 5173)..." -ForegroundColor Cyan
$nodeModules = Join-Path $RepoRoot 'frontend\node_modules'
if (-not (Test-Path $nodeModules)) {
    Write-Host "    Instalando dependencias de frontend (npm ci)..." -ForegroundColor Yellow
    & npm --prefix (Join-Path $RepoRoot 'frontend') ci
}

if (Test-PortListening -Port 5173) {
    Write-Host "    [OK] El puerto 5173 ya esta escuchando; se reutiliza la instancia activa." -ForegroundColor Green
} else {
    $frontendCmd = "Set-Location -LiteralPath '$RepoRoot'; Write-Host '=== FRONTEND POS REACT (Puerto 5173) ===' -ForegroundColor Green; npm --prefix frontend run dev -- --host localhost --port 5173 --strictPort"
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $frontendCmd) | Out-Null
    Write-Host "    [+] Ventana de Frontend React lanzada." -ForegroundColor Green
}

# ------------------------------------------------------------------------------
# 4. Esperar disponibilidad y abrir el proyecto en el navegador
# ------------------------------------------------------------------------------
Write-Host "`n[4/4] Esperando que los servicios esten listos..." -ForegroundColor Cyan
$apiUp = Wait-PortListening -Port 5038 -Label 'Backend API .NET' -MaxSeconds 60
$uiUp = Wait-PortListening -Port 5173 -Label 'Frontend POS React' -MaxSeconds 30
$odooUp = (-not $useStandalone) -and (Test-PortListening -Port 8069)

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "   PROYECTO POS LISTO" -ForegroundColor Green
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "  - POS React        : http://localhost:5173" -ForegroundColor White
Write-Host "  - Historial Ventas : http://localhost:5173/#historial" -ForegroundColor White
Write-Host "  - Swagger / OpenAPI: http://localhost:5038/swagger" -ForegroundColor White
if ($odooUp) {
    Write-Host "  - Odoo 20 Community: http://localhost:8069" -ForegroundColor White
}
if ($useStandalone) {
    Write-Host "  - Modo             : Local Autonomo (sin Docker)" -ForegroundColor Yellow
    Write-Host "  - Acceso Admin     : usuario 'admin'  / clave 'admin'" -ForegroundColor Yellow
    Write-Host "  - Acceso Cajero    : usuario 'cajero' / clave 'cajero'" -ForegroundColor Yellow
}
Write-Host "======================================================================" -ForegroundColor Green

if (-not $NoBrowser) {
    Write-Host "`nAbriendo aplicaciones en el navegador predeterminado..." -ForegroundColor Cyan
    if ($uiUp) { Start-Process 'http://localhost:5173' }
    if ($apiUp) { Start-Process 'http://localhost:5038/swagger' }
    if ($odooUp) { Start-Process 'http://localhost:8069' }
}

Write-Host "`nLas ventanas de Backend y Frontend quedan abiertas mientras trabajas." -ForegroundColor DarkGray
