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
size from the `phone` input: 256 means RVC v1 and 768 means v2, and that decides which feature network the engine loads
(`vec-256-layer-9` or `vec-768-layer-12`). The output sample rate is *measured*: one short inference gives samples per
10 ms frame, which also warms the session up. Voices trained without pitch have no `pitch` input and are refused.

## Model management (`rvc/modelstore.ts`)

Three base models are described by a manifest with **exact size, SHA-256 and several byte-identical mirrors**: RMVPE and
ContentVec-768 (≈ 739 MB together, needed by every voice) and ContentVec-256 (≈ 293 MB, `optional`, only for RVC v1 voices).
An optional model is not offered until a voice asks for it: the engine's error names the missing ids
(`models-missing:<ids>: <titles>`) and the UI adds exactly those to the download. A download streams into `<file>.part` while hashing, is checked against the manifest and
only then renamed. A failed mirror falls through to the next; a failed hash deletes the partial file. `status()`
treats a file as present only if its size matches. The main process uses Electron's `net.fetch` (system proxy aware);
the store takes any `fetch`, which is how the tests drive it from a local HTTP server.

## Voice library (`src/main/voices.ts`)

The library is the set of voices the user added. It lives in the main process, next to the files, as `voices.json` plus a
folder per voice (`voice.onnx`, optional `voice.index`); the renderer only shows it and edits it through `voicesUpdate`.

- **Import** accepts files, folders and zips in any mix. A zip is unpacked by our own reader into a temporary folder;
  entries whose resolved path would leave that folder are dropped (zip-slip) and reported. Files are grouped by folder,
  then each model gets the `.index` and picture whose name contains the model's name, or the only one beside a single model.
- **`.onnx`** is checked by reading only the graph's input names and the width of `phone` (the 110 MB of weights are skipped
  over, not loaded); **`.pth`** is converted (next section). Either way the result is a plain ONNX file in the library.
- **De-duplication** by SHA-256 of the source file: adding the same file again returns the voice that is already there.
- **Per voice:** name, picture (a 128 px data URL; the renderer crops and scales it, the main process validates the prefix and
  size), pitch, index rate. Values are clamped on the main side. The sample rate and version are filled in the first time the
  voice is loaded.

## Importing a `.pth` without PyTorch (`src/main/convert`)

**Reading** (`torchpth.ts`): a PyTorch checkpoint is a zip holding `data.pkl` and one raw file per tensor. The pickle is run by
a small interpreter, never by Python. It implements the opcodes such files use and exactly three callables
(`OrderedDict`, `_rebuild_tensor_v2`, `_rebuild_parameter`); any other global, for example `os.system`, throws before anything
runs. Tensors can be float32 (copied as a block), float16 or bfloat16 (converted), and non-contiguous views are read by stride.

**Converting** (`template.ts`, `pth.ts`): an exported RVC synthesizer has the same graph for every voice of one sample rate,
and every initializer keeps its PyTorch parameter name. A *template* is such a model with the weight data removed
(`makeTemplate`: 0.77 MB, 70 KB gzipped, committed in `assets/templates`). `fillTemplate` rewrites the ONNX protobuf, replacing
each initializer by the checkpoint tensor of the same name and checking its shape. Two shapes may differ: the speaker table
`emb_g.weight` and the feature width `enc_p.emb_phone.weight`; the latter is also patched into the graph's `phone` input, which is
how one template serves both v1 (256) and v2 (768). Extra checkpoint entries (the training-only posterior encoder `enc_q.*`) are
ignored; a missing or mis-shaped parameter fails with its name. The template is chosen from the sample rate in `config` (or `sr`).

Why this is trusted: filling each template with its own model's weights reproduces the exported file **byte for byte** (v2 at 40 and
48 kHz, v1 at 40 kHz on the 40 kHz template), and real PyTorch checkpoints converted this way run through the whole pipeline.
Templates exist for 40 and 48 kHz; the 32 kHz graph has an extra upsampling stage and cannot be derived from them.

## Retrieval (`src/main/rvc/faiss.ts`)

RVC's `.index` is a faiss `IndexIVFFlat`: `nlist` cluster centres, and for each cluster the feature vectors that belong to it.
`VoiceIndex.parse` reads the file layout directly (fourccs `IwFl`, `IxF2`, `ilar`; both `full` and `sprs` list tables) and keeps the
vectors in one `Float32Array`. `retrieve` finds, for each query feature, the `nprobe` closest clusters, takes the 8 nearest vectors in
them and returns their average weighted by the inverse squared distance, as RVC does. The expensive part, the distance from every
query to every centre, is one `Gemm` on ONNX Runtime built with the same hand-written protobuf encoder as the benchmark. In the
pipeline the result is blended with the original features by the index rate, and where there is no pitch (breaths, consonants)
the original is kept more strongly (`protect`, default 0.33), exactly as RVC does. Only the frames that reach the synthesizer are looked up.

## Virtual microphone and monitor

The converted audio leaves through the output device chosen in the UI. To be heard in Discord it must go to a virtual cable. The
renderer lists output devices, recognises a cable by its label, offers to select it, and the *Connect* page keeps a three-item
checklist (cable present, output set to it, voice running) up to date as devices come and go (`devicechange`). The only
links the renderer can open are four named ones, resolved in the main process.

*Hear myself* sends the same post-effects signal to a second device. An `AudioContext` has a single output, so the signal goes
through a `MediaStreamAudioDestinationNode` into an `<audio>` element whose `setSinkId` is the monitor device. This adds the
latency of a media element, which is acceptable for monitoring and does not affect what the other side hears.

## Engine and devices (`src/main/engine.ts`)

- Execution providers come from the selected device id: `cpu`, or `dml:<n>` meaning DirectML adapter *n*.
- DirectML requires `executionMode: 'sequential'` and `enableMemPattern: false`; both are always set.
- Voice loading adds the CPU as a fallback provider so a model the GPU rejects still runs. The benchmark does **not**,
  so a failing GPU is reported as failing.
- Loads and device changes are serialised so a device switch cannot race a voice load; changing device re-creates all
  sessions. **Sessions are created one after another**: creating several in parallel on the same DirectML device was seen to
  deadlock now and then. A voice load fails early if the RMVPE model is missing, before spending seconds on the voice.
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
  roughness ratio at the chunk joins. Results on a 10 s speech sample: correlation 0.96–0.99, median error ≤ 0.08
  semitone, +5 semitone request → +5.000, join roughness 0.73 (joins smoother than the average signal). The same figures
  hold for v1 and v2 voices at 40 and 48 kHz that came from `.onnx`, `.pth`, a folder with an index, and a zip.
- **The running app**: `RESONA_E2E` makes Chromium play a wav as the microphone, loads a voice through the real UI path,
  and records everything the engine emits. The same pitch check on that recording gives a correlation of 0.96–0.99.
  `RESONA_E2E_IMPORT` first imports voices (a `.pth` package, a folder with an index, a zip) so the whole *add a voice → select it →
  speak* path is exercised, in the dev build and in the packaged `.exe`.
  Not done: listening tests, voices trained and published by the community, a real call through a virtual cable.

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
| `RESONA_VOICES` | voice library folder (default: `<userData>/voices`) |
| `RESONA_SHOT=<png>` | screenshot the window and close; with `RESONA_PAGE=fx\|engine`, `RESONA_LANG=ru\|en`, `RESONA_BENCH=1`, `RESONA_EVAL=<js>`, `RESONA_WAIT=<ms>` |
| `RESONA_E2E=<wav>` | Chromium fake microphone plays the wav; with `RESONA_E2E_VOICE`, `RESONA_E2E_OUT`, `RESONA_E2E_SHOT`, `RESONA_E2E_SHOT_AT`, `RESONA_E2E_SECONDS`, `RESONA_E2E_WAIT_VOICE`, `RESONA_E2E_IMPORT=<a;b;c>` (import before the window opens), `RESONA_E2E_PICK=<n>` (click the n-th voice card; 0 is Original) |

Command-line tools are in `tools/` (see the README).
