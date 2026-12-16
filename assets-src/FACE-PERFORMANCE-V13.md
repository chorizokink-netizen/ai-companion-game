# Blender facial contrast v13

V13 gives each emotion its own facial pattern while retaining the existing
speech/blink bindings, materials, fitted avatar meshes and motion clip names.
Joy lifts both cheeks and corners and narrows the eyes; sadness raises the
inner brows into a peak and drops the mouth corners; surprise raises the brow
and opens via the jaw instead of excessively widening the eyelids. Thought
compresses the lips and raises the non-leading brow; shy smile emphasizes one
mouth corner with a lower, softer lid shape. The runtime controls sustained
side/down eye aim through the existing optical pivots rather than changing iris
textures. Base-model GLB bytes are not touched.

```sh
node assets-src/pack-life-v12.mjs extract public/models /tmp/life-face-v13
blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_performance_v13.py -- /tmp/life-face-v13
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
    --python assets-src/chat_gestures_v12.py -- /tmp/chat-v12.glb
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
    --python assets-src/locomotion-cinema-v13.py -- /tmp/locomotion-v13
node assets-src/pack-life-v12.mjs pack /tmp/life-face-v13 public/models/activities/life-v12.glb \
    /tmp/chat-v12.glb /tmp/locomotion-v13/locomotion-skeleton-v13.glb
```

The Blender bake uses 1/2048 normal-delta steps (only on the five new keys).
This keeps the optional performance pack smaller without changing geometry,
facial key positions, skin normals or non-cinema motion samples.
