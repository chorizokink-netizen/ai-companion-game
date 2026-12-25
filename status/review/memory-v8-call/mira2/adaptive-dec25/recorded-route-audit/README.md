# Recorded-path audit — 2026-12-25

Source revision `b9cab183269b6a06fce74cf765e51de9f12d4823` (`memory-v8-mira2-native-mse-preflight`). Offline execution of the **actual** `previewDialogue`, `warmMicClarification` and `selectPreviewDialogueClip` functions against the pinned V8 diagnostic manifest, with memory disabled as in the simulator probe. Neither native playback nor audible output is measured here.

| Conversation tier | Opening exact clip | Exact V8 responses / 100 injections | No exact V8 response |
|---|---|---:|---:|
| SE (night) | intro-night | 1 | 99 |
| iPhone 13 (day) | intro-day | 1 | 99 |

Both the existing four-prompt/SE two-prompt sequence and the suggested positive control “Я дуже рада.” select `rich-mira-joy-01` on the first joy turn. Repeating the input does **not** make every turn use this file: dialogue variety returns different phrases. The 100 recognition injections in yesterday's diagnostic therefore cannot establish a full voiced conversation. Replacing the varied replies with the same recording would be a change in behavior, not a valid test fix.

`route-audit.mjs` reproduces the four cases. `results.json` contains exact clip selections and counts. Seven unit tests for the proposed pure per-lease verification contract (`node --test lease-proof.test.mjs`) passed. The verifier is **not wired into the production runtime or native harness**. Its test PCM metadata is synthetic, not a capture. It distinguishes real native end from player timeout, requires release after end, tracks each presented clip separately, requires independent lease-bound audible/mute output proof, and rejects a run with silent fallback or no late recorded speech. The capture path still needs implementation and native verification on the nominated endpoint; source AAC RMS and track metadata are not output proof. The three derivative clips remain diagnostic-only, not production-approved. No release criteria are relaxed, and Mira 2 is unchanged.
