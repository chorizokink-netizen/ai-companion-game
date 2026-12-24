# Mira 2 V8 — release triage, 24 Dec 2026

**Not release-approved.** Owner's original 1080×1920 V8 clips and exact original AAC remain unchanged. Single Mira 2, no other identity pixels or characters. Latest separately generated native 1080×1920/30fps three diagnostic pairs: [articulation-phoneme-eased](articulation-phoneme-eased/README.md). Independent Ukrainian forced alignment (MFA) found missing lip closures in initial candidate; corrected /p,b,m/ cues and eased onset/tail. All 16 sampled bilabial closed frames preserve source native lips, with zero synthesized oral pixels at those samples; exact original AAC hashes and source portrait, raw endpoints identical, nonclosed decoded frames have no adjacent duplicates. Visual geometry is approximate rather than production-approved.

## Runtime: strict 30 MB cap, 1200s/100-turn gate

These are WPE WebKit viewport-profile diagnostics, not physical iPhones. All values decimal MB; actual native presentation FPS from elapsed time, not UI rAF. Peak/end are growth from active-listening baseline; startup delta is separately preserved in the receipts, never hidden.

| Run / test | iPhone 13 peak/end MB | SE peak/end MB | Observed implication |
|---|---:|---:|---|
| 51506128770 original V8 25fps | +90.20 / n/a | +311.65 / n/a | 20 min aborted (native memory) |
| 51509204825 bare 90s native loop | — | +44.47 / +43.57 | even one clip without app transitions/no blob exceeds cap |
| 51556802219 default vs openh264 | switch +96.89/+81.08 vs +121.37/+98.19 | switch +209.17/+201.15 vs +113.18/+112.22 | both actual decoder factories verified; neither passes |
| 51558037841 native AAC mux | +78.45/+57.05 | +102.68/+79.43 | native one-clock, 13 full recorded speech; SE night greeting failed |
| 51559552620 #146 plus source-mouth | +38.76/+13.67 | +211.92/+203.80 | exact SE greeting match requested but no presented frames |
| 51563101015 greeting first | +118.40/+105.34 | +238.09/+225.37 | both greetings fully present, rich both 4.166s; no memory pass |
| 51566274168 native emptied boundary | +362.80/+282.58 vs default +0/-23.13 | +361.00/+324.31 vs default +104.69/+92.94 | seven factual empty boundaries per arm; waiting worsened growth; reject |
| 51567256770 latest eased pairs | +117.12/+95.39, 29.450 fps | +163.90/+159.13, 29.362 fps | full recorded opening + rich, both smoke failed; strict full gate not executed |
| 51568918448 camera compositing | — | default +98.38/+93.61; 2D +280.80/+264.95; off +168.82/+153.36 | camera alternatives not a solution; restore original 3D |

In latest eased run, WPEWebProcess peak growth = +151.736 MB iPhone 13 (+149.905 anonymous, +1.831 file, 0 shared memory); +173.879 MB SE (+171.913 anonymous, +1.966 file, 0 shared memory), offsets from other processes result in the total above. Browser heap wrapper growth was much smaller in prior snapshots; exact allocator cannot be determined from anonymous PSS alone. Native decoded storage/GL/heap allocations may all contribute. H.264 derivatives use one reference and no B frames, native 1080/30, no resolution drop. One active native clip, metadata preload, immediate src release, no video Blob or canvas decode; repeated Range requests for same listen loop are not a second concurrent path. Native packet-copy AAC mux preserves streams and avoids separate WebAudio buffers. Keep greeting-first change in diagnostic candidate, reject teardown wait and compositor mode changes; do not lower resolution or weaken gate to make CI look green.

Actual Apple simulator attempts: iOS26.2 run 51555705309 timed out launching after boot (SE arm canceled); async retry 51558266700 canceled; iOS18.5 51565683000 both canceled with no logs; macOS26/iOS26.4 run 51568461461 reached npm ci but missing ffmpeg before simulator; corrected dependency retry 51569013040 actually launched exact iPhone SE (3rd gen), iOS 26.4.1 (375×667, scale 2), but the diagnostic clicked the uninitialized incoming screen (missing portrait, no media requests), so no first native frame and no valid active memory/FPS. [Raw launch receipts](ios26-51569013040/README.md). Harness readiness fix on exact 19b51c5fff3790d458ac994d75911538b8826e12 (run 51572203233) was queued at 11:10 and 11:20 UTC; at 11:30 UTC GitHub reported completed/failure, exact SE job canceled without steps or logs and no artifacts. [Run receipt](ios26-51572203233/README.md). Actual Apple playback, memory and FPS remain unverified. Free native runner attempts exhausted; do not treat these as native measurements. These are diagnostic, not native playback evidence. No other hardware substituted. PR #138 is still open/nonmergeable; no memory PR merged nor Pages deployment.

## Pointers

- Latest phoneme and onset checks: [articulation-phoneme-driven](articulation-phoneme-driven/README.md), [articulation-phoneme-eased](articulation-phoneme-eased/README.md).
- [Existing native controls](native-controls-dec24/README.md) with decoder selection and raw evidence.
- [Greeting-first](greeting-first-51563101015/README.md), [teardown boundary](release-boundary-51566274168/README.md).
- [Latest eased runtime and PSS categories](eased-gate-51567256770/README.md), [compositor](compositor-51568918448/README.md).
- Exact latest diagnostic candidate branch memory-v8-mira2-eased-gate, head 1d01843a00905a1abc98c60d50f3ac2bfded7477. Actual iOS control memory-v8-mira2-ios26-control corrected head 19b51c5fff3790d458ac994d75911538b8826e12 (dependency and readiness fixes). Review branch is evidence only.

Release requires true 1200s/100-turn pass, native near-30 fps verified on target profile, peak and endpoint ≤30,000,000 bytes, authoritative visual/runtime quality, and green CI. No claim of release readiness from a 60s smoke or from a green unrelated main deploy.