# Call brain acceptance

- Automated coverage includes four mocked streaming wire formats, split Ukrainian UTF‑8, audio emitted before the final model fragment, cancellation, no-key demo, age gate, country-specific crisis contacts, SQLite persistence/isolation/deletion, and browser playback queue.
- The real Ukrainian Piper integration checks that both speakers produce distinct WAVs, with sample-aligned visemes. It is conditional on `PIPER_MODEL` and `PIPER_PYTHON`; the primary test suite is keyless.
- Claude, Gemini, OpenAI and cloud TTS use deterministic protocol fixtures, not paid/live credentials.

## Reproduce
From the repository root, configure the local Piper model as documented in [docs/visemes.md](../../../docs/visemes.md), then run:
```sh
node --test
node scripts/bench-call-brain.mjs
```
The benchmark times a final text turn at the point where a finished microphone transcript is handed to the app. It measures loopback-to-first-decodable-WAV and the time of the first audible PCM window in that WAV; it does not measure microphone stop or physical sound output from speakers.
