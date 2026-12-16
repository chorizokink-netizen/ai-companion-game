# Physique presets

The Blender sculpt field is shared by the fitted body and all ten shipped
outfits (five per sex). Lean/standard/full are coefficients on this continuous
rest-space field, not alternate models. The field leaves the face, hairline,
hands, shoes, skeleton, bind coordinates and all material/color slots intact.
Back expansion is deliberately limited so the room's authored chair/backrest
contact envelope remains useful.

`physique-v14.py` creates native Blender shape keys on each selected mesh or
exports only the small runtime profile. The companion runtime module evaluates
the same field once when selecting a fitted body/outfit. There are no additional
GLBs, textures, material passes, or activity requests for the physique option.

```sh
blender -b --python assets-src/characters/physique-v14.py -- export src/avatar-physique-profile.js
node --test src/avatar-physique.test.js
```

All ten fitted outfit/skin pairs passed Blender rest-space surface overlap
comparison against their shipped standard presets (no new overlapping surface
triangles for lean or full). The preserved standard inputs include existing
gathered cuff seams. This is a relative fit check, not a proof over all possible
animated poses.
