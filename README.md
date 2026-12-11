<p align="center"><img src="build/icon.png" width="110" alt="Resona"></p>

<h1 align="center">Resona — AI voice changer</h1>

<p align="center">
  <b>English</b> · <a href="README.ru.md">Русский</a>
</p>

<p align="center">
  <a href="https://github.com/fr0z3en/resona-ai-voicechanger/actions/workflows/ci.yml"><img src="https://github.com/fr0z3en/resona-ai-voicechanger/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078d4" alt="Windows">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6" alt="TypeScript strict">
  <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT">
</p>

<p align="center"><img src="docs/screens/studio.en.png" width="860" alt="Resona converting speech live with a voice library"></p>

Resona converts your voice in real time with [RVC](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI)
voice models, and lets you **add any RVC voice**: a `.pth` file, an exported `.onnx`, a `.zip` from a download page or a
whole folder, with its `.index` and picture picked up automatically. It is written entirely in TypeScript (Electron +
`onnxruntime-node`), needs **no Python, Conda or Docker**, runs on any GPU through DirectML (AMD, NVIDIA, Intel) or on the
CPU, and is installed with a single `Setup.exe`.

> **Status: early alpha, and it works.** Importing voices, converting them live, `.index` retrieval, v1 and v2 voices
> and the Discord set-up are all implemented and were run end to end. What is not covered is listed under
> [Limitations](#limitations); the two that matter most: a GPU is needed for comfortable latency, and the last hop into
> Discord relies on a virtual audio cable you install yourself, which I could not test with a real call.

## What works

| | Feature | State |
|---|---|---|
| ✅ | Real-time RVC conversion: ContentVec → RMVPE → voice synthesizer, all ONNX, all TypeScript | working |
| ✅ | **Voice library:** add `.pth`, `.onnx`, `.zip` or a folder (drag and drop or a button); `.index` and cover picture matched by name; rename, change picture, per-voice pitch and index settings | working |
| ✅ | **`.pth` without Python:** read safely (no code from the file is ever run) and turned into ONNX in about 3 s | working for 40 and 48 kHz |
| ✅ | RVC **v1 and v2** voices at 40 and 48 kHz (a 32 kHz `.onnx` should work too; it has not been run) | working |
| ✅ | **`.index` retrieval** ("timbre match") with RVC's weighting and the consonant protection | working |
| ✅ | Seamless streaming (SOLA), automatic back-off when the device is too slow, silence gate | working |
| ✅ | Compute device picker (any DirectML GPU or the CPU) with a built-in per-device **benchmark** | working |
| ✅ | **Discord, OBS, games:** detects a virtual microphone, one-click output, guide page, and **"hear myself"** in headphones | working (see Limitations) |
| ✅ | Base models downloaded on demand, mirrored, **SHA-256 verified** | working |
| ✅ | Effects, global hotkey, EN/RU interface, one-click installer (`npm run dist`) | working |
| 🚧 | 32 kHz `.pth`, voices trained without pitch, CUDA build | planned |

## Screenshots

<p align="center"><img src="docs/screens/guide.en.png" width="860" alt="The Connect page: checklist and steps for Discord, OBS and games"></p>
<p align="center"><img src="docs/screens/firstrun.en.png" width="860" alt="First run: base models are offered for download"></p>
<p align="center"><img src="docs/screens/engine.en.png" width="860" alt="Engine page with GPU and CPU benchmark"></p>

## Install

Windows 10 / 11 (x64).

1. Download `Resona-Setup-<version>.exe` from [Releases](https://github.com/fr0z3en/resona-ai-voicechanger/releases)
   *(tagged builds are published as pre-releases while the project is in alpha)*.
2. Check it against `SHA256.txt` from the same page: `Get-FileHash .\Resona-Setup-<version>.exe`.
3. Run it. No administrator rights are needed.

The installer is **not code-signed yet**, so Windows SmartScreen will warn you. Choose *More info → Run anyway*.

### First run

1. **Download the base models** (≈ 739 MB, once) with the button in the *Voices* panel. They come from public
   Hugging Face mirrors, are checked against a pinned SHA-256 and only then installed. This is the only time Resona
   touches the network, and only when you press the button. (RVC v1 voices need one more feature network, ≈ 293 MB; the
   download button appears when you first use such a voice.)
2. **Add voices** (see below).
3. Pick the **microphone**, press the big button, speak. To use it in Discord, follow the [next section](#use-it-in-discord-games-and-other-apps).

## Adding voices

Drop files on the window or press **＋**. Resona accepts:

| You have | What happens |
|---|---|
| `voice.pth` | read and converted to ONNX on the spot (40 or 48 kHz, v1 or v2, with pitch) |
| `voice.onnx` | checked (RVC inputs, v1 or v2) and added |
| `voices.zip` | unpacked safely; every voice inside is added, each with the `.index` and picture that belong to it |
| a folder | scanned the same way |
| several files at once | all handled together; a `.index` is paired with the model whose name it contains (or the only model beside it) |

Everything is **copied into Resona's own folder**, so you can move or delete the originals. Adding the same file twice does
not create a second copy. Each voice remembers its own **pitch** and **index rate**. If a voice came without an index you
can attach one later (*.index file*), and you can rename it or give it a picture.

Voices are not bundled and Resona does not tell you where to find them: use models you made, or that their authors
published for this use (see [Responsible use](#responsible-use)).

## Use it in Discord, games and other apps

Discord, games and meeting apps only listen to **microphones**. Resona plays the converted voice to an *output*, so you
route that output into a **virtual microphone** (a "virtual audio cable"). This is the standard Windows way and is
what every voice changer does; the Connect page in the app walks through it and checks each step live.

**Once:**

1. Install a virtual audio cable, for example the free [VB-CABLE](https://vb-audio.com/Cable/) (the app's *Get VB-CABLE*
   button opens the page). Run its installer as administrator and **restart** Windows. Virtual cable drivers are third-party
   software and are not bundled with Resona.
2. In Resona, *Studio → Output* → **CABLE Input** (or press *Use as output* when the app has found it).

**Every time:** pick a voice, press the big button.

**In the other app, choose the microphone `CABLE Output (VB-Audio Virtual Cable)`:**

| App | Where |
|---|---|
| Discord | User Settings → Voice & Video → Input Device. Under Advanced, turn off Discord's own noise suppression and echo cancellation: they distort a converted voice. |
| OBS Studio | Sources → ＋ → Audio Input Capture → `CABLE Output` |
| Telegram, Zoom, Teams, Skype | Settings → Audio → Microphone |
| Games, browsers | the game's voice-chat microphone setting; in a browser, the microphone icon by the address bar. If a game offers no choice, make `CABLE Output` the Windows default recording device. |

Turn on **Hear myself in headphones** to listen to the result while you talk (it goes to a second device, so it does not
disturb what the others hear). Use headphones, or you will get an echo.

## Performance

Measured on an AMD Radeon RX 7600 (DirectML) and an Intel Core i5-12400F, with a 40 kHz voice. A *step* converts one
block; it must be shorter than the block or the device cannot keep up (load > 100 %).

| Block | GPU step | GPU load | CPU step | CPU load |
|---|---|---|---|---|
| 100 ms | 125 ms | 125 % ✗ | 388 ms | 388 % ✗ |
| 200 ms | 127 ms | **63 %** ✓ | 437 ms | 218 % ✗ |
| 300 ms | 133 ms | 44 % ✓ | 410 ms | 137 % ✗ |
| 600 ms | — | — | 481–555 ms | 80–92 % (marginal) ✓ |

- **GPU, 200 ms block:** the UI shows ≈ **450–470 ms** end to end (block + look-ahead + step + playback safety margin).
- Looking features up in an `.index` is cheap: 30 queries against a real 117,000-vector index took about 8 ms.
- **CPU:** works only from about 600 ms blocks, i.e. **≈ 1.2 s of delay**: fine for testing and recording, not for
  conversation. A GPU is strongly recommended.
- On DirectML the voice synthesizer has a fixed cost of ≈ 85 ms per call regardless of length, so very small blocks
  are not worthwhile on this GPU. Resona backs off automatically and tells you.

## How it works

```mermaid
flowchart LR
  Files(["Drop .pth / .onnx / .zip"]) --> Lib["Voice library<br/>pth → ONNX via template,<br/>index + picture pairing"]
  Mic([Microphone]) --> Cap["AudioWorklet capture<br/>20 ms blocks"]
  Cap -- "IPC (fire and forget)" --> Win["Window builder<br/>48 → 16 kHz, context + block + look-ahead"]
  Win --> Emb["ContentVec<br/>features (256 or 768)"]
  Win --> Pit["RMVPE<br/>pitch (mel in TypeScript)"]
  Emb --> Idx["faiss .index<br/>retrieval blend"]
  Idx --> Syn["RVC voice<br/>synthesizer"]
  Lib --> Syn
  Pit --> Syn
  Syn --> Sola["Resample to 48 kHz<br/>+ SOLA join"]
  Sola -- "IPC" --> Play["AudioWorklet playback<br/>jitter margin"] --> Fx["Effects"] --> Out([Output = virtual mic])
  Fx --> Mon([Monitor: headphones])
```

Short version, details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):

- **Renderer** owns the audio graph and the UI (vanilla TypeScript, no framework).
- **Main process** owns the inference engine, the voice library, model downloads and OS integration.
- They talk over a small, typed IPC surface defined once in `src/shared/ipc.ts`.

### What had to be written from scratch

The DSP around the neural networks lives in this repo: an FFT, the mel filterbank RMVPE expects, a Kaiser-windowed
polyphase resampler, salience-to-Hz decoding, RVC's coarse pitch quantisation and SOLA. On top of that, everything that
makes "add any voice" possible without Python:

- **A PyTorch checkpoint reader.** A `.pth` is a zip with a pickle, and Python pickles can run code, so Resona uses a small
  interpreter that understands only the handful of constructs a model needs and **refuses every other call**
  (tested with a pickle that tries to start a program). It reads float32, float16 and non-contiguous tensors.
- **`.pth` → ONNX by template.** Every RVC voice of one sample rate has the same graph, and every weight keeps its PyTorch
  name. Resona ships the graphs without weights (`assets/templates`, 70 KB each) and fills them with the checkpoint's
  tensors by name and shape. Rebuilding three real exported voices this way is **byte-for-byte identical** to the
  original files, including a v1 voice on the 40 kHz template.
- **A faiss `IVF,Flat` reader** for `.index` files, with the distance to the cluster centres computed on ONNX Runtime.
- **A voice library** with safe zip extraction (no paths that escape the folder), name-based pairing and de-duplication.

### Engineering decisions worth knowing

- **Verified objectively, not by ear alone.** `tools/compare.ts` runs the *output* back through the pitch network and
  compares its contour with the input. For each kind of voice I tried (v1 and v2, 40 and 48 kHz, from `.onnx`, `.pth`, folder and zip), on a 10 s
  speech sample, the pitch-contour correlation is 0.96–0.99 with a median error under 0.08 semitone. This shows the pipeline is wired and aligned
  correctly; it is not a listening test of naturalness.
- **Never let latency grow.** The converter skips ahead if it falls behind, and after four slow steps raises the
  block size on its own and tells the UI.
- **Pay only for what matters.** The cheap networks see 500 ms of left context, the expensive synthesizer only 200 ms.
  Silent chunks never reach the network.
- **Hardened Electron.** `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP, **no local HTTP server**. The
  renderer cannot open arbitrary URLs: it can only ask for four named links. The only network use is the model download
  in the main process.
- **Sessions are created one at a time.** Creating several on the same DirectML device in parallel deadlocked now and then.

## Limitations

Stated plainly, so nobody finds them by surprise:

- **`.pth` import covers 40 and 48 kHz.** 32 kHz `.pth` files are refused with a clear message (a 32 kHz `.onnx` is not blocked, but I have not run one).
  Voices trained **without pitch** ("no-f0") and raw training checkpoints (`G_*.pth`) are refused too.
- **How far it was tested.** Voices used: three exported ONNX voices (v2 at 40 and 48 kHz, v1 at 40 kHz); real PyTorch
  checkpoints (RVC's own pretrained generators, v1/v2, 40/48 kHz) converted and run; and voice packages in RVC's format
  (half-precision, with config) built from those and imported through the app. **Not tested: voices trained by the
  community and downloaded from the wild.** If one fails, the error message says why; please report it.
- **The index** was verified for format and speed with a real 117,000-vector faiss file and for the blending maths with
  unit tests. Its audible effect on a matching voice has not been judged.
- **Discord and other apps could not be tested with a real call.** The audio is verified up to Resona's output device and
  the guide follows the standard virtual-cable set-up, but I could not install a cable driver in my test environment,
  so the final hop is by the book, not by trial.
- **"Hear myself" and the effects were not checked by ear.**
- **Windows only**, and a GPU is needed for low delay (see [Performance](#performance)). Latency is ≈ 0.45 s at best: RVC
  needs context around every block.
- Not covered by automated tests: the AudioWorklet playback margin and the UI (both checked by running the real app with
  a fake microphone and screenshots). The release workflow has not been run, and `Setup.exe` itself has not been
  through a clean-machine install test (the unpacked build was, including importing a `.pth` and a zip).

## Build from source

Requires Node.js 24 (what development and CI use) and Windows, for the DirectML build of `onnxruntime-node`.

```bash
npm ci
npm run check      # typecheck (src, tests, tools) + build + tests
npm start          # build and launch the app
npm run dist       # build the installer into release/
```

Install scripts the toolchain needs (`esbuild`, `onnxruntime-node`, `electron`, `electron-winstaller`) are approved in
`package.json` → `allowScripts`, so a fresh `npm ci` works with npm's script-approval feature enabled.

### Command-line tools

`npm run tools` builds `tools/*.ts` into `dist-tools/`:

```bash
node dist-tools/pth2onnx.js --in voice.pth --out voice.onnx                  # .pth -> ONNX, no PyTorch
node dist-tools/convert.js  --in speech.wav --voice voice.onnx --out out.wav --device dml:0 --pitch 0
node dist-tools/stream.js   --in speech.wav --voice voice.onnx --out out.wav --device dml:0 --chunk 200 --realtime
node dist-tools/compare.js  --a speech.wav --b out.wav        # pitch / envelope / chunk-join check
node dist-tools/profile.js  --voice voice.onnx --device dml:0 # per-stage timing
node dist-tools/make-template.js --in voice.onnx --out assets/templates/rvc-40k.bin.gz
```

## Testing

```bash
npm test
```

Tests (`node:test`, bundled with esbuild, run one file at a time because several hold gigabytes of model sessions): FFT,
mel, resampler, WAV, pitch decoding and quantisation, SOLA, the real-time converter (fidelity, one chunk per step,
silence gate, back-off, statistics), the retrieval blend and protect logic, the faiss reader (written-and-read plus a real
file), the PyTorch reader (float16, transposed tensors, a **malicious pickle is refused**), template filling (byte-exact
rebuilds), the voice library (pairing, zip including one made by Windows itself, path escape, duplicates, persistence), the
model downloader against a local server, device handling and the benchmark model. Several tests use real models and
files when they are in `.models/`; they are **skipped, not failed, in CI**, where those files are absent.
CI runs typecheck, build and the tests on every push on `windows-latest`.

## Roadmap

- [x] Hardened Electron shell, typed IPC, effects, hotkey, EN/RU UI, CI
- [x] RVC pipeline with SOLA streaming, automatic back-off, silence gate
- [x] Voice library, `.pth` import, v1/v2, `.index` retrieval, Discord guide and monitor
- [ ] 32 kHz `.pth` and no-pitch voices; a template per remaining configuration
- [ ] Move inference into a worker to take DSP off the main process
- [ ] Loopback latency measurement tool, FP16 models, optional CUDA build
- [ ] Code signing and auto-update
- [ ] macOS / Linux

## Responsible use

Voice conversion can be used to impersonate people. Only use voice models of people who agreed to it, and do not use
Resona to deceive or harass anyone.

## Credits and licenses

Resona is [MIT](LICENSE) and written from scratch; it is inspired by projects such as
[w-okada/voice-changer](https://github.com/w-okada/voice-changer) but contains none of their code. It relies on the
published work of [RVC](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI) (MIT), RMVPE, ContentVec
and faiss' file format. The two base models are third-party ONNX exports hosted on Hugging Face, pinned by SHA-256 in
`src/main/rvc/modelstore.ts`; check the upstream licenses before redistributing them. `assets/templates` contain only the
graph structure of RVC's exported synthesizer, with no weights.
