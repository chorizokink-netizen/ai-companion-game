# Run from the existing checked-out workflow; nothing is installed.
param([switch]$InventoryOnly)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$repo = Join-Path (Split-Path $root) 'quiet-neural-pack-v4'
$neural = Join-Path (Split-Path $root) 'quiet-call-neural-rt\server\neural-stream'
$python = Join-Path $neural '.local\python\python.exe'
$landmarker = Join-Path $neural 'models\ampixa\common\face_landmarker.task'
$env:PYTHONPATH = "$root\muse-deps;$root"
$env:PYTHONUTF8 = '1'
if (Get-Process -Id 18844,28664 -ErrorAction SilentlyContinue) { throw 'Existing workflow process IDs are live; inspect before taking over' }
$active = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {
    $_.CommandLine -match '(musetalk_tune|pack_v3|evaluate_v3|resume_v3)\.py' -and $_.CommandLine -match 'quiet-lipsync-v2'
})
if ($active.Count) { throw 'Existing render or audit subprocess is active' }
$args0 = @('-u',"$root\resume_v3.py",'--work',$root,'--repo',$repo,'--musetalk',"$root\MuseTalk",
    '--weights',"$root\models",'--deps',"$root\muse-deps",'--landmarker',$landmarker,'--out',"$root\speech-v3-resume")
if ($InventoryOnly) { $args0 += '--inventory-only' }
$ErrorActionPreference = 'Continue'
& $python @args0
$nativeCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($nativeCode -ne 0) { throw "Resume failed (exit $nativeCode)" }
