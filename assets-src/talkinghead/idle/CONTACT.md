# Blender call contacts

All contact paths, eased poses, inverse-kinematics rig fits and the ceramic cup geometry are project-authored in Blender, without an external animation or mesh. Mira and Marko use separate clips in the same bone vocabulary. The recipes use measured original skin surfaces and the current TalkingHead neutral local quaternions extracted before a greeting; rerunning does not depend on a browser.

From the game root, use Blender 4.3 or later and run:

```sh
work=/tmp/tykho-idle-contact
mkdir -p "$work"
node assets-src/talkinghead/transport.mjs prepare public/avatars/mira.glb "$work/mira.glb"
node assets-src/talkinghead/transport.mjs prepare public/avatars/marko.glb "$work/marko.glb"
blender -b -t 6 --python-exit-code 1 \
  --python assets-src/talkinghead/idle/author_call_contact.py -- \
  "$work/mira.glb" "$work/marko.glb" \
  assets-src/talkinghead/idle/mira-neutral-call.json \
  assets-src/talkinghead/idle/marko-neutral-call.json \
  "$work/output" --fit --preview
```

The Blender bake writes one action per GLB. The transport writes only standard, absolute glTF rotation channels with the original joints’ names. There is no duplicate body or skin. The cup is a separate model in metres, with Y-up glTF coordinates and the origin on the handle. The calibrated local position and XYZW rotation in the authoring audit attach the cup to the live `RightHand`.

The original tuck takes in this script document the initial idle set. Use the dedicated recipe below for the current six hair-touch takes.
The fit audit separates face, hand, mug wall and handle triangles. It samples animated body collisions at 8 Hz and records the peak wrist-solve residual. Atelier previews show the source body and hair in Blender; the status gallery records the selected outfits and game camera separately.

The separate 10 Hz hair audit checks the hairstyle routed to each take. For the legacy card-based bob, `rawPairs` conservatively includes alpha cards; `opaquePairs` covers its opaque scalp lining and inner strands. The separate optional hair GLBs are treated as fully opaque. See `status/review/idle-anims/contact-hair.json`.

## Current hair-touch takes

Mira keys a temple-to-ear gesture, with a higher contact for the ponytail and
a wider path for the waves. Marko sweeps from the front ridge backward. The
Blender authoring pass fits the finger pads against each groom's exterior;
the runtime selects and plays one ordinary Mixamo action with no live IK.

```sh
work=/tmp/tykho-idle-contact
mkdir -p "$work"
for id in mira marko mira-hair-low-ponytail mira-hair-shoulder-waves marko-hair-side-sweep marko-hair-brushed-back; do
  node assets-src/talkinghead/transport.mjs prepare "public/avatars/$id.glb" "$work/${id#*-hair-}.glb"
done
blender -b -t 4 --python-exit-code 1 \
  -P assets-src/talkinghead/idle/author_hair_touch.py -- "$work" "$work/touch"
```

The Blender fit logs check 126 poses per style against the posed bare hand
and face. They report the nearest sampled hand-to-groom distance as well as
triangle intersections; the copy in the review gallery is for these takes,
not the earlier midpoint gallery.
