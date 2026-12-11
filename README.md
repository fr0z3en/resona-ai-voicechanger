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

<p align="center"><img src="docs/screens/studio.en.png" width="860" alt="Resona converting speech live"></p>

Resona converts your voice in real time with [RVC](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI)
voice models. It is written entirely in TypeScript (Electron + `onnxruntime-node`), needs **no Python, Conda or
Docker**, runs on any GPU through DirectML (AMD, NVIDIA, Intel) or on the CPU, and is installed with a single
`Setup.exe`.

> **Status: early alpha, and the voice conversion works.** The whole pipeline (features → pitch → synthesis →
> seamless stitching) is implemented from scratch and verified end to end, including inside the running app. What it
> does **not** do yet is listed under [Limitations](#limitations): in short, voices must be RVC **v2 `.onnx`** exports
> (no `.pth`, no `.index` yet), and a GPU is needed for comfortable latency.

## What works

| | Feature | State |
|---|---|---|
| ✅ | Real-time RVC conversion: ContentVec → RMVPE → voice synthesizer, all ONNX, all TypeScript | working |
| ✅ | Seamless streaming: overlapping windows joined with waveform-similarity overlap-add (SOLA) | working |
| ✅ | Compute device picker (any DirectML GPU or the CPU) with a built-in per-device **benchmark** | working |
| ✅ | Automatic back-off: if the device cannot keep up, the block size grows instead of stuttering | working |
| ✅ | Pitch shift in semitones, silence gate (no GPU time spent on pauses) | working |
| ✅ | Base models downloaded on demand, mirrored, **SHA-256 verified**, installed atomically | working |
| ✅ | Output to any device, so it can feed a virtual microphone for Discord, games, OBS | working |
| ✅ | Effects (reverb, echo, robot, radio, bass, brightness), global hotkey, EN/RU interface | working |
| ✅ | One-click NSIS installer (`npm run dist`), per-user, no admin rights | builds and launches |
| 🚧 | `.pth` voices, RVC v1 voices, `.index` retrieval, CUDA build | planned |

## Screenshots

<p align="center"><img src="docs/screens/firstrun.en.png" width="860" alt="First run: base models are offered for download"></p>
<p align="center"><img src="docs/screens/engine.en.png" width="860" alt="Engine page with GPU and CPU benchmark"></p>
<p align="center"><img src="docs/screens/fx.en.png" width="860" alt="Effects page"></p>

## Install

Windows 10 / 11 (x64).

1. Download `Resona-Setup-<version>.exe` from [Releases](https://github.com/fr0z3en/resona-ai-voicechanger/releases)
   *(tagged builds are published as pre-releases while the project is in alpha)*.
2. Check it against `SHA256.txt` from the same page: `Get-FileHash .\Resona-Setup-<version>.exe`.
3. Run it. No administrator rights are needed.

The installer is **not code-signed yet**, so Windows SmartScreen will warn you. Choose *More info → Run anyway*.

### First run

1. **Download the base models** (≈ 739 MB, once) with the button in the *Voices* panel. They are fetched from public
   Hugging Face mirrors, verified against a pinned SHA-256 and only then installed. This is the only time Resona
   touches the network, and only when you press the button.
2. **Add a voice**: drop an RVC `.onnx` voice onto the window or press **＋**.
3. Pick the **microphone** and an **output**, press the big button, speak.

Voices are not bundled. Use models you have the right to use (see [Responsible use](#responsible-use)). To get an
`.onnx` from an RVC `.pth`, use the *Export ONNX* tab of the RVC WebUI.

### Using it as a microphone in other apps

Resona plays the converted voice to the output device you pick. To use it as a microphone in Discord, a game or OBS,
install a virtual audio cable (for example [VB-CABLE](https://vb-audio.com/Cable/)), choose **CABLE Input** as
Resona's *Output*, and **CABLE Output** as the microphone in the other app. Virtual cable drivers are third-party
software and are not bundled.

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
- **CPU:** works, but only from about 600 ms blocks, i.e. **≈ 1.2 s of delay** (the automatic back-off moves up to
  800 ms and beyond if even that is too much). Fine for testing and recording, not for conversation. A GPU is
  strongly recommended.
- On DirectML the voice synthesizer has a fixed cost of ≈ 85 ms per call regardless of length, so very small blocks
  are not worthwhile on this GPU. Resona backs off automatically and tells you.

## How it works

```mermaid
flowchart LR
  Mic([Microphone]) --> Cap["AudioWorklet capture<br/>20 ms blocks"]
  Cap -- "IPC (fire and forget)" --> Win["Window builder<br/>48 → 16 kHz, context + block + look-ahead"]
  Win --> Emb["ContentVec<br/>phonetic features"]
  Win --> Pit["RMVPE<br/>pitch (mel in TypeScript)"]
  Emb --> Syn["RVC voice<br/>synthesizer"]
  Pit --> Syn
  Syn --> Sola["Resample to 48 kHz<br/>+ SOLA join"]
  Sola -- "IPC" --> Play["AudioWorklet playback<br/>jitter margin"] --> Fx["Effects"] --> Out([Output / virtual mic])
```

Short version, details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):

- **Renderer** owns the audio graph and the UI (vanilla TypeScript, no framework).
- **Main process** owns the inference engine, model downloads and OS integration.
- They talk over a small, typed IPC surface defined once in `src/shared/ipc.ts`.

### What had to be written from scratch

The RMVPE network takes a **log-mel spectrogram** and returns a salience map, so the DSP around the neural networks
lives in this repo: an FFT, the HTK/Slaney mel filterbank, a Kaiser-windowed polyphase resampler, salience-to-Hz
decoding, RVC's coarse pitch quantisation, and SOLA. Each piece has unit tests against a reference.

### Engineering decisions worth knowing

- **Verified objectively, not by ear alone.** `tools/compare.ts` runs the *output* back through the pitch network and
  compares its contour with the input. On a 10 s speech sample the pitch-contour correlation is 0.96–0.98 with a
  median error of ≈ 0.01–0.08 semitone, and a requested +5 semitone shift lands at +5.000. Chunk joins are smoother
  than the rest of the signal (roughness ratio 0.73). This shows the pipeline is wired and aligned correctly; it is
  not a listening test of naturalness.
- **Never let latency grow.** The converter skips ahead if it falls behind, and after four slow steps raises the
  block size on its own and tells the UI.
- **Pay only for what matters.** The cheap networks see 500 ms of left context, the expensive synthesizer only 200 ms
  (its receptive field is short). Silent chunks never reach the network.
- **Hardened Electron.** `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP, **no local HTTP server**.
  The only network use is the model download in the main process.
- **Downloads you can trust.** Exact size and SHA-256 pinned per file, several byte-identical mirrors, written to
  `.part` and renamed only after the hash matches.
- **DirectML specifics handled.** Sequential execution, memory-pattern optimisation off, CPU fallback only for real
  models, never for the benchmark.
- **Clean shutdown, background-safe.** Sessions are released and the app exits explicitly; background throttling is
  disabled so a game window in front cannot starve the audio.

## Limitations

Stated plainly, so nobody finds them by surprise:

- **Voices must be RVC v2 `.onnx` exports with pitch.** `.pth` files and RVC v1 voices (256-dimensional features)
  are rejected with a clear message. Retrieval (`.index`) is not implemented, so there is no "index rate".
- **Tested with one v2 voice at 40 kHz.** 32 kHz and 48 kHz are handled by detecting the rate at load time but have
  not been run.
- **Windows only**, and a GPU is needed for low delay (see [Performance](#performance)).
- **Latency is ≈ 0.45 s at best** on the tested GPU. It is not "instant": RVC needs context around every block.
- **Effects were not checked by ear.** The Web Audio chain is standard and the app runs with it, but the sound of each
  effect and its default intensities have not been reviewed.
- Not yet covered by automated tests: the AudioWorklet playback margin and the UI. They were checked by running the
  real app with a fake microphone and screenshots. The release workflow has not been run, and `Setup.exe` itself has
  not been through a clean-machine install test (the unpacked build was).

## Build from source

Requires Node.js 24 (what development and CI use) and Windows, for the DirectML build of `onnxruntime-node`.

```bash
npm ci
npm run check      # typecheck + build + tests
npm start          # build and launch the app
npm run dist       # build the installer into release/
```

Install scripts the toolchain needs (`esbuild`, `onnxruntime-node`, `electron`, `electron-winstaller`) are approved in
`package.json` → `allowScripts`, so a fresh `npm ci` works with npm's script-approval feature enabled.

### Command-line tools

`npm run tools` builds `tools/*.ts` into `dist-tools/`:

```bash
node dist-tools/convert.js --in speech.wav --voice voice.onnx --out out.wav --device dml:0 --pitch 0
node dist-tools/stream.js  --in speech.wav --voice voice.onnx --out out.wav --device dml:0 --chunk 200 --realtime
node dist-tools/compare.js --a speech.wav --b out.wav          # pitch / envelope / chunk-join check
node dist-tools/profile.js --voice voice.onnx --device dml:0   # per-stage timing
```

## Testing

```bash
npm test
```

34 tests (`node:test`, bundled with esbuild): FFT, mel, resampler, WAV I/O, pitch decoding and quantisation, SOLA,
the real-time converter (pass-through fidelity, one chunk per step, silence gate, back-off, statistics), the model
downloader against a local HTTP server (success, corrupted file, mirror fallback, truncated file), device handling,
and the hand-built ONNX benchmark model. One more test runs the **real networks** on speech and checks the pitch
contour; it is skipped when the models are not on disk, as in CI (place them in `.models/` to run it).
CI runs typecheck, build and tests on every push on `windows-latest`.

## Roadmap

- [x] Hardened Electron shell, typed IPC, effects, hotkey, EN/RU UI, CI
- [x] RVC v2 pipeline in TypeScript with SOLA streaming, automatic back-off, silence gate
- [x] On-demand verified model download, device benchmark
- [ ] `.pth` import (conversion), RVC v1 voices (ContentVec-256), `.index` retrieval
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
published work of [RVC](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI) (MIT), RMVPE and
ContentVec. The ONNX exports of the two base models are third-party uploads on Hugging Face; the files are pinned by
SHA-256 in `src/main/rvc/modelstore.ts`. Check the upstream licenses before redistributing them.
