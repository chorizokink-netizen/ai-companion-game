# Companion motion assets

Authored keyframe choreography in Blender 4.3.2 at 30 fps. Both character GLBs use the same named humanoid hierarchy and rest matrices. Each GLB exports these complete in-place loops, with matching start and end poses:

| Exact clip name | Seconds | Integration |
|---|---:|---|
| `idle` | 4.8 | Standing breaths and blinks |
| `talk` | 4.2 | Hand gestures and demo phonemes; replace mouth weights for actual generated speech |
| `walk` | 1.3 | In-place. Move actor forward about 0.79 m/s in game coordinates |
| `sit_sofa` | 5.0 | Floor-level scene anchor under the pelvis, seat in the room at 0.44 m |
| `watch_movie` | 5.8 | Floor-level scene anchor under the pelvis, 0.44 m seat facing TV |
| `cook` | 4.8 | Right hand stirring; use `Prop_CookingSpoon` at the hand grip when desired |
| `paint` | 5.4 | Right hand brush stroke, with easel stand point supplied by the room |
| `board_game` | 5.6 | 0.45 m chair, board placement gesture; pawn grip phase 0.24–0.52 |
| `drink_tea` | 5.7 | Right hand raises cup to lips; hold near mouth in phase 0.34–0.56 |
| `wave` | 3.4 | Right arm, opens the palm and waves, returns to standing |

Characters face local **+Z** in glTF/Three.js. The room exports named stage anchors. Seat clip origins stay on the floor; do not add elevation to the room's seat height. To enter a seated loop from standing, use a short crossfade instead of an immediate cut. Use normalized time `action.time / action.getClip().duration` for motion events.

The original optional `interaction-props.glb` groups four independent node meshes at their grip point. Clone only the active mesh, not the whole scene. `Prop_CookingSpoon` and `Prop_PaintBrush` extend along local **−Z** (authored Blender +Y); align that axis toward the hand's fingertips. `Prop_TeaCup` and `Prop_BoardPawn` are Y-up and should generally be kept upright in world space while following the grip position. Drive the grip position from the actual `R_Hand` joint and calibrate the small prop offset for the final room actor transform. When using the held cup, hide the duplicate table cup if visible. The reference motion sheets show temporary scale fixtures at approximately the room's prop heights; production placement comes from the room's anchor nodes.

The facial weights are captured in the same NLA tracks for demonstration. For live speech, apply `Mouth_Open`, `Mouth_Wide`, and `Mouth_Round` after the mixer update or remove those tracks in a custom lip-sync pipeline. `Blink_Left`, `Blink_Right`, and `Smile` can also be fed externally. The NLA demonstration is not synchronized to audio.

Rebuild source by opening the final dressed blend and calling `install(rig, morph_owners)` in `animate_companion.py`; then export the intended visible look and armature using `NLA_TRACKS`. `render_runtime_motion.py` selects individual dressed models for 390 × 844 proofs, which are rendered in Blender Cycles.
