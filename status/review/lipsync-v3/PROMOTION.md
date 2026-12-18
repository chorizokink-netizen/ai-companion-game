# MuseTalk V3 promotion gate

This change records tuned V3 code and review evidence only. It does not activate a new pack, change the public call runtime, or include the rejected V4 sharpening implementation.

- On the frozen 20-utterance, 240-event matched-encoding check, the tuned V3 result was **171/240 (71.25%)** versus **161/240 (67.08%)** for the MuseTalk baseline. The untranscoded source scored **162/240 (67.50%)**. These are visual event matches, not a manual lip-reading or quality score.
- On the complete 318-clip, six-portrait corpus, the first experimental V3 packs scored **1940/3480 (55.75%)**, with a maximum package size of **10.42 MB**. The smaller sample is not a valid proxy for full-corpus readiness.
- Keep the existing playback packs until V3 passes **at least 70%** on all 318 frozen utterances and **at most 12,000,000 bytes** per portrait. Preserve the verified Leonid state files and exact audio/timing.

[V3 matched-encoding source](https://github.com/chorizokink-netizen/ai-companion-game/blob/8cb9074d9939b210cab18b0be52208a7f2be8111/status/review/lipsync-v3/codec-study/README.md) · [318-clip experimental report](https://github.com/chorizokink-netizen/ai-companion-game/blob/d068fe1694beb17acf2d90d9292a99b54e26e944/status/review/lipsync-v3/full-round/README.md)
