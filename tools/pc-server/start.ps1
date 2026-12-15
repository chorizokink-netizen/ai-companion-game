#requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

function Start-PcChild {
    param([string]$File, [string]$Arguments, [switch]$Capture, [switch]$TunnelEnvironment)
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $File
    $info.Arguments = $Arguments
    $info.WorkingDirectory = $PSScriptRoot
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $Capture.IsPresent
    $info.RedirectStandardError = $Capture.IsPresent
    if ($TunnelEnvironment) {
        foreach ($key in @($info.EnvironmentVariables.Keys)) {
            if ($key -match '^(TUNNEL_|CLOUDFLARED_|ACCESS_TOKEN$|OPENAI_API_KEY$|ANTHROPIC_API_KEY$|GEMINI_API_KEY$)') { $info.EnvironmentVariables.Remove($key) }
        }
    }
    [System.Diagnostics.Process]::Start($info)
}

function Test-Ollama {
    try {
        $r = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/version' -TimeoutSec 2
        return [bool]($r.version -match '^\d+\.\d+\.\d+')
    } catch { return $false }
}

# Read both pipes asynchronously. Never print or save diagnostic output from
# cloudflared; only accept the generated HTTPS URL in its banner.
function Read-TunnelAddress {
    param([ref]$Pending, [System.IO.StreamReader]$Reader)
    if ($null -eq $Pending.Value -or -not $Pending.Value.IsCompleted) { return }
    $line = $Pending.Value.GetAwaiter().GetResult()
    if ($null -eq $line) { $Pending.Value = $null; return }
    $Pending.Value = $Reader.ReadLineAsync()
    if ($line -match '(?i)\|\s*(https://[a-z0-9-]+\.trycloudflare\.com)\s*\|') {
        return $Matches[1].ToLowerInvariant()
    }
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\TykhoVdoma-PcServer')
$locked = $false
$owned = New-Object 'System.Collections.Generic.List[System.Diagnostics.Process]'
$exitCode = 0
$runningStatus = $null
$tunnel = $null
try {
    try { $locked = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) {
        Write-Host 'Сервер уже запущено в цьому сеансі Windows.'
        return
    }

    Assert-PcPrivateEnv (Join-Path $PSScriptRoot '.env')
    $node = Find-PcExecutable -Name 'node.exe'
    $ollama = Find-PcExecutable -Name 'ollama.exe'
    $cloudflared = Find-PcExecutable -Name 'cloudflared.exe'
    $entry = Join-Path $PSScriptRoot 'pc-api.mjs'
    $portText = (& $node $entry --port | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $portText -notmatch '^[1-9]\d{0,4}$' -or [int]$portText -gt 65535) {
        throw 'Не вдалося перевірити .env. Запустіть install.ps1 або перевірте його налаштування.'
    }
    $port = [int]$portText
    $runtime = Join-Path $PSScriptRoot '.runtime'
    $status = Join-Path $runtime 'current-url.txt'
    Assert-PcNotLinked $runtime
    [void][System.IO.Directory]::CreateDirectory($runtime)
    Assert-PcNotLinked $status
    [System.IO.File]::WriteAllText($status, '')
    $runningStatus = $status

    Assert-PcOllamaLoopback
    if (-not (Test-Ollama)) {
        if (@(Get-NetTCPConnection -State Listen -LocalPort 11434 -ErrorAction SilentlyContinue).Count) {
            throw 'Порт 11434 уже зайнятий іншим процесом.'
        }
        Set-PcOllamaEnvironment
        $env:OLLAMA_DEBUG = 'false'
        $ownOllama = Start-PcChild -File $ollama -Arguments 'serve' -Capture
        $owned.Add($ownOllama)
        # Discard both streams. No upstream or model output is stored.
        [void]$ownOllama.StandardOutput.BaseStream.CopyToAsync([System.IO.Stream]::Null)
        [void]$ownOllama.StandardError.BaseStream.CopyToAsync([System.IO.Stream]::Null)
        $end = [DateTime]::UtcNow.AddSeconds(35)
        do {
            if ($ownOllama.HasExited) { throw 'Ollama не запустилася.' }
            Start-Sleep -Milliseconds 400
            $ollamaReady = Test-Ollama
        } until ($ollamaReady -or [DateTime]::UtcNow -ge $end)
        if (-not $ollamaReady) { throw 'Ollama не відповіла вчасно.' }
    }
    Assert-PcOllamaLoopback
    if (@(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue).Count) {
        throw "Порт $port уже зайнятий. Закрийте інший сервер гри або змініть PORT у .env."
    }

    $api = Start-PcChild -File $node -Arguments ('"' + $entry + '"') -Capture
    $owned.Add($api)
    [void]$api.StandardOutput.BaseStream.CopyToAsync([System.IO.Stream]::Null)
    [void]$api.StandardError.BaseStream.CopyToAsync([System.IO.Stream]::Null)
    $end = [DateTime]::UtcNow.AddSeconds(30)
    do {
        if ($api.HasExited) { throw 'Сервер гри не запустився. Перевірте .env і чи вільний порт.' }
        Start-Sleep -Milliseconds 400
        & $node $entry --probe
        $apiReady = ($LASTEXITCODE -eq 0)
    } until ($apiReady -or [DateTime]::UtcNow -ge $end)
    if (-not $apiReady) { throw 'Локальний сервер не пройшов перевірку токена. Тунель не відкрито.' }

    # An explicit empty config isolates the Quick Tunnel from any existing
    # personal Cloudflare configuration without removing or changing it.
    $config = Join-Path $runtime 'quick-tunnel.yml'
    Assert-PcNotLinked $config
    if (Test-Path -LiteralPath $config) {
        if ([System.IO.File]::ReadAllText($config).Trim() -ne '{}') {
            throw 'Unexpected Quick Tunnel config. The existing file was not changed.'
        }
    } else {
        $configFile = [IO.File]::Open($config, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try { $configFile.Write([byte[]](123,125,10), 0, 3) } finally { $configFile.Dispose() }
    }
    $arguments = "tunnel --config `"$config`" --no-autoupdate --protocol http2 --loglevel info --url http://127.0.0.1:$port"
    $tunnel = Start-PcChild -File $cloudflared -Arguments $arguments -Capture -TunnelEnvironment
    $owned.Add($tunnel)
    $stdout = $tunnel.StandardOutput.ReadLineAsync()
    $stderr = $tunnel.StandardError.ReadLineAsync()
    $address = ''
    $publicReady = $false
    $nextProbe = [DateTime]::UtcNow
    $end = [DateTime]::UtcNow.AddSeconds(105)
    do {
        if ($tunnel.HasExited -or $api.HasExited) { throw 'Тунель або сервер зупинився до перевірки зʼєднання.' }
        $outAddress = Read-TunnelAddress ([ref]$stdout) $tunnel.StandardOutput
        $errAddress = Read-TunnelAddress ([ref]$stderr) $tunnel.StandardError
        if (-not $address) {
            if ($errAddress) { $address = $errAddress }
            elseif ($outAddress) { $address = $outAddress }
        }
        if ($address -and [DateTime]::UtcNow -ge $nextProbe) {
            & $node $entry --probe $address
            if ($LASTEXITCODE -eq 0) { $publicReady = $true; break }
            $nextProbe = [DateTime]::UtcNow.AddSeconds(3)
        }
        Start-Sleep -Milliseconds 100
    } until ([DateTime]::UtcNow -ge $end)
    if (-not $publicReady) {
        throw 'Тунель не пройшов перевірку через інтернет. Перевірте мережу та спробуйте ще раз.'
    }

    [System.IO.File]::WriteAllText($status, $address + [Environment]::NewLine)
    Write-Host ''
    Write-Host ('=' * 68) -ForegroundColor Cyan
    Write-Host '  АДРЕСА ДЛЯ ГРИ НА ТЕЛЕФОНІ' -ForegroundColor Cyan
    Write-Host ("  " + $address) -ForegroundColor White -BackgroundColor DarkBlue
    Write-Host ('=' * 68) -ForegroundColor Cyan
    try {
        Set-Clipboard -Value $address
        Write-Host 'Адресу скопійовано в буфер обміну.'
    } catch { Write-Host 'Буфер обміну недоступний. Скопіюйте адресу з цього вікна або з .runtime/current-url.txt.' }
    Write-Host 'Не закривайте це вікно. Щоб зупинити сервер, натисніть Ctrl+C.'

    $ollamaMisses = 0
    $nextOllamaCheck = [DateTime]::UtcNow.AddSeconds(12)
    while ($true) {
        if ([DateTime]::UtcNow -ge $nextOllamaCheck) {
            $nextOllamaCheck = [DateTime]::UtcNow.AddSeconds(12)
            if (Test-Ollama) { $ollamaMisses = 0 } else { $ollamaMisses++ }
            if ($ollamaMisses -ge 2) { throw 'Ollama перестала відповідати. Планувальник повторить запуск, якщо його налаштовано.' }
        }
        foreach ($process in $owned) {
            if ($process.HasExited) { throw 'Один із компонентів сервера завершився. Планувальник повторить запуск, якщо його налаштовано.' }
        }
        $null = Read-TunnelAddress ([ref]$stdout) $tunnel.StandardOutput
        $null = Read-TunnelAddress ([ref]$stderr) $tunnel.StandardError
        Start-Sleep -Milliseconds 500
    }
} catch {
    Write-Host ('Помилка: ' + $_.Exception.Message) -ForegroundColor Red
    $exitCode = 1
} finally {
    # Never stop an already running Ollama instance or any unrelated process.
    for ($i = $owned.Count - 1; $i -ge 0; $i--) {
        $process = $owned[$i]
        try {
            if (-not $process.HasExited) { $process.Kill(); [void]$process.WaitForExit(3000) }
        } catch { } finally { $process.Dispose() }
    }
    if ($runningStatus) {
        try { [System.IO.File]::WriteAllText($runningStatus, '') } catch { }
    }
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
exit $exitCode
