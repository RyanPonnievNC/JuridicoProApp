# Script para verificar o MySQL e instalar as dependencias do projeto (raiz e backend).

$ErrorActionPreference = "Stop"

$pastaRaiz    = $PSScriptRoot
$pastaBackend = Join-Path $PSScriptRoot "backend"

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host " Verificacao do MySQL e Instalacao de Dependencias" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host ""

# ---------------------------------------------------------------------------
# 1. Verificar se o MySQL esta instalado / em execucao
# ---------------------------------------------------------------------------

function Testar-PortaMysql([string]$hostDb = "127.0.0.1", [int]$porta = 3306, [int]$timeoutMs = 1500) {
    $cliente = New-Object System.Net.Sockets.TcpClient
    try {
        $tarefa = $cliente.BeginConnect($hostDb, $porta, $null, $null)
        if ($tarefa.AsyncWaitHandle.WaitOne($timeoutMs, $false) -and $cliente.Connected) {
            $cliente.EndConnect($tarefa)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        $cliente.Close()
    }
}

$mysqlComando = Get-Command mysql -ErrorAction SilentlyContinue
$mysqlServico = Get-Service -Name "MySQL*" -ErrorAction SilentlyContinue
$mysqlPorta   = Testar-PortaMysql "127.0.0.1" 3306

if ($mysqlComando -or $mysqlServico -or $mysqlPorta) {
    Write-Host "[OK] MySQL detectado no sistema." -ForegroundColor Green
    if ($mysqlServico) {
        $firstServico = $mysqlServico | Select-Object -First 1
        Write-Host "     Servico: $($firstServico.Name) (Status: $($firstServico.Status))" -ForegroundColor Gray
    }
    if ($mysqlPorta) {
        Write-Host "     Conexao na porta 3306: Ativa" -ForegroundColor Gray
    }
} else {
    Write-Host "[AVISO] MySQL nao foi detectado em execucao ou instalado neste computador." -ForegroundColor Yellow
    Write-Host ""
    Write-Host "Orientacoes para instalacao e configuracao do MySQL:" -ForegroundColor Cyan
    Write-Host "  1. Baixe o 'MySQL Installer' oficial em: https://dev.mysql.com/downloads/installer/" -ForegroundColor White
    Write-Host "  2. Instale o produto 'MySQL Server' (versao 8.0 ou superior recomendada)." -ForegroundColor White
    Write-Host "  3. Durante a instalacao, defina a porta padrao (3306) e guarde a senha do usuario 'root'." -ForegroundColor White
    Write-Host "  4. Certifique-se de que o servico do MySQL esteja iniciado (Win + R -> services.msc)." -ForegroundColor White
    Write-Host ""
}

# ---------------------------------------------------------------------------
# 2. Executar 'npm install' na pasta raiz
# ---------------------------------------------------------------------------

Write-Host "--------------------------------------------------" -ForegroundColor DarkGray
Write-Host "Instalando dependencias do projeto (pasta raiz)..." -ForegroundColor Cyan

Push-Location $pastaRaiz
try {
    npm.cmd install
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERRO] Falha ao executar 'npm install' na pasta raiz. Codigo de saida: $LASTEXITCODE" -ForegroundColor Red
        exit $LASTEXITCODE
    }
    Write-Host "[OK] Dependencias da raiz instaladas com sucesso." -ForegroundColor Green
} finally {
    Pop-Location
}

# ---------------------------------------------------------------------------
# 3. Executar 'npm install' na pasta backend
# ---------------------------------------------------------------------------

Write-Host "--------------------------------------------------" -ForegroundColor DarkGray
Write-Host "Instalando dependencias do backend (pasta backend)..." -ForegroundColor Cyan

if (Test-Path $pastaBackend) {
    Push-Location $pastaBackend
    try {
        npm.cmd install
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERRO] Falha ao executar 'npm install' na pasta backend. Codigo de saida: $LASTEXITCODE" -ForegroundColor Red
            exit $LASTEXITCODE
        }
        Write-Host "[OK] Dependencias do backend instaladas com sucesso." -ForegroundColor Green
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[ERRO] A pasta 'backend' nao foi encontrada em: $pastaBackend" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "==================================================" -ForegroundColor Green
Write-Host " Processo de instalacao concluido com sucesso!" -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Green
