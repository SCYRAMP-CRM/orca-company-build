# My voice filter for live chat

This experimental English listening option is off by default. It checks speech against one enrolled voice on this device. It can reject the owner or accept someone else, including a quiet second voice. **A recording can pass. Never use this as proof of identity.**

## Set up and use

1. In a structured chat, end any active voice session and finish dictation. Open **Voice mode settings** with the arrow next to the waveform. On first use, the waveform itself opens settings.
2. Under **Listening and speaking**, choose **My voice filter (English)** for **Listening**. Use an English language or an English browser default. Set up the voice layer as usual.
3. In a quiet room, choose **Load models and record my voice**. Allow microphone access and wait for the recording countdown. Read the prompt alone in your normal voice for eight seconds. Cancel or close settings to abandon enrollment. If the check fails, retry in a quieter place with the same microphone you plan to use.
4. Once the profile is saved, start voice mode. Check for **My voice filter** in the live indicator. Speak in complete phrases of about 2–8 seconds, pause, and wait for the check and reply before continuing. The filter skips short, long, unclear or unmatched speech. It drops new input while processing a clip. Use the interrupt button during playback. Approve requests on screen.
5. To reset, choose **Delete voice profile** in the same section. This stops a session using that profile. The selected engine stays blocked until you enroll again. To turn filtering off, end the session and explicitly choose another listening engine. Changing engines leaves your saved profile available until you delete it.

Use a secure desktop browser context (HTTPS or localhost) with microphone access, noise suppression, AudioWorklet, Web Locks, WebAssembly SIMD, module workers, Web Crypto and local storage. Current desktop Chromium is the tested target. Android and iOS are excluded. If verification cannot run, check browser support, microphone permissions, storage and network access to the model hosts. Missing profiles, blocked downloads, failed integrity checks or worker failures cannot switch the session to browser recognition.

## What runs locally

- The first setup downloads about 156 MB from Hugging Face and jsDelivr. Downloads use omitted credentials and pinned SHA-256 digests. Browser Cache Storage can reuse the public files. Deleting the profile leaves these public assets cached. Hosts see ordinary download requests, including the network address.
- The device processes microphone audio locally, even when the chat uses a remote host. Enrollment never transcribes, uploads or writes raw audio to storage. It compares two halves of one recording, then stores a normalized 192-number voice embedding, profile version and model identifier in `localStorage` under `orca.voiceMode.ownerProfile.v1`. Treat it as sensitive biometric data. It is accessible to the browser profile and same-origin code, without separate encryption. Anyone with that access could replace it. Enroll separately on each browser origin or profile.
- The engine requires browser microphone noise suppression and captures mono 16 kHz PCM. A level threshold and 650 ms pause delimit a bounded clip. A local segmentation model checks for speech, uncertain speaker assignments, speaker changes and overlap on the original clip and with padding to ten seconds. The engine discards suspect clips instead of attempting speaker separation. It compares the speaker embedding for the entire clip and overlapping shorter windows against the profile before running local English recognition.
- No browser speech recognizer, cloud transcription or parallel microphone monitor runs for this engine. Only accepted final text enters the existing voice session. The configured voice layer can receive that text and chat context, and the usual consent requirements apply to cloud reply voices. Existing request and approval checks still apply. Spoken permission grants are disabled. Other input features, including ordinary dictation, have their own settings and do not use this filter.
- Mute, playback gating, dictation holds, profile changes and end-of-session cancel capture and invalidate pending results. Stop and mute terminate the model worker. A browser may finish a pending permission prompt later, in which case the returned stream is closed.

## Models and runtime

Exact revisions, byte lengths and digests are in [owner-models.ts](../../src/renderer/src/components/voice-mode/speech/owner/owner-models.ts). No model weights or enrollment data are included with this feature.

| Purpose                      | Source and license                                                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Speaker verification         | [SpeechBrain ECAPA-TDNN VoxCeleb](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb), [Equivl ONNX export](https://huggingface.co/Pawls2theWall/equivl-ecapa-voxceleb-onnx), Apache-2.0 |
| Speech and overlap detection | [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0), [ONNX Community export](https://huggingface.co/onnx-community/pyannote-segmentation-3.0), MIT                   |
| Local English transcription  | [Meta Wav2Vec2 base 960h](https://huggingface.co/facebook/wav2vec2-base-960h), [Xenova quantized ONNX export](https://huggingface.co/Xenova/wav2vec2-base-960h), Apache-2.0 upstream           |
| Inference                    | [Microsoft ONNX Runtime Web 1.23.2](https://github.com/microsoft/onnxruntime/tree/v1.23.2), MIT, single-threaded WASM in a dedicated worker                                                    |

For background see [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) and [VoiceFilter-Lite research](https://research.google/pubs/closing-the-gap-between-single-user-and-multi-user-voicefilter-lite/). This implementation uses ONNX Runtime Web directly and has no target-speaker separation or liveness model.

## Latency and limits

On the Windows development host, a fresh browser loaded the models in roughly 8–30 seconds including downloads. With assets cached, one startup took about 0.6 seconds. In a file-backed Chromium microphone run, one five-second phrase took another 2.4 seconds to check and transcribe after endpoint detection. Hardware, browser policies, network speed and speech length affect these times.

In a small development check with [LibriSpeech test-clean](https://www.openslr.org/12/) (Vassil Panayotov, 2014, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), one reference reader yielded transcripts for 5 of 10 other clips. None of 39 other readers' clips produced text. Of 40 digitally mixed clips with a second reader at 100%, 25%, 10% or 5% relative RMS, 38 were rejected. Two at 5% passed. A replay of the reference passed. These development observations on read English do not establish calibrated error rates. A rejected clip can also reflect missing recognition output.

In a second check, 36 of the other 39 readers successfully enrolled using the first eight seconds of their first recording at least nine seconds long. For each enrolled reader, the worker processed two different recordings from that reader. It produced text for 60 of 72 clips. These trials used decoded audio in the browser worker. Only the single integrated session used Chromium's file-backed microphone.

The filter can miss faint or brief overlap, similar voices, replays and synthesized speech. Microphone changes, noise, accents, illness and clipping can increase rejections. No owner's physical microphone, mobile device, headphone leakage, speakerphone setup or live approval was validated in these checks. Verify in your own environment before relying on it for convenience and review consequential actions in the chat.
