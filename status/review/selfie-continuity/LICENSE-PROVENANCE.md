# Selfie continuity artwork and scoring provenance

The game uses six established fictional adult character references, the exact released WebP hashes pinned before #114. No user photographs, identifiable third-party source photographs, face swapping, external asset images, or runtime image generation are involved.

The images were generated with the hosted OpenAI ImageGen tool under the same business output terms as [the previous release](../selfies-scenes/LICENSE-PROVENANCE.md). The [OpenAI Services Agreement (2.2, 4.1)](https://openai.com/policies/services-agreement/) permits customer use of the hosted service and assigns OpenAI's rights in output to the customer subject to its conditions. The tool does not report a specific model checkpoint or expose weights; only the resulting original game images ship. The few recovered original final JPEGs carry the same prior ImageGen provenance; their bytes and recertified identity scores are listed in the same manifest as the new renders.

The raw plates are fixed 4×2 crops, then Lanczos resized to 480×640 and JPEG-compressed without EXIF. No learned upscaling was used. The runtime sees only compressed files from two immutable albums per portrait; it does not run biometric software.

The offline asset-only check uses the exact same OpenCV Zoo weights as the earlier release:
- [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet), [MIT](https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE), `face_detection_yunet_2023mar.onnx`, `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`.
- [SFace](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface), [Apache-2.0](https://github.com/opencv/opencv_zoo/blob/main/models/face_recognition_sface/LICENSE), `face_recognition_sface_2021dec.onnx`, `0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79`. Upstream does not give definitive training dataset lineage for this exact checkpoint, see [OpenCV Zoo #313](https://github.com/opencv/opencv_zoo/issues/313).

No weight file is redistributed or exposed to the game. Measurements compare one detected face on each exact released JPEG with the six fixed game references after five-point alignment; cosines are similarity scores, not percentages of identity confidence.
