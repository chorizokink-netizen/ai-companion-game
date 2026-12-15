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

function Assert-PcNotLinked {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (Test-Path -LiteralPath $Path) {
        $item = Get-Item -LiteralPath $Path -Force
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw 'A PC-server configuration or runtime path is a link. Use a private, regular folder.'
        }
    }
}

function Assert-PcPrivateEnv {
    param([Parameter(Mandatory = $true)][string]$Path)
    Assert-PcNotLinked $Path
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'Private .env file missing. Run install.ps1.' }
    $self = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $trusted = @($self.Value, 'S-1-5-18', 'S-1-5-32-544') # Owner, SYSTEM and local Administrators.
    $acl = Get-Acl -LiteralPath $Path -ErrorAction Stop
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $trusted) {
        throw 'The .env owner is not trusted. Move the project into your private user folder.'
    }
    $contents = [Security.AccessControl.FileSystemRights]'ReadData,WriteData,AppendData,Delete,ChangePermissions,TakeOwnership'
    foreach ($rule in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
        if ($rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band $contents) -ne 0 -and
            $rule.IdentityReference.Value -notin $trusted) {
            throw 'Other accounts can access .env. Restrict its Windows file permissions before using the token.'
        }
    }
}

function New-PcPrivateEnv {
    param([string]$Path, [byte[]]$Data)
    $id = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = New-Object Security.AccessControl.FileSecurity
    $acl.SetOwner($id)
    $acl.SetAccessRuleProtection($true, $false)
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($id, 'FullControl', 'Allow'))
    # Set the ACL on creation so it is never inherited from a shared parent.
    $file = [IO.FileStream]::new($Path, [IO.FileMode]::CreateNew, [Security.AccessControl.FileSystemRights]::Write,
        [IO.FileShare]::None, 4096, [IO.FileOptions]::None, $acl)
    try { $file.Write($Data, 0, $Data.Length) } finally { $file.Dispose() }
}
