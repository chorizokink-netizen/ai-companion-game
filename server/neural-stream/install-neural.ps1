param([switch] $Plan)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$manifest = Get-Content -Raw -LiteralPath windows-artifacts.json | ConvertFrom-Json
if ($Plan) {
    Get-Content -Raw -LiteralPath windows-artifacts.json
    exit 0
}
if (-not [Environment]::Is64BitOperatingSystem -or
    ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -and $env:PROCESSOR_ARCHITEW6432 -ne 'AMD64')) {
    throw 'The packaged Ampixa runtime requires Windows x64.'
}
$nvidia = Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue
if (-not $nvidia) {
    throw 'No NVIDIA driver detected. Install a supported RTX driver and run this installer again.'
}
& $nvidia.Source --query-gpu=name,memory.total,driver_version --format=csv,noheader
if ($LASTEXITCODE -ne 0) { throw 'The NVIDIA driver is not working.' }

$local = Join-Path $PSScriptRoot '.local'
$dest = Join-Path $local 'python'
$null = New-Item -ItemType Directory -Force -Path $local
$setupLock = $null
$staging = $null
$code = 1

function Get-VerifiedArtifact($artifact, [string] $out) {
    if (-not ([Uri]$artifact.url).IsAbsoluteUri -or ([Uri]$artifact.url).Scheme -ne 'https') {
        throw 'Bootstrap artifacts require HTTPS.'
    }
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Write-Host "Downloading and verifying $([IO.Path]::GetFileName(([Uri]$artifact.url).AbsolutePath))"
    Invoke-WebRequest -UseBasicParsing -Uri $artifact.url -OutFile $out -MaximumRedirection 0 -TimeoutSec 120
    if ((Get-Item -LiteralPath $out).Length -ne $artifact.bytes -or
        (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash -ne $artifact.sha256) {
        throw "Unverified download: $out"
    }
}

try {
    $setupLock = [IO.File]::Open((Join-Path $local 'setup.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    $staging = Join-Path $local ('stage-' + [Guid]::NewGuid().ToString('N'))
    $marker = Join-Path $dest 'ampixa-runtime.lock'
    $lockState = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'windows-artifacts.json') -Algorithm SHA256).Hash
    $lockState += '/' + (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'requirements.txt') -Algorithm SHA256).Hash
    $lockState += '/' + (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'install_neural.py') -Algorithm SHA256).Hash
    $currentPy = Join-Path $dest 'python.exe'
    if ((Test-Path -LiteralPath $marker) -and (Test-Path -LiteralPath $currentPy) -and
        (Get-Content -LiteralPath $marker -Raw).Trim() -eq $lockState) {
        & $currentPy -I (Join-Path $PSScriptRoot 'install_neural.py') --models-only
        if ($LASTEXITCODE -ne 0) { throw 'Model verification or repair failed.' }
        Write-Host 'The local runtime and models are ready. Run start-neural.bat.'
        $code = 0
    } else {
        $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($PSScriptRoot))
        if ($drive.AvailableFreeSpace -lt 12GB) { throw 'Allow at least 12 GiB free disk space for CUDA and the staged install.' }
        $null = New-Item -ItemType Directory -Path $staging
        $interpreter = Join-Path $staging 'python'
        $pythonZip = Join-Path $staging 'python.zip'
        $pipZip = Join-Path $staging 'pip.zip'
        $site = Join-Path $interpreter 'Lib\site-packages'
        Get-VerifiedArtifact $manifest.bootstrap.python $pythonZip
        Expand-Archive -LiteralPath $pythonZip -DestinationPath $interpreter
        Get-VerifiedArtifact $manifest.bootstrap.pip $pipZip
        Expand-Archive -LiteralPath $pipZip -DestinationPath $site
        # The embeddable distribution is intentionally isolated. Add only its own wheels and this service.
        @('python312.zip', '.', 'Lib\site-packages', '..\..', 'import site') |
            Set-Content -LiteralPath (Join-Path $interpreter 'python312._pth') -Encoding Ascii
        $py = Join-Path $interpreter 'python.exe'
        & $py -I (Join-Path $PSScriptRoot 'install_neural.py')
        if ($LASTEXITCODE -ne 0) { throw 'Ampixa runtime setup or verification failed.' }
        Set-Content -LiteralPath (Join-Path $interpreter 'ampixa-runtime.lock') -Value $lockState -Encoding Ascii
        $backup = Join-Path $staging 'previous-python'
        if (Test-Path -LiteralPath $dest) { Move-Item -LiteralPath $dest -Destination $backup }
        try {
            Move-Item -LiteralPath $interpreter -Destination $dest
            # Verify sibling imports with the final relative paths, not only in the staging tree.
            & (Join-Path $dest 'python.exe') -I -c "import aiohttp, aiortc, av, media_pipeline, ampixa_talkinghead, qrcode"
            if ($LASTEXITCODE -ne 0) { throw 'Final embedded Python import check failed.' }
        } catch {
            if (Test-Path -LiteralPath $dest) { Remove-Item -Recurse -Force -LiteralPath $dest }
            if (Test-Path -LiteralPath $backup) { Move-Item -LiteralPath $backup -Destination $dest }
            throw
        }
        Write-Host 'The CUDA runtime and SHA-256 verified models are ready. Run start-neural.bat.'
        $code = 0
    }
} catch {
    Write-Error -ErrorAction Continue $_
} finally {
    if ($staging -and (Test-Path -LiteralPath $staging)) {
        Remove-Item -Force -Recurse -LiteralPath $staging -ErrorAction SilentlyContinue
    }
    if ($setupLock) { $setupLock.Dispose() }
}
exit $code
