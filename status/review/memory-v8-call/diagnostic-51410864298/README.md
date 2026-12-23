# Mira V8 native-range diagnostic — 2026-12-23

[Actions run 51410864298](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51410864298), exact tested revision `5f31d75fbbba359002f949310b6c836723dad969`. This is a diagnostic of the original silent 1080×1920 H.264 Mira 1 states (25 fps, SHA-256 verified); speech is synthetic in the harness, not a released voiced V8 pack. Both gate arms use the same untouched source bytes. Production and main were not changed.

## Uninstrumented gate: 1,200 seconds, hard 30,000,000-byte limit

| WebKit device profile | Before | Native-range candidate | Result |
|---|---:|---:|---|
| iPhone 13 | +132,935,680 B, 100 turns | +87,209,984 B, 100 turns | FAIL |
| iPhone SE | aborted after ~262 s / 22 turns (WPE video meta 1088×1920 instead of 1080×1920) | +99,586,048 B, 100 turns | FAIL |

Both candidate arms observed only verified-range transport, max one sourced video, max two slots, zero video Blob URLs, and passed the hangup checks for active video source/Blob URL counts before failing the memory limit. Actual cache deletion at hangup and exact status-206 counts were not instrumented by this run; do not infer them from the transport label alone. SE startup PSS 654,654,464 B, end 754,240,512 B; the WebProcess alone grew 98,767,872 B, with approximately 85 MB of total growth by 62 seconds. This is native-process growth; it does not prove which native decoder allocation retains memory or prove an application JS leak.

## Profile artifacts (partial, not acceptance passes)

Both profile jobs were cancelled at the job timeout. iPhone SE baseline completed (profiled +143,839,232 B; not comparable to an uninstrumented gate), snapshots at 0/300/600/1200 s; candidate only t=0. iPhone 13 baseline interrupted, candidate only t=0. Candidate screenshot and initial heap were captured in both profiles; later candidate snapshots unavailable. Do not treat cancellation as a successful soak. SE baseline JSC object bytes 4,905,133 / 7,754,493 / 8,192,417 / 7,662,964; DOM 99 nodes; WebKit Memory.other 415,880,260 / 626,147,580 / 627,537,314 / 599,412,444 bytes. Native categories are not additive with PSS.

Images here are dimension-preserving WebP review copies of the genuine CI captures. Original lossless PNGs, raw heap snapshots, full samples and logs are in the artifacts below; PNG SHA-256 and exact RGB comparison are in the frame comparison JSON. iPhone 13 viewport identical, but full-resolution readbacks differ (1,950,673 pixels); SE viewport and readbacks differ too. This is not a matched-frame proof of identical rendering; original H.264 inputs are unchanged.

- [SE gate](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51410864298/artifacts/17696538540)
- [iPhone 13 gate](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51410864298/artifacts/17698946931)
- [SE profile](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51410864298/artifacts/17701850284)
- [iPhone 13 profile](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51410864298/artifacts/17701361641)

## Release status

No PR/merge/Pages deployment: the strict memory gate fails, and the production native voiced Mira 1080×1920 pack has not been established. A repeat on the same WPE/GStreamer implementation without a specific decoder or lifecycle correction is not a justified proof of a release. The diagnostic is not physical iOS testing.
