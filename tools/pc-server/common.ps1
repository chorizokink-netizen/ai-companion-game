function Find-PcExecutable {
    param([Parameter(Mandatory = $true)][string]$Name)
    $known = @()
    foreach ($base in @($env:LOCALAPPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        if (-not $base) { continue }
        foreach ($sub in @('Programs\Ollama', 'Programs\nodejs', 'nodejs', 'Ollama', 'cloudflared', 'Microsoft\WinGet\Links', 'WinGet\Links')) {
            $known += Join-Path (Join-Path $base $sub) $Name
        }
    }
    foreach ($base in @([Environment]::GetEnvironmentVariable('Path', 'User'), [Environment]::GetEnvironmentVariable('Path', 'Machine'))) {
        foreach ($dir in ($base -split ';')) {
            if ($dir) { $known += Join-Path ([Environment]::ExpandEnvironmentVariables($dir.Trim('"'))) $Name }
        }
    }
    $cmd = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { $known += $cmd.Source }
    foreach ($file in $known) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { return $file }
    }
    throw "Executable not found: $Name"
}

function Set-PcOllamaEnvironment {
    $env:OLLAMA_HOST = '127.0.0.1:11434'
    $env:OLLAMA_CONTEXT_LENGTH = '4096'
    $env:OLLAMA_NUM_PARALLEL = '1'
    $env:OLLAMA_MAX_LOADED_MODELS = '1'
    $env:OLLAMA_NO_CLOUD = '1'
}

function Assert-PcOllamaLoopback {
    # Never reuse an Ollama listener exposed to the LAN. Inspect every binding
    # because a wildcard IPv6 listener may accept IPv4-mapped addresses too.
    $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -eq 11434 })
    foreach ($listener in $listeners) {
        if ($listener.LocalAddress -notin @('127.0.0.1', '::1')) {
            throw 'Ollama port 11434 is not loopback-only. Close that Ollama process before continuing.'
        }
    }
}
