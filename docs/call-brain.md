# Video call brain (protocol v1)

The screen owner connects final speech recognition (or submitted text) to `POST /api/call/turn`.
This PR does not change the call screen, microphone permissions, 3D assets, materials or frame budgets.
Web client: import `unlockCallVoice` and `runCallTurn` from `src/ai/call-brain.js`.
Call `unlockCallVoice()` synchronously on the actual Start Call / unmute gesture for Safari.
Create an `AbortController` per turn; abort on hang-up, mute or interruption before submitting another.
The browser passes a final transcript, never a microphone recording, to the endpoint.

## Request

Same origin allowlist and Bearer access token as `/api/chat`. A separately generated `X-Memory-Key`
is sent by the browser only when the person opts into “remember between calls” (`config.remember === true`).
Use their configured crisis country (not the transcript's language). JSON:

```json
{"message":"Привіт! Як ти?","language":"uk","adultConfirmed":true,"crisisRegion":"UA","companion":{"gender":"female"},"history":[]}
```

As with chat, `language` is a hint: the latest utterance can override it, and region is independent.
Gender is `female` (Mira) or `male` (Mark). Optionally send bounded recent user/assistant turns in
`history`; they're not persisted. A verified crisis overrides ordinary age / content handling and never
goes to the model. Only allow the call when the existing adult gate has passed. Use configured private
server URLs; for production browser access use HTTPS and a strong `ACCESS_TOKEN`.
The SDK uses browser Fetch; a native bridge that buffers or replaces Fetch needs its own
stream transport. Never enable buffering at a reverse proxy.

## Response

UTF-8 NDJSON, one JSON object per line. Normal order: `start`, interleaved `sentence` and
`audio`, then `done`. Captions and audio may arrive while the provider is still generating;
pair the two events by their zero-based `seq`. Audio events preserve sequence.
Use `start.resources` (structured labels, numbers and tel links) immediately for crisis UI.

| Type | Payload |
| --- | --- |
| `start` | `version:1`, `language`, `crisis`, optional `resources`, optional `blocked` (`sexual` / `underage`) |
| `sentence` | `seq`, `text` |
| `audio` | `seq` and the [voice payload](./visemes.md), including `engine`, `audio`, `visemes`, `durationMs`, `timing` |
| `done` | `mode` (`live`, `demo`, `local`), `sentences`, optional `fallback` (`latency` or `provider`) |
| `error` | `code` (after headers); disconnects can also truncate a stream |

The SDK uses browser speech synthesis when on-device Ukrainian audio isn't available or Web Audio
playback fails. Ukrainian browser voices depend on the OS; captions work even if no voice is installed.
For binary playback, drive the face with `onViseme(id)`, based on the playback clock, and reset to
`SIL` when stopped. For fallback speech use the existing optional envelope, not fake timestamps.
Use `onSpeaking(bool,seq)` for the display state and `onEvent` for captions, safety resources and
provider errors. Invoke the existing offline companion logic if there is no server configured,
or if a failed stream has emitted no captions; do not automatically repeat a partial response.

## Server and privacy

Run `npm start --prefix server` from the repository root with `server/.env`; start with
`server/.env.example`. `CALL_PROVIDER=demo` is deterministic and keyless; use `ollama`,
`claude`, `gemini` or `openai` to enable the matching adapter.
The existing provider settings are inherited when a call-specific override is not present.
Ollama defaults to a 1,250 ms first-sentence deadline. If no complete valid sentence is ready, the turn switches wholly to the local demo reply (no mixed replies). `CALL_FIRST_SENTENCE_MS=0` disables the deadline for diagnosis; warm the model and prefer an instructed multilingual chat model instead of a coder model.
Cloud provider/TTS applies only when explicitly configured by the operator, and requires a private
access token. Explain that opting into a cloud backend sends current conversation context
(including selected facts) and that cloud TTS receives only text to speak. For a crisis, deterministic
text bypasses the model; its audio uses local Piper or browser fallback, never cloud TTS.

Remembered facts are scoped to a SHA-256 hash of the opt-in random memory key and kept in the existing
SQLite database. The call writes only an explicitly stated name, supported event phrases and one coarse
self-reported mood. It never writes raw transcripts, crisis input, or assistant guesses. Recent moods
influence calls for at most seven days; users can list and delete facts via the existing `/api/memory`
routes using the same key. Recorded events aren't assumed to have happened as planned.
The safety detector is heuristic, not a medical assessment or an emergency service. Never imply that
a contact has been notified. Reference: [Ukraine 112](https://mvs.gov.ua/112/),
[Lifeline Ukraine](https://lifelineukraine.com/get-help), [Poland](https://www.gov.pl/web/kuratorium-oswiaty-w-szczecinie/telefony-pomocowe),
[116 123 Poland](https://116sos.pl/otrzymaj-pomoc/telefon),
[UK 999](https://www.gov.uk/guidance/999-and-112-the-uks-national-emergency-numbers),
[Samaritans](https://www.samaritans.org/how-we-can-help/contact-samaritan/).
