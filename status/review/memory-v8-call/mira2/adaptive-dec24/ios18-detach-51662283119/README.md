# Same HTMLVideoElement detach control — 24 Dec 2026

Run 51662283119, head 032e733b30faa77b709fb7ac3c732079f5df5f66. Same source-bound 1080 × 1920, 30 FPS clip fixture, same Apple arm64/iOS 18.5 iPhone 13 simulator host, fresh 360-second bare serial cases. The detach arm removes the **same** video element from the DOM after clearing its source/loading, then reattaches it before assigning the next clip; no second element, no prefetch.

| Case | Elapsed | FPS / worst 10s | Observed full peak increase | GPU peak | Active peak/end increase |
|---|---:|---:|---:|---:|---:|
| Serial | 360.070 s | 25.681 / 9.689 | ≥811.188 MB | 805.65 MB | +771.219/+31.163 MB |
| Same-element detach | 360.058 s | 24.540 / 11.581 | +546.298 MB | 539.67 MB | +508.794/+39.224 MB |

MB = 10^6 bytes. Serial had 3.560 and 3.823-second sampler gaps and failed coverage; measured peak is a lower bound. Detach had valid full coverage with 525/525 samples and 7 pre-answer samples showing each of the four stable processes. Both had 30 transition cycles, two recorded starts with unproved PCM, one source/slot/path, zero Blob URLs, ended all empty. Both gate failures. Detach lowered the observed peak from this baseline but remained far over budget, worsened average frame cadence, and had higher end growth; previous independent serial run had observed +302.042 MB. This is not a robust fix, is not shipped. The direct Apple codec loop, serial switches and motion controls jointly demonstrate native platform/decoder/compositing contributions independent of JS ownership; the exact physical-phone behavior is not known. No more unchanged tests or production claims without new evidence.

[Graph](matched.svg) | [Aggregate measurements](metrics.json)
