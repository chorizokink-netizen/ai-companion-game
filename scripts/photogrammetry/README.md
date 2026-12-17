# Route C: fitted photogrammetry materials and depth on TalkingHead

This experimental route is a **hybrid**, not a full scan head replacement. Blender registers face measurements and photo-derived diffuse color to an existing mobile Rocketbox rig. The original eye, mouth-interior, teeth, clothing, and card-hair geometry remains animatable. The original mouth and lids are deliberately protected in both geometry and color, so scan lipstick or closed eyes cannot paint over a live vowel or blink. Landmarks in the two JSONs are manually registered, not AI-generated.

| Candidate | Source | Face color | Morphs | Sample GLB |
| --- | --- | --- | --- | --- |
| Mira | HSRD-100, HSR0015-Body-023 LOD1, Digital Reality Lab, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 2048 × 2048 blended photo atlas | ARKit-52 + Oculus 15 | 3,013,340 B |
| Marko | Infinite, 3D Head Scan by Lee Perry-Smith, [CC BY 3.0 Unported](https://creativecommons.org/licenses/by/3.0/) | 2048 × 2048 blended photo atlas | ARKit-52 + Oculus 15 | 2,772,132 B |

Original donor rig, topology, dark hair cards and split facial action deltas are Microsoft's MIT-licensed Rocketbox/HeadBox. The source property is embedded in each output GLB. See [asset credits](../../public/avatars/licenses/Photogrammetry-Route-C.txt) for links, changes and limitations. The HSRD-100 dataset has its own public CC BY license; it is not the lab's separate free-asset bundle that prohibits redistribution on other sites. Real source subjects are not associated with these characters; review internally before pursuing any public production use.

## Reproduce

From repository root, install the locked Node dependencies first (`npm ci`). Install Blender 4.3+, `curl`, `unzip`, and `sha256sum`; keep at least 500 MB free during baking. Then:

```bash
bash scripts/photogrammetry/build-scans.sh /tmp/tykho-photogrammetry
```

The build pins and verifies the scan model/texture and unquantized #77 Rocketbox donor bytes. Source scans and intermediate atlases stay in the working directory. It renders a clean orthographic color projection using only original recorded color; maps registrations by a regularized thin-plate spline and donor-head ray queries; applies the same bounded depth offsets to Basis and every blendshape; and bakes the resulting textured patch back into the donor UV atlas. It packs WebP + Meshopt with only the 2K face color at that size, and fabric/hair/normal maps at up to 1K. The packer fails above 8 MB, if the full set of 67 named channels and key Mixamo joints do not exist, or if insufficient deforming channels remain. The silence viseme is intentionally neutral.

This experiment uses the unquantized #77 donor as Blender source, so its body texture encoding need not be bit-for-bit the same as the current default. The depth fit is bounded (< 13 mm in these assets) and not a wholesale replacement of the head, clothing, or hands. Reset the live call to neutral, then review front, three-quarter, `A`, smiling, blinking and sustained speaking on each candidate. The same geometry is never labeled as a MetaHuman or Avaturn export.
