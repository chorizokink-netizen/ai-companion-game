# Rebuilding the fast call portraits

The assets start from the accepted v10 models on `main` after PR #55. Blender removes just garment-covered skin, leaves the model's visible topology intact, and bakes a small symmetric rest smile onto every absolute face key. Applying the same displacement to all keys leaves the relative expression and speech deltas intact. Preserve the existing head, eyes, hair, hand and clothing rigs.

The source skin color maps are WebP 2048×2048. They are resampled in Blender from the existing 1024×1024 v10 color maps, with no manufactured skin detail, sharpening or color changes. Everything else is WebP up to 1024 px. The transport pass encodes the Blender result with meshopt. The build re-packs the call models, retaining the complete 52 ARKit, 15 Oculus and 4 call-target registry on the primary mesh; it drops only redundant zero targets on secondary meshes and material maps the existing call renderer never uses.

From the repository root with npm dependencies and Blender 4.3 installed:

```sh
WORK=/tmp/avatars-fast
mkdir -p "$WORK/source" "$WORK/input" "$WORK/output"
for cast in mira marko; do
  git show 381076b31911f458049f0f05a88d98ea024bf363:public/avatars/$cast.glb > "$WORK/source/$cast.glb"
  node assets-src/talkinghead/transport.mjs prepare "$WORK/source/$cast.glb" "$WORK/input/$cast.glb"
  PYTHONDONTWRITEBYTECODE=1 blender -b --python-exit-code 1 \
    --python assets-src/talkinghead/trim_${cast}_fast.py -- "$WORK/input/$cast.glb" "$WORK/output/$cast.raw.glb"
  node assets-src/talkinghead/pack_fast.mjs "$WORK/output/$cast.raw.glb" public/avatars/$cast.glb
done
node scripts/check-talkinghead-avatars.mjs
node --test src/*test*
npm run build
```

[Review and poster handoff](../../status/review/avatars-fast/README.md)
