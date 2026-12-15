#requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

function Install-PcPackage {
    param([string]$Name, [string]$Id)
    try { return (Find-PcExecutable -Name $Name) } catch {}
    $winget = Get-Command winget.exe -CommandType Application -ErrorAction SilentlyContinue
    if (-not $winget) { throw 'Потрібен App Installer з Microsoft Store. Встановіть або оновіть його, тоді повторіть.' }
    Write-Host "Встановлення: $Id"
    & $winget.Source install --id $Id --exact --source winget --accept-package-agreements --accept-source-agreements | Out-Host
    try { return (Find-PcExecutable -Name $Name) }
    catch { throw "Не вдалося знайти $Name після winget. Якщо інсталяція завершилась, відкрийте новий PowerShell і повторіть." }
}

$child = $null
try {
    $node = Install-PcPackage 'node.exe' 'OpenJS.NodeJS.LTS'
    function Test-PcNodeVersion([string]$Path) {
        $version = [string](& $Path --version)
        return ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+\.\d+\.\d+)' -and [version]($Matches[1]) -ge [version]'22.15.0')
    }
    if (-not (Test-PcNodeVersion $node)) {
        $winget = Get-Command winget.exe -CommandType Application -ErrorAction SilentlyContinue
        if (-not $winget) { throw 'Для оновлення Node.js потрібен App Installer з Microsoft Store.' }
        & $winget.Source upgrade --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements | Out-Host
        $node = Find-PcExecutable -Name 'node.exe'
        if (-not (Test-PcNodeVersion $node)) { throw 'Потрібен Node.js LTS версії 22.15 або новіший. Оновіть його через winget upgrade --id OpenJS.NodeJS.LTS --exact.' }
    }
    $ollama = Install-PcPackage 'ollama.exe' 'Ollama.Ollama'
    $null = Install-PcPackage 'cloudflared.exe' 'Cloudflare.cloudflared'

    $envPath = Join-Path $PSScriptRoot '.env'
    if (-not (Test-Path -LiteralPath $envPath)) {
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        $token = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
        $template = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '.env.example'))
        $data = [Text.Encoding]::UTF8.GetBytes($template.Replace('__GENERATE_ACCESS_TOKEN__', $token))
        # CreateNew protects a configuration created by another install in parallel.
        $file = [IO.File]::Open($envPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try { $file.Write($data, 0, $data.Length) } finally { $file.Dispose() }
    }

    $cfg = & $node -e 'const fs=require("node:fs"),u=require("node:util");const c=u.parseEnv(fs.readFileSync(process.argv[1],"utf8"));if(!/^[a-f0-9]{64}$/i.test(c.ACCESS_TOKEN??"")||!/^[a-z0-9][a-z0-9_.-]*:[a-z0-9][a-z0-9_.-]*$/i.test(c.MODEL??"")||c.OLLAMA_URL!=="http://127.0.0.1:11434"||c.PROVIDER!=="ollama"){process.exit(1)}console.log(c.MODEL)' $envPath
    if ($LASTEXITCODE -ne 0 -or -not $cfg) {
        throw 'Наявний .env не змінено. Перевірте токен, модель і локальну адресу за шаблоном .env.example.'
    }
    Set-PcOllamaEnvironment
    function Test-LocalOllama {
        try {
            $result = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/version' -TimeoutSec 2
            return ($null -ne $result -and $null -ne $result.PSObject.Properties['version'] -and $result.version -match '^\d+\.\d+')
        } catch { return $false }
    }
    if (-not (Test-LocalOllama)) {
        $child = Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden -PassThru
        $deadline = (Get-Date).AddSeconds(30)
        while (-not (Test-LocalOllama)) {
            if ((Get-Date) -ge $deadline -or $child.HasExited) { throw 'Ollama не запустилась на 127.0.0.1:11434.' }
            Start-Sleep -Milliseconds 500
        }
    }
    Assert-PcOllamaLoopback
    Write-Host "Завантаження моделі: $cfg"
    & $ollama pull $cfg
    if ($LASTEXITCODE -ne 0) { throw 'Не вдалося завантажити модель. Перевірте інтернет і вільне місце, потім повторіть.' }
    Write-Host 'Готово. Для запуску виконайте start.ps1.'
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    if ($null -ne $child) {
        if (-not $child.HasExited) { Stop-Process -InputObject $child -ErrorAction SilentlyContinue }
        $child.Dispose()
    }
}
