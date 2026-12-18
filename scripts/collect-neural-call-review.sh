#!/usr/bin/env bash
# Collect exact outputs from a successful review-neural-call.mjs run.
set -euo pipefail
review=${1:?review directory from a successful native pack run}
log=${2:?script output naming the two original recordings}
out=${3:-status/review/neural-call}
mkdir -p "$out"
python - "$review/browser.json" <<'PY'
import json,sys
report=json.load(open(sys.argv[1]))
assert len(report["evidence"])==2 and all(r["offline"] and not r["errors"] for r in report["evidence"])
PY
cp "$review/browser.json" "$out/"
for gender in female male; do
  for phase in listen speak photo offline; do
    ffmpeg -y -v error -i "$review/$gender-$phase.png" -frames:v 1 -c:v libwebp -quality 83 "$out/$gender-$phase.webp"
  done
  ffmpeg -y -v error -ss 2.76 -i "public/neural-call/r1/$gender-listen.mp4" -frames:v 1 -c:v libwebp -quality 84 "$out/$gender-blink.webp"
done
f=$(sed -n 's/^female video: //p' "$log" | tail -n 1)
m=$(sed -n 's/^male video: //p' "$log" | tail -n 1)
test -s "$f"; test -s "$m"
# Unmodified browser recording, shortened to opening frames of the calls.
# This Playwright screen capture has no recorded audio.
ffmpeg -y -v error -ss 2 -t 4.1 -i "$f" -ss 2 -t 4.1 -i "$m" \
 -filter_complex '[0:v]fps=25,scale=390:844,setsar=1,setpts=PTS-STARTPTS[a];[1:v]fps=25,scale=390:844,setsar=1,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0[v]' \
 -map '[v]' -an -c:v libvpx-vp9 -threads 3 -crf 34 -b:v 0 "$out/neural-call.webm"
ffprobe -v error -show_entries format=duration,size -of json "$out/neural-call.webm"
