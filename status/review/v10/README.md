# Activities v10 · portrait review

Eight in-game captures at 390 × 844: cooking (chopping and stirring), movie
night (both avatars), board game (thinking and moving a piece), the stirring grip,
and the forehead hairline. `results.json` records the pose times and requests.

The activity sets are requested at their own stations. Starting in the room
requests none of the six v10 GLBs; choosing an activity requests only its props
and motion. Blender authoring and rebuild notes: [activity sets](../../../assets-src/ACTIVITIES-V10.md)
and [hand proportions](../../../assets-src/characters/PROPORTIONS-V10.md).

To reproduce the stills:
```sh
VITE_V10_REVIEW=1 npm run build
REVIEW_WEBKIT=1 node scripts/review-v10.mjs
```
The fixed-pose photography controls are disabled in production builds.
