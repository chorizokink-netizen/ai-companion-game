param([switch]$SetupOnly)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$homeDir=if($env:QUIET_CALL_HOME){$env:QUIET_CALL_HOME}else{Join-Path $env:LOCALAPPDATA 'QuietHomeCall'}
New-Item $homeDir -ItemType Directory -Force | Out-Null
function Find-Exe([string]$name,[string[]]$paths) {
  $cmd=Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) {return $cmd.Source}
  foreach ($p in $paths) { if($p -and (Test-Path -LiteralPath $p -PathType Leaf)){return $p} }
  return $null
}
function Require-Exit([string]$step) {
  if($LASTEXITCODE -ne 0){throw "$step failed (exit $LASTEXITCODE)"}
}
function Install-App([string]$id) {
  if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) {
    throw "Install App Installer from Microsoft Store and run this file again (WinGet is missing)."
  }
  & winget.exe install --id $id --exact --source winget --accept-package-agreements --accept-source-agreements --disable-interactivity
  Require-Exit "WinGet $id"
  $env:Path=[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')+';'+$env:Path
}
function Download-Checked([string]$url,[string]$sha,[string]$dest) {
  if((Test-Path -LiteralPath $dest) -and (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -ieq $sha){return}
  $tmp=$dest+'.'+[guid]::NewGuid().ToString('N')+'.part'
  try {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $tmp -TimeoutSec 120
    if((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ine $sha){throw 'Unexpected cloudflared checksum'}
    Move-Item -LiteralPath $tmp -Destination $dest -Force
  } finally {Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue}
}
$node=Find-Exe 'node.exe' @("$env:ProgramFiles\nodejs\node.exe")
if($node){$major=& $node -p "process.versions.node.split('.')[0]"; if($major -lt 24){$node=$null}}
if(!$node){Install-App 'OpenJS.NodeJS.LTS'; $node=Find-Exe 'node.exe' @("$env:ProgramFiles\nodejs\node.exe"); if(!$node -or (& $node -p "process.versions.node.split('.')[0]") -lt 24){throw 'Node.js 24 LTS or newer is required'}}
# Only ws is needed for the loopback server. Use the same distribution as CI,
# verify npm's lockfile integrity, and do not run any package install scripts.
$locked = & $node -p "JSON.stringify(require('./package-lock.json').packages['node_modules/ws'])"
Require-Exit 'Read WebSocket lock'
$dep=$locked | ConvertFrom-Json
if (!$dep -or $dep.version -notmatch '^\d+\.\d+\.\d+$' -or
    $dep.resolved -cne ('https://registry.npmjs.org/ws/-/ws-'+$dep.version+'.tgz') -or
    $dep.integrity -notmatch '^sha512-[A-Za-z0-9+/]+={0,2}$') {throw 'Invalid locked WebSocket dependency'}
$installed='node_modules\ws\package.json'
$installedVersion=if(Test-Path -LiteralPath $installed){(Get-Content -LiteralPath $installed -Raw|ConvertFrom-Json).version}
if($installedVersion -cne $dep.version) {
  $scratch=Join-Path $homeDir ('ws-install-'+[guid]::NewGuid().ToString('N'))
  $archive=Join-Path $scratch 'ws.tgz'
  $unpacked=Join-Path $scratch 'ws'
  New-Item $unpacked -ItemType Directory -Force | Out-Null
  $backup=$null
  try {
    Invoke-WebRequest -UseBasicParsing -Uri $dep.resolved -OutFile $archive -TimeoutSec 60
    $bytes=[IO.File]::ReadAllBytes($archive)
    $sha=[Security.Cryptography.SHA512]::Create()
    try {$integrity='sha512-'+[Convert]::ToBase64String($sha.ComputeHash($bytes))} finally {$sha.Dispose()}
    if($integrity -cne $dep.integrity){throw 'WebSocket package checksum mismatch'}
    $entries=& tar.exe -tzf $archive
    Require-Exit 'List WebSocket package'
    if(!$entries -or @($entries|Where-Object {$_ -notmatch '^package/[A-Za-z0-9_.\-/]+$' -or $_ -match '(^|/)\.\.(/|$)'}).Count){throw 'Unsafe WebSocket package path'}
    & tar.exe -xzf $archive -C $unpacked --strip-components=1
    Require-Exit 'Install locked WebSocket package'
    if((Get-Content -LiteralPath (Join-Path $unpacked 'package.json') -Raw|ConvertFrom-Json).version -cne $dep.version){throw 'WebSocket package version mismatch'}
    New-Item 'node_modules' -ItemType Directory -Force | Out-Null
    if(Test-Path -LiteralPath 'node_modules\ws'){
      $backup=Join-Path $scratch 'prior-ws'
      Move-Item -LiteralPath 'node_modules\ws' -Destination $backup
    }
    try {Move-Item -LiteralPath $unpacked -Destination 'node_modules\ws'}
    catch {if($backup -and !(Test-Path -LiteralPath 'node_modules\ws')){Move-Item -LiteralPath $backup -Destination 'node_modules\ws'};throw}
  } finally {Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue}
}
$ollama=$env:QUIET_CALL_OLLAMA
if(!$ollama){$ollama=Find-Exe 'ollama.exe' @("$env:LOCALAPPDATA\Programs\Ollama\ollama.exe")}
if(!$ollama){Install-App 'Ollama.Ollama'; $ollama=Find-Exe 'ollama.exe' @("$env:LOCALAPPDATA\Programs\Ollama\ollama.exe")}
if(!$ollama -or !(Test-Path -LiteralPath $ollama -PathType Leaf)){throw 'Ollama not found'}
$python=$env:QUIET_CALL_PIPER_PYTHON
if(!$python){
  $python=Join-Path $homeDir 'piper\Scripts\python.exe'
  if(!(Test-Path -LiteralPath $python)) {
    $py=Find-Exe 'py.exe' @()
    $found=$false
    if($py){& $py -3.12 -c "import sys" 2>$null; $found=($LASTEXITCODE -eq 0)}
    if(!$found){Install-App 'Python.Python.3.12'}
    $py=Find-Exe 'py.exe' @("$env:LOCALAPPDATA\Programs\Python\Launcher\py.exe")
    if(!$py){throw 'Python 3.12 launcher not found'}
    & $py -3.12 -m venv (Join-Path $homeDir 'piper')
    Require-Exit 'Python virtual environment'
  }
}
$pythonDeps = & $python -c "import importlib.metadata as m; d={x.metadata['Name'].lower():x.version for x in m.distributions() if x.metadata['Name']}; print('ready' if d.get('piper-tts')=='1.9.2' and d.get('qrcode')=='8.2' else 'install')"
if($LASTEXITCODE -ne 0 -or $pythonDeps -ne 'ready'){
  & $python -m pip --disable-pip-version-check install 'piper-tts==1.9.2' 'qrcode==8.2'
  Require-Exit 'Piper / QR dependencies'
}
$voice=$env:QUIET_CALL_MODEL
if(!$voice) {
  $voiceDir=Join-Path $homeDir 'voices'
  New-Item $voiceDir -ItemType Directory -Force | Out-Null
  $voice=Join-Path $voiceDir 'uk_UA-ukrainian_tts-medium.onnx'
  if(!(Test-Path -LiteralPath $voice) -or !(Test-Path -LiteralPath ($voice+'.json'))){
    & $python -m piper_tts.download_voices --data-dir $voiceDir 'uk_UA-ukrainian_tts-medium'
    Require-Exit 'Ukrainian Piper voice download'
  }
}
if(!(Test-Path -LiteralPath $voice) -or !(Test-Path -LiteralPath ($voice+'.json'))){throw 'Incomplete Piper voice'}
if($env:PROCESSOR_ARCHITECTURE -eq 'ARM64'){
  $cloud=Find-Exe 'cloudflared.exe' @()
  if(!$cloud){Install-App 'Cloudflare.cloudflared'; $cloud=Find-Exe 'cloudflared.exe' @("$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe")}
} elseif($env:PROCESSOR_ARCHITECTURE -eq 'AMD64'){
  $cloud=Join-Path $homeDir 'cloudflared-2026.12.0.exe'
  Download-Checked 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-windows-amd64.exe' 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba' $cloud
} else {throw '64-bit Windows is required'}
if(!$cloud -or !(Test-Path -LiteralPath $cloud)){throw 'cloudflared was not installed'}
if($SetupOnly){Write-Host 'Setup complete';exit 0}
$env:QUIET_CALL_OLLAMA_EXE=$ollama
$env:QUIET_CALL_PYTHON_EXE=$python
$env:QUIET_CALL_PIPER_MODEL=$voice
$env:QUIET_CALL_CLOUDFLARED_EXE=$cloud
& $node 'tools\run-call-server.mjs'
exit $LASTEXITCODE
