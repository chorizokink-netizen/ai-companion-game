# Call listening and speech posture (v24)

Two original Blender body loops share the existing humanoid bind on women
and men. They contain only skeletal rotation and grounded hip motion, no
audio, lip, facial expression, camera or gesture override. The UI/mixer
can crossfade them with the standard standing avatar.

```sh
WORK=/tmp/call-motion-v24
blender -b assets-src/characters/humanoid.blend -t 4 --python-exit-code 1 \
 --python assets-src/call-motion-v24.py -- "$WORK"
node assets-src/pack-call-motion-v24.mjs "$WORK/call-motion-v24.raw.glb" \
 public/models/activities/call-motion-v24.glb
```

- `call_listen` is 6.0 s: a still, centered posture with two shallow
  attentive nods. Review the first clear nod at 2.08 s.
- `call_speak` is 4.8 s: a centered conversational stance with a restrained
  brow-line lift and tiny head emphasis. Review at 1.53 s.
- Both clips match exactly at the loop boundaries. Locked foot targets are
  within .001 mm and wrist IK within .001 mm of their Blender goals.
  Head translation stays under 8 mm; shoulder translation stays under 6 mm.
  Shoulders and hands do not rise into the head/hair area.

The normalized short quaternion data follows core glTF. The resulting
meshopt GLB is animation-only, 60,824 bytes.
