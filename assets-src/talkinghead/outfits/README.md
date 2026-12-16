# Separately skinned call tops

Four garments are authored in Blender from the accepted TalkingHead body and tee fitting: Mira’s sage knitted sweater and slate/clay plaid home shirt; Marko’s fjord hoodie and oatmeal turtleneck. The modeling, fitted necklines, weights, trim and fabric are original Blender work. No outside clothing, images, or generative tools were used. The base avatar GLBs, hair and gestures are not modified.

Every top carries the existing rig’s 67 named joints and its garment-specific inverse binds, in metric position space. The game remaps the accessory joints onto the existing live bones. It keeps the original trousers, face, neck and hands, and hides the tee and its trim only while a replacement is active. Mira’s combined outfit mesh is separated for display by connectivity, not fixed source index offsets (the build reorders and simplifies topology). Marko’s tee and trousers already have separate primitives.

## Rebuild

From the repository root, with Blender 4.3 and the project’s npm dependencies:

```sh
WORK=/tmp/tykho-call-tops
mkdir -p "$WORK/reference" "$WORK/raw-mira" "$WORK/raw-marko"
for cast in mira marko; do
  git show bc9bab941b5b44e83c2d02a367769bdc4123bcea:public/avatars/$cast.glb > "$WORK/reference/$cast-v10.glb"
  node assets-src/talkinghead/transport.mjs prepare "$WORK/reference/$cast-v10.glb" "$WORK/reference/$cast.glb"
done
blender -b --python-exit-code 1 --python assets-src/talkinghead/outfits/build_mira_outfits.py -- "$WORK/reference/mira.glb" "$WORK/raw-mira"
node assets-src/talkinghead/outfits/finalize_mira.mjs public/avatars/mira.glb "$WORK/raw-mira" public/avatars
blender -b --python-exit-code 1 --python assets-src/talkinghead/trim_marko_fast.py -- "$WORK/reference/marko.glb" "$WORK/reference/marko-fast.raw.glb"
blender -b --python-exit-code 1 --python assets-src/talkinghead/outfits/build_marko_tops.py -- "$WORK/reference/marko-fast.raw.glb" "$WORK/raw-marko"
node assets-src/talkinghead/outfits/pack_marko_tops.mjs public/avatars/marko.glb "$WORK/raw-marko" public/avatars
node scripts/check-call-tops.mjs
```

The Blender scripts build their fabric details themselves. The Node steps only reconcile rest transforms to the game rig and pack the exported meshes and textures; the app never reassigns the base avatar’s quantization-specific inverse binds to a garment. [Game review](../../../status/review/outfits/README.md).
