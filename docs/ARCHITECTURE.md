# Architecture

[English](ARCHITECTURE.md) · [Русский](ARCHITECTURE.ru.md)

## Processes

| Process | Files | Owns |
|---|---|---|
| Main | `src/main/main.ts`, `engine.ts`, `rvc/*`, `dsp/*` | window, inference engine, model downloads, devices, global shortcut |
| Preload | `src/main/preload.ts` | the only bridge: exposes a typed `window.vc` API through `contextBridge` |
| Renderer | `src/renderer/*` | UI, audio graph (capture, playback, effects), settings persistence |
| Shared | `src/shared/ipc.ts` | the IPC contract (`Api` interface and DTOs), imported by all three sides |

The renderer is sandboxed (`contextIsolation` on, `nodeIntegration` off, CSP `default-src 'self'`). It has no filesystem,
Node or network access; anything privileged is a named call on `window.vc`. `backgroundThrottling` is off and the
autoplay policy is relaxed on purpose: the global hotkey starts audio without a click in the window, and a game in
front must not starve the audio path.

## Audio path

1. `capture` (AudioWorklet) collects mono samples at 48 kHz into **960-sample (20 ms) blocks** and posts each to the
   renderer thread, which forwards it with `vc.pushAudio` (a fire-and-forget IPC `send`, so nothing in the audio path
   ever waits for the engine).
2. The main process feeds the block to `Engine.push`. With no voice loaded the block is returned unchanged
   (pass-through); otherwise it goes to the real-time converter described below.
3. Converted audio comes back as bursts (one per processing step) over `audio:out` and is posted to the `play`
   worklet, which writes it into a **2-second ring buffer**.
4. **Jitter margin.** Because audio arrives in bursts, `play` inserts a short stretch of silence whenever playback
   (re)starts, so a step that finishes a few milliseconds late does not cause an underrun. The renderer sets the margin
   from the observed step-time jitter (`maxMs − stepMs + 30`, clamped to 40–150 ms).
5. Playback goes through `FxChain` (Web Audio: filters, convolver, delay, ring modulator) and an output gain, then to
   the device chosen with `AudioContext.setSinkId`. The visualiser taps the signal *before* the volume control.

## Conversion pipeline (`src/main/rvc`)

`RealtimeConverter` turns the 48 kHz block stream into converted 48 kHz audio:

1. **Down-sample** to 16 kHz with a streaming Kaiser-windowed polyphase resampler (`dsp/resample.ts`).
2. **Window.** Each step converts one *block* (default 200 ms), but the networks see more:
   `[ extra 500 ms | block | look-ahead 80 ms ]`. Left context stabilises the phonetic features; the look-ahead exists
   because HuBERT's last frames are unreliable without right context. The window length is constant, which matters
   because DirectML compiles kernels per tensor shape.
3. **Silence gate.** If the block's level is below −50 dBFS the network is not run and silence is emitted.
4. **Features.** ContentVec (`vec-768-layer-12.onnx`) takes the 16 kHz window and returns 768-dimensional features
   at 50 frames/s; they are repeated to 100 frames/s like RVC does.
5. **Pitch.** RMVPE (`rmvpe.onnx`) does not take audio: it takes a **log-mel spectrogram** (1024-point STFT, hop 160,
   128 HTK mel bands 30 Hz–8 kHz with Slaney normalisation, `log(max(x, 1e-5))`), computed in `dsp/mel.ts`, and returns
   a salience map over 360 pitch bins 20 cents apart. `rvc/pitch.ts` decodes it: the salience-weighted mean of the nine
   bins around the strongest one, 0 Hz below a 0.03 threshold. The pitch is then shifted by the user's semitones and
   quantised into RVC's 255 coarse classes.
6. **Synthesis.** The voice (`phone`, `phone_lengths`, `pitch`, `pitchf`, `ds`, `rnd` → audio) runs on the last
   **200 ms + block + look-ahead** of the window only: the cheap networks use the long context, the expensive
   synthesiser only a short one (its receptive field is short, and the output quality metrics did not change).
7. **Stitch.** The output is resampled to 48 kHz. Every window is synthesised independently, so voiced excitation starts
   at an arbitrary phase; a plain crossfade would comb-filter. Instead the converter holds back a 24 ms tail of the
   previous step, searches the next 16 ms (about one period of a low voice) for the offset with the highest normalised
   cross-correlation, and crossfades there with a raised cosine (`dsp/sola.ts`). Each step emits exactly one block.
8. **Back-off.** If a step takes longer than 95 % of the block four times in a row, the block size moves up a ladder
   (100 → 150 → 200 → 300 → 450 → 600 → 800 → 1200 ms), the crossfade state is reset and the UI is told. If the
   converter is more than two blocks behind it skips to the newest data (a short glitch) instead of letting latency grow.

`RvcPipeline.convert` is the same code path for a whole file (offline tools and tests) and for one streaming window.

### Voice model contract

`VoiceModel.load` checks for RVC's ONNX inputs and refuses anything else with a readable message. It reads the feature
size from the `phone` input; 256 (RVC v1) is rejected, 768 (v2) is accepted. The output sample rate is *measured*: one
short inference gives samples per 10 ms frame, which also warms the session up.

## Model management (`rvc/modelstore.ts`)

Two base models (RMVPE and ContentVec-768, ≈ 739 MB) are described by a manifest with **exact size, SHA-256 and several
byte-identical mirrors**. A download streams into `<file>.part` while hashing, is checked against the manifest and
only then renamed. A failed mirror falls through to the next; a failed hash deletes the partial file. `status()`
treats a file as present only if its size matches. The main process uses Electron's `net.fetch` (system proxy aware);
the store takes any `fetch`, which is how the tests drive it from a local HTTP server.

## Engine and devices (`src/main/engine.ts`)

- Execution providers come from the selected device id: `cpu`, or `dml:<n>` meaning DirectML adapter *n*.
- DirectML requires `executionMode: 'sequential'` and `enableMemPattern: false`; both are always set.
- Voice loading adds the CPU as a fallback provider so a model the GPU rejects still runs. The benchmark does **not**,
  so a failing GPU is reported as failing.
- Loads and device changes are serialised so a device switch cannot race a voice load; changing device re-creates all
  three sessions.
- Device list: `Win32_VideoController` via PowerShell (virtual adapters filtered) plus the CPU. DirectML adapter indices
  follow DXGI order, which normally matches but is not guaranteed to; the benchmark is the source of truth.

### Benchmark model

`onnxbench.ts` serialises a minimal ONNX `ModelProto` by hand: one `MatMul` of a 1024×1024 input by a 1024×1024
initializer, opset 13, so there is no binary fixture in the repo. A unit test runs it through ONNX Runtime and compares
the result with a reference product.

### Shutdown

After a DirectML run inside Electron the process once did not exit: native ONNX Runtime threads kept it alive, although
the same code exited normally under plain Node. The engine now releases its sessions (`dispose()`), and on
`window-all-closed` the app unregisters shortcuts, disposes the engine and calls `app.exit(0)`.

## Performance notes

Measured with `tools/profile.ts` and `tools/stream.ts` (RX 7600 / DirectML, i5-12400F / CPU, 780 ms window):

| Stage | GPU | CPU |
|---|---|---|
| ContentVec | 12 ms | — |
| RMVPE (incl. mel in JS) | 18 ms | — |
| both, in parallel | 30 ms | 96 ms |
| voice synthesiser | 108 ms (≈ 85 ms fixed) | 162 ms (scales linearly) |

The synthesiser, not the feature networks, is the cost, and on DirectML a large part of it does not depend on length —
probably graph partitions that fall back to the CPU (ONNX Runtime logs "some nodes were not assigned to the preferred
execution provider"). That is why shortening the synthesised window helped only partly and why blocks under ≈ 150 ms
are not useful on this GPU. Re-exporting the voice with fewer CPU-bound ops or running FP16 are the next levers; neither
has been tried.

## Verification

- **Unit tests** for every DSP piece against a reference, the converter with a stand-in pipeline (it must reproduce a
  tone through windowing, SOLA and both resamplers within 0.02), the downloader against a local server, and an
  integration test on the real networks.
- **Objective end-to-end check** (`tools/compare.ts`): run the output back through RMVPE and compare with the input —
  pitch-contour correlation, median pitch error against the requested shift, loudness-envelope correlation, and a
  roughness ratio at the chunk joins. Results on a 10 s speech sample: correlation 0.96–0.98, median error ≤ 0.08
  semitone, +5 semitone request → +5.000, join roughness 0.73 (joins smoother than the average signal).
- **The running app**: `RESONA_E2E` makes Chromium play a wav as the microphone, loads a voice through the real UI path,
  and records everything the engine emits. The same pitch check on that recording gives a correlation of 0.963.
  Not done: listening tests, other voices, other sample rates.

## UI

Plain TypeScript, DOM built with a tiny `h()` helper (no `innerHTML` for dynamic data), no framework. State lives in one
`Settings` object persisted to `localStorage`; saved values are sanitised on load. `src/renderer/i18n.ts` holds the RU
and EN dictionaries (the English one is typed `Record<Key, string>`, so a missing key fails the typecheck). The
visualiser loop schedules its next frame first and only reads analysers that exist, so a bad frame cannot stop it.

## Packaging

`electron-builder` produces a per-user, one-click NSIS installer into `release/`. `onnxruntime-node` is in `asarUnpack`
because its native binaries cannot load from inside an asar archive. Install scripts of the four dependencies that need
them are approved in `package.json` → `allowScripts`. Code signing is not set up.

## Dev helpers

Environment variables read by the main process (all inert unless set):

| Variable | Effect |
|---|---|
| `RESONA_MODELS` | models folder (default: `<userData>/models`) |
| `RESONA_SHOT=<png>` | screenshot the window and close; with `RESONA_PAGE=fx\|engine`, `RESONA_LANG=ru\|en`, `RESONA_BENCH=1`, `RESONA_EVAL=<js>`, `RESONA_WAIT=<ms>` |
| `RESONA_E2E=<wav>` | Chromium fake microphone plays the wav; with `RESONA_E2E_VOICE`, `RESONA_E2E_OUT`, `RESONA_E2E_SHOT`, `RESONA_E2E_SHOT_AT`, `RESONA_E2E_SECONDS`, `RESONA_E2E_WAIT_VOICE` |

Command-line tools are in `tools/` (see the README).
