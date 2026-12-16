# Hand anatomy, grounded stand and seated idle

Authored in Blender 4.3 on the existing CC0 rig. All skin weights, finger
joints, UVs and indexes remain intact. Ring/little and thumb/index contours
separate gradually from the knuckles instead of applying an artificial
extension to the whole hand. The small correction is identical on each
compatible base and garment-fitted mesh, spans at most 5 mm, and leaves
proportions, nail texture and props intact. The standing wrist tracks aim outward just enough to clear the shipped
trousers; this is a pose adjustment and does not change finger lengths.
The standing and seated rig poses also keep a quiet, separately articulated finger spread instead of gripping
when no prop is held.

The Blender source repaces `idle`, `sit_sofa` and the existing in-game
`watch_movie` loop without changing durations or names. A slow shift moves
the standing pelvis about 21 mm and the seated pelvis about 10 mm from side to
side, with counter-movement in the waist and shoulders. The inverse-kinematics
targets keep ankle positions planted. Movie blocking aligns the pelvis and
both knee poles to the sofa’s front, while the torso and head turn back to
the television. This keeps both shins in front of the upholstery instead of
inside it. Start/end positions and bone rotations
agree. The clips interpolate the slow skeletal movements; the original dense
face curves and the live face/speech layer are preserved. Other activities'
original skeletal and facial clips remain untouched.

## After the garment pack
Install the existing asset-package Node dependencies in `assets-src` and run:
```sh
node assets-src/characters/hand-idle-v9-io.mjs extract V9_MODELS /tmp/hand-idle-v9
blender -b assets-src/characters/humanoid.blend -t 4 --python assets-src/characters/hand_idle_v9.py -- /tmp/hand-idle-v9
node assets-src/characters/hand-idle-v9-io.mjs inject V9_MODELS /tmp/hand-idle-v9 V9_MOTION_OUT
```
The output contains the base-character and outfit GLBs and an updated manifest.
Overlay them on the staged models alongside the unchanged room and props.
`hand-idle-v9-metrics.json` in the intermediate folder reports Blender's
sampled ranges and loop continuity. No new external asset was used.
