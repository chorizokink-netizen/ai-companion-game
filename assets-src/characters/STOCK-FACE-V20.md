# MPFB2 stock male presets and sliders, v20

The neutral male basis comes from the pinned [MPFB2 v2.0.15 release](https://github.com/makehumancommunity/mpfb2/releases/tag/v2.0.15)
at commit `f4f4f1ffa8203585730a7ce433b66738777ba168`. The shape sources
are the plugin's [core modeling targets](https://github.com/makehumancommunity/mpfb2/tree/f4f4f1ffa8203585730a7ce433b66738777ba168/src/mpfb/data/targets),
under [CC0 1.0](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/LICENSE.ASSETS.md).
`stock-mpfb2-face-v20.json` pins the base OBJ hash, every exact gzip
target hash, and the stock slider/preset weights. No custom face geometry
is sculpted. The four non-neutral templates use official oval, square,
diamond and rectangular controls mixed with moderate official jaw, cheek,
nose, lip, lid and brow targets. The baseline uses no identity target.

Each male signed slider has two independent upstream endpoints; the
existing positive names remain, and the corresponding `Neg` aliases
select the actual negative stock target. The optional carrier is all zero
by default. The preset age cues come from actual stock head-age, eye-bag
and laugh-line controls, not another male procedural skin crease. The
warm complexion and original material resources are not edited here.

The original game eye surfaces and iris UVs are kept and seated on the
exact centers and radii of the original stock helper globes. Eyebrow and
lash offsets are registered to the stock facial surface; tooth rows are
matched by their existing jaw bind (not an ambiguous closest search between
the two arches) and seated sagittally inside the mouth. The rest asset has
the same meshes, topology, skins and animations after this attachment pass.

### Replay

Use the fitted stock output and `mpfb2-face-map.npz` emitted by
`graft_mpfb2_v20.py`. The model source path below refers to that fitted output.

```sh
REV=f4f4f1ffa8203585730a7ce433b66738777ba168
curl -fL "https://codeload.github.com/makehumancommunity/mpfb2/tar.gz/$REV" -o /tmp/mpfb2-stock.tar.gz
tar -xzf /tmp/mpfb2-stock.tar.gz -C /tmp
DATA=/tmp/mpfb2-$REV/src/mpfb/data
MODEL=FITTED_MODELS/man.glb
MAP=FITTED_WORK/mpfb2-face-map.npz
SEAT=/tmp/v20-seated
FACE=/tmp/v20-stock-face

node assets-src/stock-face-carrier-v20.mjs extract "$MODEL" "$SEAT"
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python assets-src/characters/seat_stock_attachments_v20.py -- "$DATA/3dobjs/base.obj" "$MAP" "$SEAT"
node assets-src/stock-face-carrier-v20.mjs seat "$MODEL" "$SEAT" "$SEAT/man.glb"
node assets-src/stock-face-carrier-v20.mjs extract "$SEAT/man.glb" "$FACE/attach"
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python assets-src/characters/build_stock_face_v20.py -- "$DATA/3dobjs/base.obj" "$DATA/targets" "$MAP" "$FACE/attach" "$FACE"
node assets-src/pack-face-identity-v15.mjs "$FACE" "$FACE/male-only.glb" Man
node assets-src/stock-face-carrier-v20.mjs merge PREVIOUS_CUSTOMIZATION.glb "$FACE/male-only.glb" "$FACE/customization-v15.glb"
```

The Blender passes preserve the registered source files as replayable
`.blend` data. The carrier merge copies the existing female streams without
editing their attributes. Export a new manifest hash when the vetted
male asset and combined optional carrier are installed.
