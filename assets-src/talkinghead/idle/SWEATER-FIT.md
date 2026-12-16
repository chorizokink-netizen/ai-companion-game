# Mira's sweater: localized clearance

The original sweater shows small peach skin triangles at the underarm in the
pre-existing wardrobe stills; the new cup and tuck poses also exposed the
edges near the neckline. The [same-renderer before/after contact crops](../../../status/review/idle-anims/mira-sweater-fit.webp)
compare the original and corrected versions in sip, tuck, shoulder stretch
and breath shift.

The finish nudges the existing knitted mesh locally around the arms, seams
and wrist (maximum 10.58 mm) and transforms the authored normals by the local
deformation gradient. Nothing is re-rigged, hidden or simplified. The packed
BIN chunk has exactly the same length and every byte outside the POSITION and
NORMAL attributes is unchanged; original topology, textile, UVs, colors,
weights and bind matrices remain intact. The corrected file is 273,912 B.

```sh
WORK=/tmp/tykho-sweater-fit
mkdir -p "$WORK"
git show af66414:public/avatars/mira-top-sweater.glb > "$WORK/approved-main-sweater.glb"
blender -b --python-exit-code 1 --python assets-src/talkinghead/idle/fit_mira_sweater.py -- \
  "$WORK/approved-main-sweater.glb" public/avatars/mira-top-sweater.glb
```

[Shared motion fit evidence](../../../status/review/idle-anims/shared-motion-fit.json)
was re-run with the corrected sweater. The audit found no intersections
between hair and any tested top, shoulder or arm geometry. The minimum
sampled hair/garment clearance across the authored shared actions is 16.28 mm.
