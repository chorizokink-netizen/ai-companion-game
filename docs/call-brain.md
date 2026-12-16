# Video call brain (protocol v1)

The screen owner connects final speech recognition (or submitted text) to `POST /api/call/turn`.
This PR does not change the call screen, microphone permissions, 3D assets, materials or frame budgets.
Web client: import `unlockCallVoice` and `runCallTurn` from `src/ai/call-brain.js`.
Call `unlockCallVoice()` synchronously on the actual Start Call / unmute gesture for Safari.
Create an `AbortController` per turn; abort on hang-up, mute or interruption before submitting another.
Create `newCallId()` once per call, include it as `callId` on every turn, and call
`finishCall(config, callId)` once on hang-up after aborting audio. It uses its own timeout,
can safely be retried, and sends nothing if `config.remember !== true`.
Keep the same opted-in config and key for the call; true must come from an explicit Settings choice.
If the person turns memory off, do not finalize that session; give them the existing delete action.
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
| `sentence` | sequence, text, mood (neutral / happy / sad / surprised / thinking), and optional first-sentence gesture (nod / wave / shrug) |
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

Run `npm start --prefix server` from the repository root with `server/.env`; see [keys and models](./keys.md).
The cloud priority chain only uses listed providers with configured keys and shares a 1.2 s first-sentence
budget; local Ollama gets its own 4.5 s default. Only fall through before the first emitted sentence.
The cloud budget is not a network or end-to-end voice latency guarantee. For crises, deterministic text
bypasses the model and uses local Piper or browser fallback, never cloud TTS.

Remembered facts are scoped to a SHA-256 hash of the opt-in random memory key.
With a `callId` the server stages up to 12 explicit facts (one current name, one coarse mood,
plans and events) in RAM, not the transcript. `POST /api/call/end` with `{ "callId": "..." }`,
the same credentials and memory key commits this short summary to SQLite; duplicate requests
do not re-add it. Unfinished sessions expire after 30 minutes idle and do not persist.
An opening turn (opening: true) can recall at most one recent detail without assuming whether a plan happened. Browser demo mode keeps at most one short, explicit detail on this device and does not upload it. Call settings (after hanging up) let the player disable or clear browser memory and explicitly enable or clear server memory.
The existing `/api/memory` listing and deletion include these facts; deletion invalidates pending writes.
Clients that omit `callId` retain the v1 opt-in turn-at-a-time behavior during migration.
The safety detector is heuristic, not a medical assessment or an emergency service. Never imply that
a contact has been notified. Reference: [Ukraine 112](https://mvs.gov.ua/112/),
[Lifeline Ukraine](https://lifelineukraine.com/get-help), [Poland](https://www.gov.pl/web/kuratorium-oswiaty-w-szczecinie/telefony-pomocowe),
[116 123 Poland](https://116sos.pl/otrzymaj-pomoc/telefon),
[UK 999](https://www.gov.uk/guidance/999-and-112-the-uks-national-emergency-numbers),
[Samaritans](https://www.samaritans.org/how-we-can-help/contact-samaritan/).
