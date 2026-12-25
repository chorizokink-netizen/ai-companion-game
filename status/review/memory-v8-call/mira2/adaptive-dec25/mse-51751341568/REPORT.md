# ManagedMediaSource Apple preflight — 25 Dec 2026

Exact revision `b9cab183269b6a06fce74cf765e51de9f12d4823`, GitHub Actions run 51751341568, standard Apple ARM simulator iOS 18.5; not physical devices or production. Artifact ZIP SHA-256 independently verified: `130f2e24108d34d5d3c6ea482dfe46f81192f2f9e087e25faf2e3c7bc7c3953a`. Source-bound lossless fMP4 remux proof retained; same Mira 2, original encoded video and speech AAC packets per tier.

| Device | Observed time from answer to error | Sampled peak increase (pre-answer median) | Releases with empty buffer | Outcome |
|---|---:|---:|---:|---|
| SE 270×480 | 4.851 s | +24.789 MB | 1 | Next clip media error (`ended failed`) |
| iPhone 13 1080×1920 | 52.333 s | +59.008 MB | 2 | Native end timeout on rich speech |

Both had one ManagedMediaSource, one SourceBuffer, no live attachment URL after sourceopen and only one concurrent network clip path, no incorrect tier. No result or ended record; full-window coverage invalid on both, no 180-second or 20-minute pass and no reported FPS. The observed partial peaks are not final figures. In the 13 trace, media time remained 3.133 for ~4 s before listening resumed; after listen, it remained 8.821 for ~12 s before rich speech resumed. Then 4.2 s held with readyState 2 until timeout. The SE cleared its first greeting buffer before the next error. Raw callback count exceeds the encoded 30 FPS rate during early segments, so a callback count alone is not frames presented; the next diagnostic must deduplicate timestamps per lease. Native track metadata is not audible PCM proof. CI failed.

Graphs are curated from sampled physical footprint and native media clock; screenshots are full original dimensions, app-only WebP copies of visually inspected failure frames (no crop or identity edit). These reflect a **bare diagnostic**, not the production call UI.
