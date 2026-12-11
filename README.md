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

<p align="center"><img src="docs/screens/studio.en.png" width="860" alt="Resona studio page"></p>

Resona is a desktop app for real-time voice conversion with RVC models in ONNX format. It is written entirely in
TypeScript (Electron + `onnxruntime-node`), needs **no Python, Conda or Docker**, and is meant to be installed with a
single `Setup.exe`.

> **Status: early alpha.** The app shell, the real-time audio path, compute-device selection with a built-in benchmark,
> voice effects, EN/RU interface and the installer all work. The **RVC conversion itself is not implemented yet**: with
> a voice selected, audio currently passes through unchanged (plus the effects you enable). The roadmap below shows what
> is next. I would rather say this up front than ship a screenshot that implies more than the code does.

## Features

| | Feature | State |
|---|---|---|
| ✅ | Low-latency capture → process → playback loop (20 ms blocks, AudioWorklet) | working |
| ✅ | Choose the compute device: any DirectML GPU (AMD, NVIDIA, Intel) or the CPU, with per-device **benchmark** | working |
| ✅ | Output to any audio device, so it can feed a virtual microphone for Discord, games, OBS | working |
| ✅ | Effects: reverb, echo, robot, radio, bass, brightness, plus presets (Web Audio) | working |
| ✅ | Global hotkey <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>V</kbd>, drag-and-drop model import, settings persisted | working |
| ✅ | English and Russian interface, switchable at runtime | working |
| ✅ | One-click NSIS installer (`npm run dist`), per-user, no admin rights | working |
| 🚧 | RVC pipeline: ContentVec → RMVPE → synthesizer | in progress |
| 🚧 | `.pth` → `.onnx` conversion, model manager with checksums | planned |

## Screenshots

<p align="center"><img src="docs/screens/engine.en.png" width="860" alt="Engine page with GPU and CPU benchmark"></p>
<p align="center"><img src="docs/screens/fx.en.png" width="860" alt="Effects page"></p>

The *Engine* page lists every detected device. **Test** runs a 1024×1024 matrix multiplication on that exact device
and reports the time, so you can pick the fastest one for your machine instead of guessing. If a GPU cannot run the
test it reports the error rather than silently falling back to the CPU.

## Install

Windows 10 / 11 (x64).

1. Download `Resona-Setup-<version>.exe` from [Releases](https://github.com/fr0z3en/resona-ai-voicechanger/releases)
   *(no public release yet: until the RVC pipeline lands, tagged builds are published as pre-releases)*.
2. Check it against `SHA256.txt` from the same page: `Get-FileHash .\Resona-Setup-<version>.exe`.
3. Run it. No administrator rights are needed.

The installer is **not code-signed yet**, so Windows SmartScreen will warn you. Choose *More info → Run anyway*.

### Using it as a microphone in other apps

Resona plays the converted voice to the output device you pick. To use it as a microphone in Discord, a game or OBS,
install a virtual audio cable (for example [VB-CABLE](https://vb-audio.com/Cable/)), choose **CABLE Input** as
Resona's *Output*, and **CABLE Output** as the microphone in the other app. Virtual cable drivers are third-party
software and are not bundled.

## Build from source

Requires Node.js 24 (what development and CI use) and Windows, for the DirectML build of `onnxruntime-node`.

```bash
npm ci
npm run check      # typecheck + build + tests
npm start          # build and launch the app
npm run dist       # build the installer into release/
```

The repository whitelists the install scripts it needs (`esbuild`, `onnxruntime-node`, `electron`,
`electron-winstaller`) in `package.json` → `allowScripts`, so a fresh `npm ci` works with npm's script-approval
feature enabled.

## How it works

```mermaid
flowchart LR
  Mic([Microphone]) --> Cap["AudioWorklet<br/>capture (20 ms blocks)"]
  Cap -- "IPC: Float32Array" --> Eng["Engine (main process)<br/>onnxruntime-node<br/>DirectML / CPU"]
  Eng -- "IPC" --> Play["AudioWorklet<br/>playback ring buffer"]
  Play --> Fx["Effects chain<br/>Web Audio"] --> Out([Chosen output / virtual mic])
```

Short version, details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):

- **Renderer** owns the audio graph and the UI (vanilla TypeScript, no framework, ~34 KB bundle).
- **Main process** owns the inference engine and the OS integration (devices, dialogs, global shortcut).
- The two talk over a small, typed IPC surface defined once in `src/shared/ipc.ts` and exposed through a
  `contextBridge` preload.

### Engineering decisions worth knowing

- **Hardened Electron.** `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP (`default-src 'self'`).
  Resona starts **no local HTTP server** and makes no network requests; everything goes over Electron IPC.
- **Never let latency grow.** If inference falls behind, the renderer drops the incoming block instead of queueing it.
  A glitch is better than a voice that arrives a second late.
- **DirectML specifics handled.** DirectML needs sequential execution and memory-pattern optimisation disabled; both
  are set. The CPU provider is only added as a fallback when running a real model, never during a benchmark.
- **Dependency-free benchmark.** The test model is a one-op ONNX graph serialised by hand
  (`src/main/onnxbench.ts`, ~30 lines of protobuf encoding), so there is no binary fixture in the repo. A unit test
  runs it through ONNX Runtime and checks the result against a naive matrix product.
- **Clean shutdown.** Native ONNX Runtime threads kept the process alive after a GPU benchmark; the engine now
  releases its sessions and the app exits explicitly. Reproduced and fixed; the cause and fix are described in the architecture notes.
- **i18n without a library.** One typed dictionary (`src/renderer/i18n.ts`) where a missing English key is a compile
  error.

## Testing

```bash
npm test
```

Unit tests (`node:test`, bundled with esbuild) cover the hand-built ONNX model against a reference implementation,
device enumeration, the benchmark's success and failure paths and the engine's pass-through behaviour. CI runs
typecheck, build and tests on every push on `windows-latest`.

Not covered by automated tests yet: the AudioWorklet path and the UI. Both were checked manually, including by
screenshotting the packaged app. The release workflow has not been exercised yet.

## Roadmap

- [x] Hardened Electron shell, typed IPC, settings persistence
- [x] Real-time audio path with an overrun policy
- [x] Device selection + benchmark; the packaged app (the `win-unpacked` output of the installer build) was verified to launch and run the GPU benchmark. The `Setup.exe` itself has not been through a clean-machine install test yet
- [x] Effects, hotkey, EN/RU UI, CI
- [ ] RVC inference: ContentVec features, RMVPE pitch, synthesizer, index retrieval
- [ ] Move inference out of the main process (worker + `SharedArrayBuffer`) to cut IPC overhead
- [ ] Model manager: import, convert, verify checksums
- [ ] Loopback latency measurement tool
- [ ] Code signing and auto-update
- [ ] macOS / Linux

## Responsible use

Voice conversion can be used to impersonate people. Only use voice models of people who agreed to it, and do not use
Resona to deceive or harass anyone.

## License

[MIT](LICENSE). Resona is written from scratch. It is inspired by projects such as
[w-okada/voice-changer](https://github.com/w-okada/voice-changer) but contains none of their code.
