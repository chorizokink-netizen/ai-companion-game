# v12 conversation and locomotion pack
One initial lazy asset has the 18 Blender locomotion clips, four additive
conversation clips and five face keys per avatar. The independent face
carriers are data, not renderable avatar replicas. They bake vertex and normal
deltas in Blender and attach once to whichever fitted skin is already loaded.
All existing skin, wardrobe, teeth and face textures are reused. Existing
mouth and blink animation bindings retain their semantic aliases and weights.

Rebuild from the pre-v12 base avatars and the shared rig:
```sh
node assets-src/pack-life-v12.mjs extract public/models /tmp/life-face
blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_performance_v12.py -- /tmp/life-face
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
    --python assets-src/chat_gestures_v12.py -- /tmp/chat-v12.glb
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
    --python assets-src/locomotion-v12.py -- /tmp/locomotion-v12
node assets-src/pack-life-v12.mjs pack /tmp/life-face public/models/activities/life-v12.glb \
    /tmp/chat-v12.glb /tmp/locomotion-v12/locomotion-skeleton-v12.glb
```

- **Joy** raises mouth corners and the cheek.
- **Thought** draws the inner brows slightly together and compresses the lips.
- **Sadness** raises the inner brows, relaxes the cheeks and lowers the corners.
- **Surprise** lifts brows and lids with only a small jaw opening.
- **ShySmile** is a quiet one-sided smile with a shallow squint.

Conversation overlays are `Chat_Nod`, `Chat_HeadTilt`, `Chat_HandGesture`
and `Chat_LookCamera`. Each uses a neutral first frame, eased anticipation and
release, and only the affected upper-body rotation tracks. Convert each to
an additive clip against its own first frame; locomotion clips are absolute.

## Stage blocking and mobile verification

- The v12 cinema seat root moves 5 cm toward the back cushion. The blanket
  and seat poses are authored in `movie-props-v12.py` and `movie-seat-v12.py`.
  Feet stay on the floor; matching standing offsets keep the actor in front
  of the sofa, chair and armchair at the movement handoff.
- Walking uses the 1.2 s, 0.88 m/s cycle and a surveyed room route. The route
  samples the Blender motion at the same clock as its displacement. Headings
  interpolate the adjacent 15° Blender pivot clips; the seats double as
  get-up clips played backward. Existing kitchen/chess/tea asset files remain
  separate and cache only after selection.
- `activities/life-v12.glb` is 691,780 bytes for both avatars and is fetched
  once, when chat or the first activity is opened. Expressions mix from their
  current weight over 0.40 s; they do not replace the low-level blink or lips.
  Reduced-motion mode skips travel and gestures but keeps the selected activity.
- Run `node --test`, `npm run check:models`, then build with
  `VITE_V12_REVIEW=1 npm run build` and run `node scripts/review-v12.mjs`.
  The environment flag enables review cameras/frame selection; release builds
  do not accept those overrides.
