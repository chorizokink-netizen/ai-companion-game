# The window atelier

An original, hand-built Blender 4.x room. Wood pores, cotton weave and wall limewash are rasterized from the equations in the source; all geometry, abstract artwork, arrangement and material assignments are authored in `build-room.py`. No AI-generated content, external models, image assets or texture downloads were used in this room.

Run `blender -b -t 6 --python assets-src/build-room.py` from the asset repository to reproduce. `room.blend` contains the review lights and cameras; the runtime GLB excludes them, preserves named prop meshes, and includes the Anchor_* empties. All coordinates in metadata are glTF Y-up, meters, with anchors looking down local +Z, exported from Blender -Y.

Use `room-lightmap.png` as a diffuse light map (sRGB PNG; Three.js `texture.colorSpace = SRGBColorSpace`, `texture.channel = 1`, `texture.flipY = false`) on the static room meshes; preserve their own glTF albedo/metallic/roughness materials. The Cycles bake contains both direct and indirect irradiance but no diffuse surface color, so material tints do not double. The review lights are not needed to see the baked static room ingame. Add suitable scene light for dynamic characters. Do not separately light static diffuse with a full duplicate lighting setup.
