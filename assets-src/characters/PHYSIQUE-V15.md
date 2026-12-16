# Physique v15

Blender sculpts waist, abdomen, hips, leg circumference and upper arm
circumference around the authored shoulder/elbow/wrist axes. The runtime
evaluates the same closed, orientation-preserving field for skin and clothes,
without new GLBs or textures. Neck, hands and feet stay fixed; the larger
abdomen is forward-biased to preserve v13's calibrated furniture contact.

Across the ten fitted outfits, horizontal Blender waist sections were
27.5–28.2 cm lean and 42.9–46.4 cm full in the male model; 27.1–30.2 cm lean
and 43.8–49.4 cm full in the female model. The least changed pairing was
approximately 56% wider between the two extremes, above the 25% target.
These are front-space widths, not circumference measures. Technical
front/side fit reviews used the shipped fitted body and sport outfit meshes.
The fuller male cinema blanket receives a small local drape adjustment; the
pelvis, 105° seat pose, measured cushion, and both planted feet do not move.

```sh
blender -b --python assets-src/characters/physique-v15.py -- export src/avatar-physique-profile.js
node --test src/avatar-physique.test.js
```
