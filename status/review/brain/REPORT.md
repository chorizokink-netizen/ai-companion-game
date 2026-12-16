# Call brain acceptance

[Друга версія: вибір моделі, хмарний бюджет і нові заміри](./REPORT-v2.md).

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

## Windows PC loopback, 16 December 2026

AMD Ryzen 5 4600H, Windows x64, 15.4 GiB RAM, Node 24.20, Ollama 0.35.0 CPU only,
Piper 1.9.2 / Ukrainian medium (Lada and Mykyta), eight synthetic turns per sample.
The PCM onset proxy is measured from final transcript submission to the first WAV envelope
received on loopback, plus the offset of its first non-quiet 10 ms window (RMS > 0.015).
This excludes network tunnel, browser decoding/device output and any platform speech-recognition delay.
Piper model preloading during server startup took 1.37–2.06 s for these runs; excluded from turns.

| Mode | First turn in sample | Next 7 p50 | Next 7 p95 / max | Within 2 s |
| --- | ---: | ---: | ---: | ---: |
| [Keyless demo + Piper](pc-demo.json) | 151 ms | 126 ms | 181 ms | 8/8 |
| [Warm Ollama + Piper, no first-sentence limit](pc-ollama-unbounded.json) | 911 ms | 2,333 ms | 3,413 ms | 4/8 |
| [Warm Ollama + Piper, 1,250 ms fallback budget](pc-ollama-budget.json) | 831 ms | 1,396 ms | 1,489 ms | 8/8 (5 model replies, 3 local fallbacks) |
| [Preloaded Qwen3 1.7B + Piper, final echo filter and same budget](pc-ollama-instruct-budget.json) | 1,549 ms | 1,433 ms | 1,816 ms | 8/8 (1 model reply, 7 local fallbacks) |

A preliminary cold Ollama run took **9.90 s** to first WAV, before the budget was introduced.
The installed `qwen2.5-coder:3b` also produced awkward or off-topic Ukrainian in this small sample;
it is an adapter/performance sample, not the recommended chat model. On this CPU the preloaded Qwen3 also rarely supplies a completed sentence before deadline. The deadline gives natural
prewritten speech when the local model misses its first sentence, not a guarantee of
a live model reply in two seconds. A real iPhone microphone, acoustic echo and the final
call screen/3D integration are not exercised by these measurements.
