# Release verification

- Blender 4.3.2 headless (Cycles): 35 review frames at 390 × 844: six portraits/turnaround views, eight haircut views, eight outfit views, three room views and ten motion poses.
- Runtime: 14 meshopt-compressed GLBs and a 1024 × 1024 sRGB Cycles lightmap. Largest GLB: 4,977,384 bytes. Embedded maps checked at up to 1024 pixels per axis.
- Triangles: 24,868 maximum for the female avatar and 25,351 for the male avatar with one hair and one outfit equipped; 48,326 for the entire room. The totals exclude spare wardrobe variants loaded for selection but not mounted.
- Khronos glTF Validator: no errors. Character assets can report generated tangent-space and nested skinned-mesh warnings. The Three.js smoke test verifies the intended nested skinned meshes and their bind matrices.
- Three.js GLTFLoader + MeshoptDecoder: verified every haircut/outfit bind, facial morph dictionary order, all ten clips on both avatars, and UV1 on all 136 room primitives. Repeating clip sample endpoints agree within 0.000001. The Node smoke test does not decode texture pixels or replace physical-device testing.
- The motion sheets show reference staging in Blender. Production transforms and props are handed off in `manifest.json`, with optional attachments documented in `ANIMATION.md`.
