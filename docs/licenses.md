# TalkingHead call: third-party licenses

| Distributed material | Source and license | Changes |
| --- | --- | --- |
| `@met4citizen/talkinghead` 1.8.2 (including its motion library, playback worklet, and dynamic bones) | [TalkingHead](https://github.com/met4citizen/TalkingHead), © Mika Suominen, [MIT](../public/talkinghead/LICENSE-TalkingHead.txt) | Library used as an npm dependency. The app supplies server audio, camera framing, and a Ukrainian text estimator; no Google TTS credentials or endpoints are used. |
| Three.js used by TalkingHead | [Three.js](https://github.com/mrdoob/three.js), [MIT](../public/talkinghead/LICENSE-three.txt) | npm dependency, bundled with the call. |
| `public/avatars/mira.glb` and `public/avatars/marko.glb` | Original Blender cast, CC0 1.0; [source assets and inputs](../assets-src/LICENSES.md#talkinghead-cast-exports). | Project meshes, clothing, textures and Mixamo-compatible rig; no placeholder avatar meshes or textures. |
| Background, startup visual and prior project artwork | [Existing project asset credits](../assets-src/LICENSES.md). | The call continues to use the project's room background. |
| `status/review/talkinghead/` | Deterministic locally captured screenshots of the above models and the project interface. | The license and attribution for the pictured assets are the same as above. |

EdgeSpeaker is a reference only; no EdgeSpeaker, Whisper, WebLLM or HeadTTS client code/assets are bundled here.
