# Phone-call presence v26

The home scene is always a close-up call portrait. The existing room and
activity files are retained for the avatar editor and stacked PR history,
not loaded into the call. Call framing has no live room geometry,
postprocessing targets, or additional shadows. A Blender lens-defocused
plate reuses the actual room objects and warm floor lamp; the tiny grain
tile remains static and the existing call lights drift by less than 3%.

Both avatars share ten ordinary FK clips baked in Blender. Base posture
loops breathe through hips, chest and shoulders and move continuously;
lens-directed gaze uses quick eased shifts and stays on-camera about
70% of the neutral cycle. During a call, recognition results and pauses
in text entry trigger acknowledgements without a new microphone
permission or audio processing. A question/exclamation can draw a brief
raised-brow reaction. Longer quiet periods alternate thought, cheek rest
and a hair adjustment. Entering/exiting the call plays one wave; closing
waits for the farewell clip (with a fail-safe if 3D is unavailable).

```sh
WORK=/tmp/call-v26
mkdir -p "$WORK"
blender -b assets-src/characters/humanoid.blend -t 4 --python-exit-code 1 \
 --python assets-src/call-motion-v26.py -- "$WORK"
node assets-src/pack-call-motion-v26.mjs "$WORK/call-motion-v26.raw.glb" \
 public/models/activities/call-motion-v26.glb
blender -b assets-src/room.blend -t 6 --python-exit-code 1 \
 --python assets-src/call-room-v26.py -- "$WORK/room-v26.png"
node --input-type=module -e "import sharp from 'sharp'; await sharp('$WORK/room-v26.png').webp({quality:79}).toFile('public/models/call-room-v26.webp'); await sharp('$WORK/grain-v26.png').webp({quality:62}).toFile('public/models/call-grain-v26.webp')"
node assets-src/split-call-expressions-v26.mjs public/models/activities/call-expressions-v24.glb public/models/activities
python assets-src/manifest-call-v26.py
node --test src/*.test.js
npm run check:models
VITE_V24_REVIEW=1 npm run dev -- --port 4173
node scripts/review-v26.mjs
REVIEW_WEBKIT=1 REVIEW_SE=1 node scripts/review-v26.mjs
```

The WebKit run is a Linux browser with an iPhone SE viewport and profile,
not a device benchmark. The review test observes the greeting, pause
reaction and farewell through the actual call controls before pinning
pose phases for the 390×844 screenshots.
