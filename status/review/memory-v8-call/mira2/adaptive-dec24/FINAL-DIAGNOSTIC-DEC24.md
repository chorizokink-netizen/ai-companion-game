# Mira 2 V8 memory and cadence — 24 Dec 2026 diagnostic status

**Release blocked.** No new memory-release PR/main merge/Pages deployment. Mira 2 identity unchanged, full 1080 × 1920 / 30 FPS source resolution retained on iPhone 13, compact 270 × 480 only for SE. Native direct one source and one clip slot, no Blob, immediate source release, metadata preload, verified one active HTTP media path and all released at end. This is an improvement in resource ownership but not a proven physical footprint or cadence fix.

The complete [20-minute Apple simulator cases](ios18-51641110014/README.md) (flat diagnostic only) ran 1200.073 and 1200.005 seconds; SE +56.009 MB full peak, iPhone 13 27.860 FPS with +252.660 MB full peak. Lowest 10-second frame rates 13.567 and 13.089. CI failed both strict gates, no acceptance. Earlier 13 +602.069 MB result is not a controlled comparison. No release-quality V8 dubbed source or independent playback PCM proof; the three diagnostic pairs are not production-approved. Each of the two simulator cases had 100 synthetic turns but only two actual recorded starts.

Further same-host Apple tests:
- [Handheld on/off](ios18-motion-51650815618/README.md): 420 s each at 1080, +1082.034 / +215.010 MB full peak; 25.708 / 25.012 FPS. Motion worsens GPU peak; disabling is not a solution.
- [Bare player loop/switch](ios18-bare-51656497252/README.md): 420 s each, observed lower bounds ≥79.480 and ≥302.042 MB, 28.372 / 25.106 FPS; both coverage failures. Reproduces native codec churn without game code.
- [Same-element detach](ios18-detach-51662283119/README.md): 360 s each, observed ≥811.188 MB baseline (coverage incomplete), +546.298 MB detach (complete coverage); 25.681 / 24.540 FPS. No robust improvement, no adoption.

The diagnostic fixture's full-size clips already use one H.264 reference and zero B frames. An SE-only resolution reduction does not change the large full-size native GPU peaks; lowering 13 quality, suppressing the motion or relaxing the gate would not satisfy user requirements. Further useful validation requires production-approved Mira 2 V8 speech source assets, hardware/native behavior independent of this shared simulator, and the final integrated head with all release gates green. No arbitrary repeat or green claim; preserve reports for the next engineering pass.
