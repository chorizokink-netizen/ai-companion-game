# SE 270×480 corrective-seek diagnostic — 24 Dec 2026

Exact test commit 84e5b6f114ee680cdd3b69ae8a7b0d29f9a31e93; public CI run 51624074979. Same compact Mira 2 input, one native video element, one active path/slot, no video Blob or speculative preload. 60.124527 s, 5 turns, 981 presented frame callbacks = 16.316 FPS. Active PSS peak/end +57.105 MB; max from the original single pre-Answer PSS sample +272.980 MB. No crash, but cadence and memory failed.

The corrective seek attempted once (1/30 s) after a 1002 ms measured stall. From 26.04 through 50.94 s the clip remained at currentTime 0, frame count 828, readyState 4, paused false and seeking false. The seek did not revive the native timeline; changing to an actual reaction clip did. Seven regular native release boundaries were observed. Compared with run 51622764622, active peak was smaller but no causal memory improvement is established; startup and cadence still fail.

Private artifact ZIP digest verified as 1a46c37a4e29ac57fc7db87561c8c60434ae68b1d6f7edd89f3c324841ab1921. Aggregate graph only, no raw system metadata. Next targeted experiment: if the one corrective seek does not restore actual timeline progress, unload the same active clip and await confirmed empty state before reusing its existing URL, never another clip or speculative decoder. Native Apple simulator gate remains separate.
