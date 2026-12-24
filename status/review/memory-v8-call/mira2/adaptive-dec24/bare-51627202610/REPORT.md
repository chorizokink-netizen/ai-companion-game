# WPE SE bare-media control — 24 Dec 2026

Commit ea4615010e9b7bc8bde23b0b4100ddf674a73ffd, public CI run 51627202610. Both arms use the same existing 270×480 / 30fps Mira 2 footage, one native video element, no game/iframe/player logic, no speculative requests. Fresh software WebKit browser for each arm.

- Bare night-listen clip: page crashed after 0.575 seconds of listening, nine presented frames; full PSS increase +115.813 MB. No cadence conclusion from the partial run.
- Exact AAC greeting then serial source unload / verified empty / same listening clip loop: 42.32 s listening, 263 presented frames; measured 6.113 FPS, 33.184 s max stall. Full PSS increase +144.936 MB; one active media path, no page crash.

This reproduces the stalled native loop/page loss even with no game code. It strengthens Linux WPE software-decoder/platform attribution, does not establish real Apple hardware behavior or prove there is no separate app-level issue. Do not continue arbitrary game changes solely to pass this Linux control.

Artifact privately SHA-256 verified 999010e9b953fcfb2ef5e63ebc0b919bb5b32ca54438dea07c65a12f41167494. Aggregate figure only.
