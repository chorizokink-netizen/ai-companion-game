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
node scripts/metahuman/audit-rig.mjs public/avatars/mira-rb.glb "$out/candidate.glb"
blender -b "$out/aligned.blend" -t 4 --python-exit-code 1 --python scripts/metahuman/blender_bake.py -- --config "$out/fixture-cache.json" --out "$out/raw-cache.glb"
node scripts/metahuman/pack.mjs "$out/raw-cache.glb" "$out/candidate-cache.glb" --fixture
echo "Geometry fixtures only: $out/candidate.glb and $out/candidate-cache.glb"
