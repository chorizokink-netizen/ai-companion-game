# Production Video mode · separate reaction baseline

For release review after #110, use the [revalidated production-route runs](after-photo-main/README.md). The figures below are the earlier pre-photo measurements.

This is an isolated opt-in Video-mode candidate, not a deployed production change. It does not import the V8 status-review player or change which clips, voice channels, portraits or fallback are selected.

The built game opens the same-origin `video-mode/` iframe only after Video has been explicitly selected. Its prebuilt player uses the signed pack and has its own double-buffered CSS swaps. The existing silent reaction is dispatched after the actual speech path (cached, Piper or paired PC) finishes; preserving that placement is essential. The signed Leonid reaction states are currently used on Mira-1 and Marko-1 only. Other faces and the default 3D call are not treated as missing samples.

The isolated probe starts at the real eligible reaction dispatch, records when the media slot reports a ready frame, and checks when CSS makes that same slot visible across an animation-frame boundary. It is inert unless a local test explicitly installs an in-page callback. It records only the asset id, generic avatar id and timing; no microphone, transcript, credentials, or remote telemetry.

## Reproduce the baseline

Build the exact current app and its video mode using the existing pipeline. Run the new script against that built local `dist` (never use deployed pre-V8 status preview results as a production baseline).

```sh
node --test src/ai/neural-reaction-observer.test.js
REACTION_RESULT=production-webkit-before.json node scripts/review-production-reaction.mjs webkit 25 baseline
REACTION_RESULT=production-webkit-after.json node scripts/review-production-reaction.mjs webkit 25 prewarm
REACTION_RESULT=production-chromium-before.json node scripts/review-production-reaction.mjs chromium 25 baseline
REACTION_RESULT=production-chromium-after.json node scripts/review-production-reaction.mjs chromium 25 prewarm
```

The number is the replies per eligible portrait (25 + 25 = 50); it uses synthetic joy, sadness and goodbye fixture inputs through the application UI. The visible marker has a nonzero CSS opacity check of >0.01 and waits a further animation-frame opportunity; full opacity is recorded separately at ≥0.99. A fixture microphone stub prevents access to real input. Missing or timed-out reaction frames are counted, not replaced. This scope measures the cold and repeated selected-asset path from its dispatch, not model generation or the sound latency.

The synthetic fixture deliberately uses only the signed Leonid states and normal text entry in the app. It does not use a physical microphone or the optional paired-PC renderer. Baseline disables preparation inside the same instrumented bundle; prewarm uses the normal candidate behavior.

## Candidate: passive back-buffer preparation

The film slot that is not displaying the reply is warmed only after the existing player signals that voice playback was dispatched. It waits until the 220 ms outgoing cover releases the back buffer, materializes the exact same verified blob the cold path would play, and leaves the decoded frame at time zero with no forced play, pause or seek. The switch can show that frame immediately if it is still ready; stale, canceled, unprimed or nonmatching clips take the existing cold path. If playback rejects after a warm frame is exposed, the held front is restored. The usual audio, 3D entry, both face sets, and optional paired-PC interface were not changed.

The A/B harness uses the same candidate bundle with preparation disabled/enabled in the test iframe, walks the real app → Video → iframe route, and issues matched synthetic empathy/smile/farewell turns for Mira-1 and Marko-1. It traces the reaction dispatch through the first visible frame, full opacity, and return to visible listening. The speech column measures the app's first playback dispatch after starting the reply, not audible PCM. Signed static assets were served from a loopback mirror of the game's GitHub Pages; no production app was modified and physical Safari has not been tested.

### Initial actual-route comparison

Six turns per variant; each cell is nearest-rank p50 / observed maximum, milliseconds. This is a small comparison, not a population p95 claim.

| Engine / measure | Disabled | Enabled |
|---|---:|---:|
| Chromium 159, first visible reaction | 91.1 / 103.3 | 48.5 / 56.1 |
| Chromium 159, full opacity | 252.3 / 266.6 | 201.4 / 222.5 |
| Chromium 159, first speech dispatch | 81.9 / 258.1 | 64.6 / 80.8 |
| Chromium 159, visible return to listening | 835.9 / 866.6 | 779.2 / 791.0 |
| WPE WebKit 26.5, first visible reaction | 237 / 427 | 57 / 60 |
| WPE WebKit 26.5, full opacity | 345 / 553 | 203 / 210 |
| WPE WebKit 26.5, first speech dispatch | 180 / 240 | 152 / 272 |
| WPE WebKit 26.5, visible return to listening | 1009 / 1340 | 831 / 857 |

[WebKit baseline](comparison-webkit-baseline.json) · [WebKit prepared](comparison-webkit-prewarm.json) · [Chromium baseline](comparison-chromium-baseline.json) · [Chromium prepared](comparison-chromium-prewarm.json). All six prepared turns per engine consumed a decoded back-slot frame and returned to visible listening. The warmer starts after the measured voice dispatch; the small sample's speech maximum was higher, so these runs alone do not prove an audio-latency improvement. This is distinct from the separate six-portrait V8 lab player.

For the recorded static-mirror run, build the branch's iframe bundle with the same esbuild options as scripts/build-video-mode.mjs (Safari 17, minified ESM, media BASE_URL ./), then supply its absolute path as REACTION_PREVIEW_JS and use REACTION_PAGES_ASSETS=1 plus a local REACTION_STATIC_CACHE directory. The mirror only reads the canonical public Pages path; the browser reaches the ordinary game application and Video iframe at loopback, and the fixture replaces only the iframe JS. The two browsers' cached manifests and all six reaction MP4 SHA-256 values were checked against the same manifests. The shell files and Piper worker also have matching across-engine SHA-256 values recorded in [benchmark provenance](benchmark-provenance.json). The measured iframe SHA-256 can be reproduced with esbuild 0.25.12:

```sh
node --input-type=module - <<'JS'
import {build} from 'esbuild';
await build({entryPoints:['preview/neural/entry.js'],bundle:true,format:'esm',target:'safari17',
 minify:true,define:{'import.meta.env.BASE_URL':'"./"'},outfile:'/tmp/production-reaction-preview.js'});
JS
```

Set `REACTION_PREVIEW_JS=/tmp/production-reaction-preview.js` when using the static mirror. Use the existing Playwright install through `REACTION_PLAYWRIGHT_MODULE` if needed, not a new browser installation. To reproduce the summary from the raw artifacts:

```sh
node scripts/analyze-production-reaction.mjs status/review/production-reaction comparison 6
node scripts/analyze-production-reaction.mjs status/review/production-reaction extended 50
```

### Extended actual-route comparison

Fifty matched turns per variant per engine, 25 for each supported portrait. Trials with the same portrait, utterance order and signed clip are paired. Each series was run sequentially, not randomized between variants. Times are p50 / p95 / maximum in milliseconds; the first-visible marker requires a decoded frame, nonzero opacity and a browser paint opportunity.

| Engine / measure | Disabled | Enabled |
|---|---:|---:|
| Chromium 159.0.8154.110, first visible reaction | 84.3 / 99.6 / 117.9 | 42.3 / 55.2 / 56.5 |
| Chromium 159.0.8154.110, full opacity | 247.4 / 265.1 / 268.2 | 210.9 / 228 / 232.5 |
| Chromium 159.0.8154.110, visible return to listening | 806.6 / 842.2 / 961.6 | 750.8 / 792.2 / 798.5 |
| Chromium 159.0.8154.110, first speech dispatch | 531.7 / 639.5 / 789.6 | 531.8 / 671.2 / 707.7 |
| Chromium 159.0.8154.110, First frame ≤300 ms | 50/50 | 50/50 |
| Chromium 159.0.8154.110, First frame shown | 50/50 | 50/50 |
| Chromium 159.0.8154.110, Prepared decoded frame used | 0/50 | 50/50 |
| WPE WebKit 26.5, first visible reaction | 165 / 241 / 346 | 69 / 165 / 304 |
| WPE WebKit 26.5, full opacity | 307 / 373 / 507 | 203 / 218 / 304 |
| WPE WebKit 26.5, visible return to listening | 857 / 978 / 1138 | 741 / 911 / 1172 |
| WPE WebKit 26.5, first speech dispatch | 612 / 1160 / 1658 | 598 / 1074 / 1147 |
| WPE WebKit 26.5, First frame ≤300 ms | 49/50 | 49/50 |
| WPE WebKit 26.5, First frame shown | 50/50 | 50/50 |
| WPE WebKit 26.5, Prepared decoded frame used | 0/50 | 50/50 |

Both variants reached visible listening and emitted a first voice-dispatch marker in all 50 turns per engine. No missing runs were replaced. The p95 target applies to the first visibly blended reaction, not full opacity or the wait for speech to finish.

Preparation is causally downstream of the first voice dispatch for that reply. The dispatch values above are measured safeguards, not evidence about physical speakers or continuous audio quality. The real app and Video iframe were exercised in both engines with the locally mirrored, SHA-checked static Pages fixture. WebKit ran in an iPhone 13 browser profile, not on physical iOS.

[Matched summary](extended-summary.json) · [Chromium disabled](extended-chromium-baseline.json) · [Chromium enabled](extended-chromium-prewarm.json) · [WebKit disabled](extended-webkit-baseline.json) · [WebKit enabled](extended-webkit-prewarm.json).
