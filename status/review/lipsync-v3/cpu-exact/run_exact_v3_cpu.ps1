param(
  [string]$Work = (Join-Path $env:USERPROFILE 'quiet-lipsync-v2'),
  [string]$Repo = (Join-Path $env:USERPROFILE 'quiet-neural-pack-v4'),
  [string]$Neural = (Join-Path $env:USERPROFILE 'quiet-call-neural-rt\server\neural-stream')
)
$ErrorActionPreference = 'Stop'
$py = Join-Path $Neural '.local\python\python.exe'
$landmark = Join-Path $Neural 'models\ampixa\common\face_landmarker.task'
$src = Join-Path $Work 'tune-hold\lead-p120'
$prior = Join-Path $Work 'tune-all-scores.json'
$script = Join-Path $PSScriptRoot 'teeth_unsharp.py'
$evaluator = Join-Path $Repo 'status\review\lipsync-v2\evaluate.py'
$out = Join-Path $Work 'teeth-cpu-v3-exact'
$ctl = Join-Path $Work 'teeth-cpu-v3-control'
foreach ($needed in @($py,$landmark,$src,$prior,$script,$evaluator)) {
    if (!(Test-Path -LiteralPath $needed)) { throw "Missing existing input: $needed (nothing installed)" }
}
$rows = @((Get-Content -LiteralPath $prior -Raw -Encoding UTF8 | ConvertFrom-Json).clips |
    Where-Object { $_.model -eq 'lead-p120' -and !$_.error })
if ($rows.Count -ne 20) { throw "Require exact 20 V3 utterances, got $($rows.Count)" }
foreach ($row in $rows) {
    $clip = Join-Path $src (Join-Path $row.portraitId $row.file)
    if ((Get-FileHash -LiteralPath $clip -Algorithm SHA256).Hash -ne $row.artifactSha256) {
        throw "V3 scored-input hash mismatch: $clip"
    }
}
$env:PYTHONPATH = (Join-Path $Work 'muse-deps') + ';' + $Work
$env:PYTHONUTF8 = '1'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:CUDA_VISIBLE_DEVICES = '-1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$ErrorActionPreference = 'Continue'
& $py -u $script --repo $Repo --input $src --out $ctl --landmarker $landmark --source-label 'Exact V3 no-op CPU control' --amount 0 --workers 3
$nativeCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($nativeCode -ne 0) { throw 'No-op CPU probe failed (no dependencies installed by this script)' }
$ErrorActionPreference = 'Continue'
& $py -u $script --repo $Repo --input $src --out $out --landmarker $landmark --source-label 'Exact V3 MuseTalk lead-p120, CPU' --workers 3
$nativeCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($nativeCode -ne 0) { throw 'Exact V3 tooth detail CPU probe failed' }
$ErrorActionPreference = 'Continue'
& $py -u $evaluator --repo $Repo --landmarker $landmark --out (Join-Path $out 'paired.json') --candidate "v3-base=$src" --candidate "v3-control=$ctl" --candidate "v3-sharp=$out" --workers 3
$nativeCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($nativeCode -ne 0) { throw 'Exact V3 paired evaluation failed' }
$metrics = (Get-Content -LiteralPath (Join-Path $out 'paired.json') -Raw -Encoding UTF8 | ConvertFrom-Json).summary
foreach ($label in @('current','v3-base','v3-control','v3-sharp')) {
    if ($metrics.$label.evaluated -ne 20 -or $metrics.$label.events -ne 240) { throw "Incomplete exact audit: $label" }
}
$metrics | ConvertTo-Json -Depth 7
