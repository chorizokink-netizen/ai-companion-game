#!/usr/bin/env bash
# Workflow-level fixture test. All outputs live outside the repository.
set -euo pipefail
out="${1:-$(mktemp -d)}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
node scripts/metahuman/rig-template.mjs public/avatars/mira-rb.glb "$out/donor.glb"
blender -b -t 4 --python-exit-code 1 --python scripts/metahuman/fixture.py -- "$out" "$out/donor.glb"
blender -b "$out/aligned.blend" -t 4 --python-exit-code 1 --python scripts/metahuman/blender_bake.py -- --config "$out/fixture.json" --out "$out/raw.glb"
node scripts/metahuman/pack.mjs "$out/raw.glb" "$out/candidate.glb" --fixture
echo "Geometry fixture only: $out/candidate.glb"
