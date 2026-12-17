# Handheld pose source

The six rotation-only motion clips are derived from the official [Microsoft
Rocketbox Animation library](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Animations).
Copyright (c) 2020 Microsoft under the [MIT notice](../../../public/avatars/licenses/Microsoft-Rocketbox-MIT.txt).
The upstream FBXs are not redistributed. The source pin, hashes, extracted time windows,
runtime hashes, and channel lists are recorded in [audit.json](audit.json).

From the repository root, put the six exact source FBXs from the audit in a
local directory, and regenerate with Blender 4.3+:

```sh
blender -b -t 3 --python-exit-code 1 \
  --python assets-src/talkinghead/handheld/retarget.py -- \
  /path/to/FBX public/avatars public/anims
node --test src/call-handheld-pose.test.js
```

Walking is a closed two-step cycle retargeted to each actual Rocketbox rig. The
camera path owns horizontal root translation and seat height; the captured
rotations articulate the hips, knees, feet, and quiet upper-body shift. Sitting
and rising use separate genuine takes, cropped to avoid the pre/post-action wait
and leg crossing. Head/neck, facial motion and voices are not part of this bake.
On each render an analytical two-bone contact solve aligns only the arms that
hold the phone, limits limb reach and keeps the hands below/outside the face.
When the camera turns away, the holder's arm leaves the optical contact pose
rather than sweeping through the face.
