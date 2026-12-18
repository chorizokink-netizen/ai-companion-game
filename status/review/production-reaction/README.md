# Production Video mode · separate reaction baseline

This is a measurement-only preflight, not a reported production speedup. It does not import the V8 status-review player, prime a new decoder, or change which clips, voice channels, portraits or fallback are selected.

The built game opens the same-origin `video-mode/` iframe only after Video has been explicitly selected. Its prebuilt player uses the signed pack and has its own double-buffered CSS swaps. The existing silent reaction is dispatched after the actual speech path (cached, Piper or paired PC) finishes; preserving that placement is essential. The signed Leonid reaction states are currently used on Mira-1 and Marko-1 only. Other faces and the default 3D call are not treated as missing samples.

The isolated probe starts at the real eligible reaction dispatch, records when the media slot reports a ready frame, and checks when CSS makes that same slot visible across an animation-frame boundary. It is inert unless a local test explicitly installs an in-page callback. It records only the asset id, generic avatar id and timing; no microphone, transcript, credentials, or remote telemetry.

## Reproduce the baseline

Build the exact current app and its video mode using the existing pipeline. Run the new script against that built local `dist` (never use deployed pre-V8 status preview results as a production baseline).

```sh
node --test src/ai/neural-reaction-observer.test.js
REACTION_RESULT=production-webkit.json node scripts/review-production-reaction.mjs webkit 25
REACTION_RESULT=production-chromium.json node scripts/review-production-reaction.mjs chromium 25
```

The suffix is the number of replies per eligible portrait (25 + 25 = 50); it uses synthetic joy, sadness and goodbye fixture inputs through the application UI. A fixture microphone stub prevents access to real input. Missing or timed-out reaction frames are counted, not replaced. This scope measures the cold and repeated selected-asset path from its dispatch, not model generation or the sound latency.

Next candidate: resolve the verified matching reaction blob while the current voice path proceeds, then use an optional bounded muted slot to decode at most one exact reaction. Never delay the existing WAV/Piper/PC path waiting on a visual slot. Abort on pack/session/avatar change, fall back to the old cold path, and compare the on-screen timings and cancellation behavior on both engines before considering any merge.
