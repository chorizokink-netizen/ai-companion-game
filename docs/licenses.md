# TalkingHead call: third-party licenses

| Distributed material | Source and license | Changes |
| --- | --- | --- |
| `@met4citizen/talkinghead` 1.8.2 (including its motion library, playback worklet, and dynamic bones) | [TalkingHead](https://github.com/met4citizen/TalkingHead), © Mika Suominen, [MIT](../public/talkinghead/LICENSE-TalkingHead.txt) | Library used as an npm dependency. The app supplies server audio, camera framing, and a Ukrainian text estimator; no Google TTS credentials or endpoints are used. |
| Three.js used by TalkingHead | [Three.js](https://github.com/mrdoob/three.js), [MIT](../public/talkinghead/LICENSE-three.txt) | npm dependency, bundled with the call. |
| `public/avatars/mira.glb` and `public/avatars/marko.glb` | Original Blender cast, CC0 1.0; [source assets and inputs](../assets-src/LICENSES.md#talkinghead-cast-exports). | Project meshes, clothing, textures and Mixamo-compatible rig; no placeholder avatar meshes or textures. |
| Background, startup visual and prior project artwork | [Existing project asset credits](../assets-src/LICENSES.md). | The call continues to use the project's room background. |
| `status/review/talkinghead/` | Deterministic locally captured screenshots of the above models and the project interface. | The license and attribution for the pictured assets are the same as above. |

EdgeSpeaker is a reference only; no EdgeSpeaker, Whisper, WebLLM or HeadTTS client code/assets are bundled here.

## Browser voice (bundled)

- [Same-origin voice assets](../public/voice/README.md): the original Ukrainian Piper model and settings at pinned revision `614fc090`, the ONNX Runtime Web 1.22.0 WebAssembly engine, and four generic greeting WAVs generated offline with them. ONNX Runtime's MIT license and third-party notices are distributed alongside the runtime. Lada (0) speaks for Mira and Mykyta (1) speaks for Marko.

## Optional server voice (native runtime installed by the operator)

- Both characters use the same [Piper uk_UA Ukrainian TTS medium model](https://huggingface.co/rhasspy/piper-voices/blob/main/uk/uk_UA/ukrainian_tts/medium/MODEL_CARD). Its [speaker map](https://huggingface.co/rhasspy/piper-voices/blob/main/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx.json#L267) is Lada (female, ID 0, Mira) and Mykyta (male, ID 1, Marko). The [collection metadata](https://huggingface.co/rhasspy/piper-voices/blob/main/README.md) declares MIT; the model card lists the training dataset as CC0, and the [dataset maintainers](https://github.com/egorsmkv/ukrainian-tts-datasets#voices) document both speakers.
- The [OHF Piper runtime](https://github.com/OHF-Voice/piper1-gpl/blob/main/LICENSE.md) is GPL-3.0. The optional [whisper.cpp](https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE) runtime and [OpenAI Whisper](https://github.com/openai/whisper#license) code and published model weights are MIT. This repository does not distribute either native runtime or Whisper model weights.

## Rocketbox cast

`public/avatars/mira-rb.glb` and `public/avatars/marko-rb.glb` derive from the highest-poly facial exports of `Female_Adult_08` and `Male_Adult_02` in [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9), © 2020 Microsoft, [MIT](../public/avatars/licenses/Microsoft-Rocketbox-MIT.txt). The included HeadBox facial shapes are the editions released in those Microsoft FBXs; no separately sourced Unity or Maya files are redistributed. The GLBs were converted with Blender for TalkingHead.

### Rocketbox motion capture

`public/anims/{mira,marko}-rb-mocap-*.glb` are rotation-only Blender retargets from the [Microsoft Rocketbox animation library](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Animations), covered by the same [Microsoft MIT notice](../public/avatars/licenses/Microsoft-Rocketbox-MIT.txt). The pinned FBX sources, time windows, and checksums are recorded in the [motion provenance audit](../status/review/face-life/rocketbox-mocap-source-audit.json).

## Avatar comparison candidates (no imported assets)

- **Avaturn / Goodsize Inc.**: [official terms](https://docs.google.com/document/d/e/2PACX-1vT5_TR6-MNs29LqI-LLKHvIKHVE0iluuapOpHODGRVDaqyfuCsEgaiE3ZIliI1-FN_-9rxJZ3iVo_jJ/pub), sections 4 and 7. Credit Avaturn, link to it, and disclose changes when using an export. Commercial use is subject to notification and the other terms. Permission to use an avatar in an application is not a verified grant to redistribute its raw GLB in this public repository. No Avaturn assets or source photographs are included.
- **Epic MetaHuman**: [official licensing](https://www.metahuman.com/license?lang=en-US) and [Unreal Engine EULA](https://www.unrealengine.com/eula/unreal). The current license permits use with other engines subject to applicable terms. Legacy samples and Fab downloads can have separate terms for standalone redistribution; these are not treated as CC0 or repository-ready. No MetaHuman assets are included.
