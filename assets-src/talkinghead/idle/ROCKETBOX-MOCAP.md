# Microsoft Rocketbox capture retarget

The ten `public/anims/{mira,marko}-rb-mocap-*.glb` clips contain only
joint animation derived from the [official Microsoft Rocketbox animation
release](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Animations/all_animations_max_motextr_static),
at commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`. The library's
[release notes](https://github.com/microsoft/Microsoft-Rocketbox/blob/0943055db6ec570bcef9f2c8b41c9e5467c808f9/README.md#updates)
identify the April 2022 animation release and the repository's [MIT
license](https://github.com/microsoft/Microsoft-Rocketbox/blob/0943055db6ec570bcef9f2c8b41c9e5467c808f9/LICENSE.md)
is reproduced in [the bundled notice](../../../public/avatars/licenses/Microsoft-Rocketbox-MIT.txt).
The original Rocketbox Studios [talking-motion preview](https://www.youtube.com/watch?v=jFQunutkBu0)
identifies its companion animation collection as motion capture. We use its
published, processed FBX motion curves, not unprocessed actor-capture data.

| Runtime role | Published FBXs (male/female prefixes) | Portion kept |
| --- | --- | --- |
| idle | `[fm]_idle_neutral_02.max.fbx` | Breathing and low-amplitude torso movement |
| talking | `[fm]_gestic_talk_relaxed_01.max.fbx` | Relaxed talking segment; the game suppresses arm tracks in the base loop |
| listening | `[fm]_gestic_listen_relaxed_01.max.fbx` | Attentive posture, torso and head only |
| nod | `[fm]_gestic_listen_accept_03.max.fbx` | Recorded approval nod, neck/head only |
| shrug | `[fm]_gestic_shrug_02.max.fbx` | Brief upper-body shrug; no finger rotations |

Blender samples the FBX animation on the original Biped joints, converts the
local angular differences through the game character's corresponding Mixamo
axes, and bakes them at 24 Hz. The only post-processing is retargeting,
trimming, neutral padding/easing, and anatomical amplitude limits. The GLBs
carry one animation, identity endpoints and named quaternion tracks; they
contain no geometry, original authoring assets, audio, procedural sequences,
finger curves, root displacement or face morphs. The live game applies the
motions onto its own stance and retains control of gaze and lip-sync.

## Reproduce

From the repository root with Blender 4.3+, put the listed original FBXs in
`SOURCE/` renamed by removing `.max` from the filename. The
[source audit](../../../status/review/face-life/rocketbox-mocap-source-audit.json)
contains exact pinned URLs, time ranges, hashes and channel counts.

```sh
blender -b -t 4 --python-exit-code 1 \
  --python assets-src/talkinghead/idle/retarget_rocketbox_mocap.py -- \
  SOURCE public/avatars OUTPUT

# Decode copies of the shipping models for Blender without changing assets.
work=/tmp/rocketbox-fit
mkdir -p "$work"
node assets-src/talkinghead/transport.mjs prepare public/avatars/mira-rb.glb "$work/mira.glb"
node assets-src/talkinghead/transport.mjs prepare public/avatars/marko-rb.glb "$work/marko.glb"
blender -b -t 4 --python-exit-code 1 \
  --python assets-src/talkinghead/idle/audit_rocketbox_mocap.py -- \
  "$work" OUTPUT FIT.json
```

The [fit audit](../../../status/review/face-life/rocketbox-mocap-fit-audit.json)
checks both hands and fingertips against the evaluated skin/clothing and face
triangles at 48 Hz, using the nominal production call stance and runtime masks
and gains. The one-shot nod and shrug are sampled with their corresponding
listening and talking base motions. This does not claim exhaustive coverage of
all runtime pose blends or a physical-phone performance test.
