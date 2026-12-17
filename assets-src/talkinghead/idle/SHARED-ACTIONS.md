# Shared upper-body idle actions

These three hand-keyed actions share the exact same bone-local quaternion
deltas between Mira and Marko. Each GLB is a single 30 Hz action. The seven
animated nodes are `Spine`, `Spine1`, `Spine2`, `Neck`, `Head`, and the left and
right shoulders. No root movement, ever-changing joint translations, facial
shapes, outfit geometry, meshes, cameras, audio or embedded textures are
packed. Endpoints equal the neutral identity quaternion.

| Clip | Duration | Key motion |
| --- | ---: | --- |
| `idle-breath-shift.glb` | 6.8 s | Shorter inhale at 1.55 s, near-centre weight transfer at 2.63 s, longer exhale |
| `idle-shoulder-stretch.glb` | 6.0 s | Deliberate asymmetric rise, retraction, and gradual release; lifted at about 2.23 s |
| `idle-soft-laugh.glb` | 4.8 s | Soft irregular shoulder/chest rebounds and a small forward head incline; strongest tilt around 2.26 s |

## Reproduce the exports and fit audit

From the repository root with this repo's normal dependencies and Blender
4.3 installed:

```sh
WORK=/tmp/tykho-idle-fit
blender -b --python-exit-code 1 --python assets-src/talkinghead/idle/author_idle_gestures.py -- public/anims
node assets-src/talkinghead/idle/dump_shared_fit.mjs . "$WORK/dump"
blender -b --python-exit-code 1 --python assets-src/talkinghead/idle/audit_shared_fit.py -- "$WORK/dump" status/review/idle-anims/shared-motion-fit.json
```

The position dump is scratch data (roughly 143 MB). The two neutral posture
fixtures come from `poseBase.props` in the real renderer and are captured
before any dynamic action. The dump stages the actual runtime wardrobe and
each base/optional hairstyle, retaining their true skin weights, inverse
binds and head attachment. Blender measures exact posed hair/garment and
hair/shoulder-arm triangle overlaps; distance minima are sampled vertex-to-
triangle distances rather than claims of exact continuous minimum separation.
The audit samples frames every 0.3 s plus the motion's explicitly keyed
visual peaks and neutral endpoints. It evaluates 1,368 hairstyle/top/time
combinations and 456 additional hair/bare-shoulder-arm combinations. The
skin/garment count is included as fit context, not a hair collision: the
existing garment and body surfaces have some intended and pre-existing
intersections even without a new gesture.
