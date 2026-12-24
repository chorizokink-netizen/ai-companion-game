# Mira 2: recorded dialogue variety

Scope: the normal Mira 2 video-call dialogue only. The existing V4 and V3 signed inventories still contain **53** voiced clips each. No recording, audio track, face asset or voice model was created or changed. The new response priority makes more of those existing, exact-text recordings reachable, then uses the existing runtime voice path for novel text. It never substitutes a differently worded movie for a new runtime line.

## Deterministic conversation evidence

`node --test preview/neural/mira-2-voiced-dialogue.test.mjs preview/neural/preview-missing-lines-match.test.mjs src/ai/rich-local-dialog.test.mjs`: **16/16 passed**. The first 50-turn comparison uses 11 independent sessions with repeated greeting, tiredness, sadness, loneliness, farewell, thanks, invitation to talk, goodnight, hard day, joy and general prompts. Same rich dialogue engine without Mira 2's new priority is the baseline. This is a selection test, not a physical microphone or playback benchmark.

| Measure | Before | Mira 2 candidate |
| --- | ---: | ---: |
| Exact-text signed V4 selections in 50 turns | 20 | 41 |
| Distinct exact signed clip IDs | 12 | 29 |
| Additional distinct signed choices exercised | 0 | 17 |

Newly reachable exact signed IDs in this fixed corpus: `hello`, `hi`, `how-are-you`, `how-day`, `understand`, `listening`, `together`, `sorry`, `see-you`, `bye`, `please`, `of-course`, `okay`, `good`, `good-night`, `hard-day`, `great`. All 29 unique priority/direct signed strings were matched to the actual Mira 2 V4 and V3 source manifests, including byte lengths and SHA-256 of their existing media files (58 integrity checks). Existing first tired, joy and food V4 responses remain unchanged. The separate 55-turn mixed-call test checks **55 distinct response texts, 29 distinct exact signed clip IDs, 0 duplicate media IDs**; the other 26 text responses use the existing runtime voice/caption path when supported. An alias for an already-used short recording no longer counts as fresh dialogue.

The seven additional runtime-only general options and narrow courtesy/identity/night responses have no new prebaked media; the existing runtime TTS and caption fallback are unchanged. A direct AI identity question states that Mira is an AI, while factual name/pet recall, safety, quiet requests and topic refusal retain their existing priority. Archived faces and 3D dialogue do not opt into this selection.

## Real entry-point smoke

`scripts/review-mira-2-voiced-variety.mjs` enters the normal built game as an emulated iPhone 13 and injects eight recognized-text events through the SpeechRecognition interface (not acoustic recognition). It requires eight distinct exact clip IDs, matching subtitles, nonzero decoded PCM, return to listening, no disabled-face requests and no page errors. The resulting `variety-browser.json` records actual browser observations when run. Physical microphone/voice recognition is not inferred from that fixture.

Final local production entry smoke: **8/8** different clips with identical signed captions, real decoded PCM 26,969–210,500 nonzero samples per reply, and return to listening. The first and second repeated «Привіт!» yielded `hello` then `hi` after the finite echo grace fix; all remaining selected media matched the intended support/courtesy/night responses. No page errors, disabled-character requests, fabricated clips or native-mic claim. `variety-browser.json` and `variety-mira-2-reply.webp` are the observed browser evidence.
