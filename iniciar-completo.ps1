# Inicia o sistema completo: verifica MySQL, instala dependências (raiz e backend) e inicia todos os serviços (API, IA, Angular).

$ErrorActionPreference = "Stop"
$relogio = [System.Diagnostics.Stopwatch]::StartNew()

$pastaRaiz    = $PSScriptRoot
$pastaBackend = Join-Path $PSScriptRoot "backend"
$pastaIa      = Join-Path $PSScriptRoot "minha-ia"

$env:NG_CLI_ANALYTICS           = "false"
$env:NPM_CONFIG_UPDATE_NOTIFIER = "false"
$env:NPM_CONFIG_AUDIT           = "false"
$env:NPM_CONFIG_FUND            = "false"

function Marcar([string]$etapa) {
    Write-Host ("  [{0,5:N1}s] {1}" -f $relogio.Elapsed.TotalSeconds, $etapa) -ForegroundColor DarkGray
}

function Falhar([string[]]$linhas) {
    Write-Host ""
    foreach ($linha in $linhas) {
        Write-Host $linha -ForegroundColor Red
    }
    Write-Host ""
    exit 1
}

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

function Porta-Em-Uso([int]$porta) {
    try {
        $escutas = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        foreach ($escuta in $escutas) {
            if ($escuta.Port -eq $porta) { return $true }
        }
    } catch { }
    return $false
}

function Ler-Env([string]$arquivo, [string]$chave, [string]$padrao) {
    if (Test-Path $arquivo) {
        foreach ($linha in Get-Content $arquivo -Encoding UTF8) {
            if ($linha -match ('^\s*' + $chave + '\s*=\s*(.*)$')) {
                $valor = $Matches[1].Trim().Trim('"')
                if ($valor -ne "") { return $valor }
            }
        }
    }
    return $padrao
}

function Espaco-Livre-Mb([string]$pasta) {
    try {
        $raiz = [System.IO.Path]::GetPathRoot($pasta)
        $disco = New-Object System.IO.DriveInfo($raiz)
        return [int]($disco.AvailableFreeSpace / 1MB)
    } catch {
        return -1
    }
}

function Hash-Lock([string]$pasta) {
    $lock = Join-Path $pasta "package-lock.json"
    if (-not (Test-Path $lock)) { return "sem-lock" }

    try {
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $bytes = [System.IO.File]::ReadAllBytes($lock)
            return ([System.BitConverter]::ToString($sha.ComputeHash($bytes))).Replace("-", "")
        } finally {
            $sha.Clear()
        }
    } catch {
        return "indisponivel"
    }
}

function Pacotes-Presentes([string]$pasta) {
    $pacote  = Join-Path $pasta "package.json"
    $modulos = Join-Path $pasta "node_modules"

    if (-not (Test-Path $pacote)) { return $false }

    try {
        $json = Get-Content -Path $pacote -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {
        return $false
    }

    foreach ($grupo in @($json.dependencies, $json.devDependencies)) {
        if ($null -eq $grupo) { continue }
        foreach ($item in $grupo.PSObject.Properties) {
            $arquivo = Join-Path $modulos (($item.Name -replace "/", "\") + "\package.json")
            if (-not (Test-Path $arquivo)) { return $false }
        }
    }
    return $true
}

function Dependencias-Completas([string]$pasta) {
    $marcador = Join-Path $pasta "node_modules\.instalado"
    if (-not (Test-Path $marcador)) { return $false }

    $salvo = Get-Content -Path $marcador -Raw -ErrorAction SilentlyContinue
    if ($null -eq $salvo) { return $false }
    if ($salvo.Trim() -ne (Hash-Lock $pasta)) { return $false }

    return (Pacotes-Presentes $pasta)
}

function Instalar-Dependencias([string]$pasta, [string]$nome) {
    Write-Host "Instalando as dependencias $nome (pode levar alguns minutos). Nao feche esta janela..." -ForegroundColor Cyan

    if ($pasta -match "OneDrive") {
        Write-Host "Aviso: o projeto esta dentro do OneDrive. A sincronizacao pode corromper a instalacao." -ForegroundColor Yellow
    }

    $livre = Espaco-Livre-Mb $pasta
    if ($livre -ge 0 -and $livre -lt 1500) {
        Write-Host "Pouco espaco no disco: so $livre MB livres. Libere pelo menos 1,5 GB e tente de novo." -ForegroundColor Red
        return 1
    }

    Remove-Item -Path (Join-Path $pasta "node_modules\.instalado") -Force -ErrorAction SilentlyContinue

    $opcoes = @("--no-audit", "--no-fund", "--loglevel=error", "--fetch-retries=5", "--fetch-retry-mintimeout=2000")
    $codigo = 1

    Push-Location $pasta
    try {
        if (Test-Path "package-lock.json") {
            npm.cmd ci @opcoes | Out-Host
            $codigo = $LASTEXITCODE
        }
        if ($codigo -ne 0) {
            if (Test-Path "package-lock.json") {
                Write-Host "O 'npm ci' nao deu certo. Tentando de outro jeito (npm install)..." -ForegroundColor Yellow
            }
            npm.cmd install @opcoes | Out-Host
            $codigo = $LASTEXITCODE
        }
    } finally {
        Pop-Location
    }

    if ($codigo -ne 0) { return $codigo }

    if (-not (Pacotes-Presentes $pasta)) {
        Write-Host "O npm terminou, mas ainda faltam pacotes na pasta node_modules." -ForegroundColor Red
        return 1
    }

    Set-Content -Path (Join-Path $pasta "node_modules\.instalado") -Value (Hash-Lock $pasta) -Encoding ASCII
    return 0
}

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host " Iniciador Completo do JuridicoProApp" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host ""

# ---------------------------------------------------------------------------
# 1. Verificar MySQL
# ---------------------------------------------------------------------------

$arquivoEnv = Join-Path $pastaBackend ".env"
$modeloEnv  = Join-Path $pastaBackend ".env.example"

$fonteEnv = $modeloEnv
if (Test-Path $arquivoEnv) { $fonteEnv = $arquivoEnv }

$hostDb  = Ler-Env $fonteEnv "DB_HOST" "127.0.0.1"
$portaDb = [int](Ler-Env $fonteEnv "DB_PORT" "3306")

$mysqlComando = Get-Command mysql -ErrorAction SilentlyContinue
$mysqlServico = Get-Service -Name "MySQL*" -ErrorAction SilentlyContinue
$mysqlPorta   = Testar-PortaMysql $hostDb $portaDb

if (-not $mysqlPorta) {
    if ($hostDb -eq "127.0.0.1" -or $hostDb -eq "localhost") {
        $parados = @(Get-Service -Name "MySQL*" -ErrorAction SilentlyContinue |
            Where-Object { $_.Status -ne "Running" })

        foreach ($servico in $parados) {
            Write-Host "MySQL desligado. Tentando ligar o servico $($servico.Name)..." -ForegroundColor Yellow
            try { Start-Service -Name $servico.Name -ErrorAction Stop } catch { }
        }

        if ($parados.Count -gt 0) {
            for ($i = 0; $i -lt 20; $i++) {
                if (Testar-PortaMysql $hostDb $portaDb 500) { break }
                Start-Sleep -Milliseconds 500
            }
        }
    }
    $mysqlPorta = Testar-PortaMysql $hostDb $portaDb
}

if (-not ($mysqlComando -or $mysqlServico -or $mysqlPorta)) {
    Falhar @(
        "[AVISO] MySQL nao foi detectado em execucao ou instalado neste computador.",
        "",
        "Orientacoes para instalacao e configuracao do MySQL:",
        "  1. Baixe o 'MySQL Installer' oficial em: https://dev.mysql.com/downloads/installer/",
        "  2. Instale o produto 'MySQL Server' (versao 8.0 ou superior recomendada).",
        "  3. Durante a instalacao, defina a porta padrao (3306) e guarde a senha do usuario 'root'.",
        "  4. Certifique-se de que o servico do MySQL esteja iniciado (Win + R -> services.msc)."
    )
}
Marcar "MySQL conferido e ativo"

# ---------------------------------------------------------------------------
# 2. Instalar Dependências (Raiz e Backend)
# ---------------------------------------------------------------------------

if (-not (Dependencias-Completas $pastaRaiz)) {
    if ((Instalar-Dependencias $pastaRaiz "do projeto (raiz)") -ne 0) {
        Falhar @(
            "[ERRO] Falha ao instalar dependencias na pasta raiz.",
            "Verifique sua conexao com a internet e espaco em disco."
        )
    }
    Marcar "Dependências da raiz instaladas"
} else {
    Marcar "Dependências da raiz já estavam atualizadas"
}

if (-not (Dependencias-Completas $pastaBackend)) {
    if ((Instalar-Dependencias $pastaBackend "do backend") -ne 0) {
        Falhar @(
            "[ERRO] Falha ao instalar dependencias na pasta backend.",
            "Verifique sua conexao com a internet e espaco em disco."
        )
    }
    Marcar "Dependências do backend instaladas"
} else {
    Marcar "Dependências do backend já estavam atualizadas"
}

# ---------------------------------------------------------------------------
# 3. Configuração de Senha do MySQL (.env)
# ---------------------------------------------------------------------------

$precisaSenha = (-not (Test-Path $arquivoEnv)) -or
    (Select-String -Path $arquivoEnv -Pattern "troque_pela_sua_senha" -Quiet)

if ($precisaSenha) {
    Write-Host ""
    Write-Host "Primeira vez: configurando o acesso ao banco de dados MySQL." -ForegroundColor Yellow
    $segura = Read-Host "Digite a senha do MySQL (se nao tiver senha, apenas aperte Enter)" -AsSecureString
    $senha  = (New-Object System.Net.NetworkCredential("", $segura)).Password

    $aspas = '"'
    if ($senha.Contains('"')) { $aspas = [string][char]96 }
    $linhaSenha = "DB_PASSWORD=" + $aspas + $senha + $aspas

    $origem = $modeloEnv
    if (Test-Path $arquivoEnv) { $origem = $arquivoEnv }

    $linhas = foreach ($linha in Get-Content $origem -Encoding UTF8) {
        if ($linha -match "^DB_PASSWORD=") { $linhaSenha } else { $linha }
    }

    [System.IO.File]::WriteAllLines($arquivoEnv, [string[]]$linhas, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "Configuracao salva em backend\.env." -ForegroundColor Green
}

# ---------------------------------------------------------------------------
# 4. Iniciar Serviços (API, IA, Frontend)
# ---------------------------------------------------------------------------

$portaApi = [int](Ler-Env $fonteEnv "PORT" "3000")

if (Porta-Em-Uso $portaApi) {
    Falhar @(
        "A porta $portaApi (API) ja esta em uso.",
        "Feche outras instancias do sistema e tente de novo."
    )
}
if (Porta-Em-Uso 4200) {
    Falhar @(
        "A porta 4200 (Frontend Angular) ja esta em uso.",
        "Feche outras instancias do sistema e tente de novo."
    )
}

Write-Host "Iniciando a API (Express + MySQL)..." -ForegroundColor Cyan
$api = Start-Process -FilePath "node" -ArgumentList "server.js" `
    -WorkingDirectory $pastaBackend -NoNewWindow -PassThru

$apiPronta = $false
for ($i = 0; $i -lt 150; $i++) {
    if ($api.HasExited) { break }
    if (Porta-Em-Uso $portaApi) { $apiPronta = $true; break }
    Start-Sleep -Milliseconds 200
}

if (-not $apiPronta) {
    if (-not $api.HasExited) { Stop-Process -Id $api.Id -Force }
    Falhar @(
        "A API nao conseguiu iniciar. Verifique as credenciais no arquivo backend\.env."
    )
}
Marcar "API pronta em http://127.0.0.1:$portaApi"

$servidor = $null
$exeIa = Join-Path $pastaIa "servidor.exe"

if (-not (Test-Path $exeIa)) {
    Write-Host "servidor.exe nao encontrado: o sistema abrira sem a sugestao da IA." -ForegroundColor Yellow
} elseif (-not [Environment]::Is64BitOperatingSystem) {
    Write-Host "O servidor da IA requer Windows de 64 bits." -ForegroundColor Yellow
} elseif (Porta-Em-Uso 8080) {
    Write-Host "A porta 8080 ja esta em uso. Servidor de IA nao iniciado." -ForegroundColor Yellow
} else {
    Get-ChildItem -Path (Join-Path $pastaIa "*") -Include "*.exe", "*.dll" -ErrorAction SilentlyContinue |
        Unblock-File -ErrorAction SilentlyContinue

    Write-Host "Iniciando o servidor da IA (C++)..." -ForegroundColor Cyan
    try {
        $servidor = Start-Process -FilePath $exeIa -WorkingDirectory $pastaIa `
            -NoNewWindow -PassThru -ErrorAction Stop

        Start-Sleep -Milliseconds 500
        if ($servidor.HasExited) {
            Write-Host "O servidor da IA fechou logo ao abrir. O sistema funcionara sem a IA." -ForegroundColor Yellow
            $servidor = $null
        }
    } catch {
        Write-Host "Nao foi possivel abrir o servidor da IA: $($_.Exception.Message)" -ForegroundColor Yellow
        $servidor = $null
    }
}
Marcar "Servidor de IA conferido"

try {
    Set-Location $PSScriptRoot
    Marcar "Iniciando o Frontend Angular..."
    Write-Host "Acesse o sistema no navegador em: http://localhost:4200" -ForegroundColor Green

    $angular = Join-Path $PSScriptRoot "node_modules\@angular\cli\bin\ng.js"
    if (Test-Path $angular) {
        node $angular serve
    } else {
        npx.cmd ng serve
    }
}
finally {
    foreach ($processo in @($api, $servidor)) {
        if ($processo -and -not $processo.HasExited) {
            Stop-Process -Id $processo.Id -Force
        }
    }
    Write-Host "Todos os servicos foram encerrados." -ForegroundColor Cyan
}