#!/usr/bin/env bash
# The renderer and model are intentionally not part of the application bundle.
set -euo pipefail
raw=${1:?directory with complete raw clip pack}
long=${2:?directory with verified blinking listen clips}
destination=${3:-public/neural-call/r1}
mkdir -p "$destination"
for gender in female male; do
  for key in listen think hello aha understand bye farewell day night; do
    f=$gender-$key.mp4
    src=$raw/$f
    if [[ $key == listen ]]; then src=$long/$f; fi
    test -s "$src"
    bash scripts/compose-neural-call-frame.sh "$src" "$destination/$f"
  done
done
python scripts/verify-neural-call-pack.py "$destination"
