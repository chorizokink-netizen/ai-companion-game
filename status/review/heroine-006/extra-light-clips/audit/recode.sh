#!/bin/bash
set -euo pipefail
# Exact high-quality original (1080p24 review), destination 540x960 MP4.
src="$1"; out="$2"; tmpdir=$(mktemp -d); trap 'rm -rf "$tmpdir"' EXIT
common=(-i "$src" -map 0:v:0 -an -vf 'scale=540:960:flags=lanczos,addroi=x=137:y=116:w=304:h=480:qoffset=-0.10' -c:v libx264 -preset slow -tune grain -b:v 800k -maxrate 900k -bufsize 1800k -g 48 -pix_fmt yuv420p -threads 3)
ffmpeg -v error -y "${common[@]}" -pass 1 -passlogfile "$tmpdir/roi" -f null /dev/null
ffmpeg -v error -y "${common[@]}" -pass 2 -passlogfile "$tmpdir/roi" -movflags +faststart "$out"
