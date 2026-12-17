# Living details in the Rocketbox call

Native browser captures, not generated imagery: **390 × 844 CSS**, **DPR 3**
(**1170 × 2532** viewport screenshots and backing canvas). Mira is in the
day kitchen, Marko on the evening loggia. Each row is a real call run.

| Moment | Mira | Marko |
| --- | --- | --- |
| Horizontal swipe: original view, new lens, head follows | [1](mira-swipe-01.webp) · [2](mira-swipe-02.webp) · [3](mira-swipe-03.webp) | [1](marko-swipe-01.webp) · [2](marko-swipe-02.webp) · [3](marko-swipe-03.webp) |
| Head turn: starting angle, vertical swipe, settled turn | [1](mira-turn-01.webp) · [2](mira-turn-02.webp) · [3](mira-turn-03.webp) | [1](marko-turn-01.webp) · [2](marko-turn-02.webp) · [3](marko-turn-03.webp) |
| Reply: baseline, inhaling before the WAV starts, release | [1](mira-inhale-01.webp) · [2](mira-inhale-02.webp) · [3](mira-inhale-03.webp) | [1](marko-inhale-01.webp) · [2](marko-inhale-02.webp) · [3](marko-inhale-03.webp) |

- Eyes aim at the actual phone-lens position during the swipe. A timestamped
  210 ms delay precedes the smooth head/neck follow, including later changes
  in swipe direction. TalkingHead facial expressions and mocap remain active.
- Hair inertia runs on the existing hair vertices without another render
  pass. Blender generated pin/clearance maps from both GLBs. It checked the
  full spring envelope in bind pose and 150 skinned combinations per cast
  (front/turned head, nod angles and chest expansion). It found zero new
  hair/face or hair/garment overlap pairs relative to each matching pose.
- The upper chest breathes more slowly while listening. The first ready
  reply WAV cues the inhalation before its scheduled audio start; no voice
  assets, timbre or lip timings were edited. Reduced-motion mode skips
  the new head follow, hair inertia and physical breathing.
- [Browser audit](capture-audit.json): exact frame/eye/head/chest readings,
  Piper audio start and five matched FPS windows per variant. Both baseline
  and update use the iPhone 13 Chromium profile at the same backing ratio;
  FPS windows are separate from the DPR 3 capture windows. This is profile
  testing, not a physical iPhone measurement.
- [Blender audit](blender-audit.json). Reproduce with
  `node assets-src/talkinghead/alive-details/extract.mjs`, then
  `blender -b -t 2 --python-exit-code 1 -P assets-src/talkinghead/alive-details/audit.py`.
