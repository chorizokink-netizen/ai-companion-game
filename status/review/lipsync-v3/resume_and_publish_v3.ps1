# Windows reconnect entry point. Uses the existing checkout and dependencies; installs nothing.
param([string]$StageRoot=$PSScriptRoot,[string]$Repo,[switch]$VerifyOnly,[switch]$LocalFixture)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $StageRoot).Path
if (!$Repo) { $Repo=Join-Path (Split-Path $root) 'quiet-neural-pack-v4' }
$repo=(Resolve-Path -LiteralPath $Repo).Path
$ref='refs/heads/call-neural-stream'
$rel='status/review/lipsync-v3'
$src=Join-Path $root 'report-v3'
$dst=Join-Path $repo $rel
$subject='Publish exact V3 mouth sheet and six review clips'
$expected=[ordered]@{
  'mouth-crops-10x4.png'='78EC1982DA2E0A9358DE387309BB388E5A9632ADF802462EA2BB191EC622E813'
  'clips/marko-1-intro-day.mp4'='6F148FD3213452F9D9429920340360B9334B39262E7A103B92AD28CB1034EEF9'
  'clips/marko-2-intro-day.mp4'='7C68F2949555253DD1ED950D7FF7A02D2D940C5960955FABE3E17393D6F1ACC7'
  'clips/marko-3-intro-day.mp4'='5AD97004C4520C85A8B6D0AE368156FB0175E77C8672FC132DDC778FE15602DF'
  'clips/mira-1-intro-day.mp4'='755E3F5739CC91EC0263845A0E2E4543DE6AE115D98D868ABF34974F64B1C20C'
  'clips/mira-2-intro-day.mp4'='AEE181517BFC5D740D0CAE3943C626D707A04B46F44C6F029278998D42020EEE'
  'clips/mira-3-intro-day.mp4'='9C6BF1D9BDA4AFE630F6BAB65F7B94EA6BF8B19F68A54B1E6215C1C04BB9B9F3'
}
function G {
    $old=$ErrorActionPreference
    try {
        $ErrorActionPreference='Continue'
        & git -C $repo @args
        if ($LASTEXITCODE -ne 0) { throw ('git failed: '+($args -join ' ')) }
    } finally { $ErrorActionPreference=$old }
}
function RemoteHead {
    $line=@(G ls-remote --exit-code origin $ref)
    if ($line.Count -ne 1 -or $line[0] -notmatch '^([0-9a-f]{40})\s+refs/heads/call-neural-stream$') {
        throw 'Remote review ref not uniquely resolved'
    }
    return $Matches[1]
}
function AssertAssets($dir) {
    foreach ($k in $expected.Keys) {
        $p=Join-Path $dir $k
        if (!(Test-Path -LiteralPath $p -PathType Leaf) -or
            (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $expected[$k]) { throw "Exact asset missing or changed: $k" }
    }
}
function AssertTree($commit) {
    foreach ($k in $expected.Keys) {
        $blob=G hash-object --no-filters (Join-Path $dst $k)
        if ((G rev-parse --verify "${commit}:$rel/$k") -ne $blob) { throw "Review tree differs from frozen asset: $k" }
    }
}
function AssertScope($list) {
    if (!$list.Count -or @($list | Where-Object { $_ -notlike "$rel/*" }).Count) { throw 'Unexpected publication scope' }
}
$origin=G remote get-url --push origin
$fetch=G remote get-url origin
$canonical='https://github.com/chorizokink-netizen/ai-companion-game.git'
if ($LocalFixture) {
    $fixture=Split-Path $repo
    if ((Split-Path $fixture -Leaf) -notlike 'resume-kit-fixture-*' -or
        $root -ne (Join-Path $fixture 'stage') -or
        $origin -ne (Join-Path $fixture 'remote') -or $fetch -ne $origin) { throw 'Fixture requires an isolated local remote' }
} elseif ($origin -ne $canonical -or $fetch -ne $canonical) { throw 'Unexpected publication destination' }
$remote=RemoteHead
$head=G rev-parse HEAD
$branch=G rev-parse --abbrev-ref HEAD
if ($branch -notin @('HEAD','call-neural-stream')) { throw 'Wrong checkout branch; refusing to publish' }
if (G diff --name-only) { throw 'Uncommitted tracked edits; refusing to publish' }
if (G diff --cached --name-only) { throw 'Unrelated staged changes; refusing to publish' }
if (Test-Path -LiteralPath $dst) {
    AssertAssets $dst
    AssertTree $head
    if ($head -ne $remote) {
        if ($VerifyOnly -or (G log -1 --format=%s) -ne $subject -or (G rev-parse 'HEAD^') -ne $remote) {
            throw 'Remote and local heads differ; no overwrite or force push'
        }
        AssertScope @(G diff-tree --no-commit-id --name-only -r HEAD)
        G push origin "HEAD:$ref"
        if ((RemoteHead) -ne $head) { throw 'Remote did not confirm exact commit' }
    }
} else {
    AssertAssets $src
    if ($head -ne $remote) { throw 'Remote advanced; no staging or force push' }
    if ($VerifyOnly) { Write-Output 'REVIEW_SOURCE_VERIFIED_NOT_PUBLISHED'; return }
    # Publish only the already verified sheet and reviews, not original renders.
    foreach ($k in $expected.Keys) {
        $p=Join-Path $dst $k
        New-Item -Force -ItemType Directory -Path (Split-Path $p) | Out-Null
        Copy-Item -LiteralPath (Join-Path $src $k) -Destination $p
    }
    AssertAssets $dst
    G add -- $rel
    G diff --cached --check
    AssertScope @(G diff --cached --name-only)
    G -c user.name=dot -c user.email=dot@users.noreply.github.com commit -m $subject -m 'Pavel: the frozen 10x4 sheet and six A/B clips are for review only. Do not change the active packs or merge into main.'
    $head=G rev-parse HEAD
    AssertTree $head
    G push origin "HEAD:$ref"
    if ((RemoteHead) -ne $head) { throw 'Remote did not confirm exact commit' }
}
Write-Output "REVIEW_REMOTE_VERIFIED $head"
if ($VerifyOnly) { return }
if ($LocalFixture) { & (Join-Path $root 'resume_v3.ps1'); return }
$defaultRepo=Join-Path (Split-Path $root) 'quiet-neural-pack-v4'
if ($repo -ne (Resolve-Path -LiteralPath $defaultRepo).Path) { throw 'Render runner requires the existing sibling checkout' }
$output=Join-Path $root 'speech-v3-resume'
if (Test-Path -LiteralPath (Join-Path $output 'result.json')) { Write-Output 'RESUME_RESULT_EXISTS'; return }
if (Test-Path -LiteralPath (Join-Path $output 'running.lock')) {
    $locker=(Get-Content -LiteralPath (Join-Path $output 'running.lock') -TotalCount 1) -split ' '
    if ($locker[0] -match '^\d+$' -and (Get-Process -Id ([int]$locker[0]) -ErrorAction SilentlyContinue)) {
        Write-Output 'RESUME_ALREADY_RUNNING'
        return
    }
    throw 'Stale or incomplete render lock: verify its owner before any restart'
}
# resume_v3.py determines the exact pending IDs from source hashes, AAC, PTS and receipts.
# The displayed 235/83 is an estimate, never a selector.
& (Join-Path $root 'resume_v3.ps1')
