# Architecture

[English](ARCHITECTURE.md) · [Русский](ARCHITECTURE.ru.md)

## Processes

| Process | Files | Owns |
|---|---|---|
| Main | `src/main/main.ts`, `engine.ts`, `onnxbench.ts` | window, inference engine, device enumeration, file dialogs, global shortcut |
| Preload | `src/main/preload.ts` | the only bridge: exposes a typed `window.vc` API through `contextBridge` |
| Renderer | `src/renderer/*` | UI, audio graph (capture, playback, effects), settings persistence |
| Shared | `src/shared/ipc.ts` | the IPC contract (`Api` interface and DTOs), imported by all three sides |

The renderer is sandboxed with `contextIsolation` on and `nodeIntegration` off. It has no filesystem or Node access;
anything privileged is a named call on `window.vc`. CSP is `default-src 'self'`, so no remote code or network.

## Audio path

1. `capture` (AudioWorklet) collects mono samples at 48 kHz into **960-sample (20 ms) blocks** and posts each to the
   renderer thread.
2. The renderer calls `vc.process(block)`: one IPC `invoke` to the main process, which runs `Engine.process`.
3. The result is posted to the `play` worklet, which writes it into a **1-second ring buffer**; the audio thread
   drains it. Underrun outputs silence, overrun drops the oldest samples.
4. Playback goes through `FxChain` (Web Audio: filters, convolver, delay, ring modulator) and an output gain, then to
   the device chosen with `AudioContext.setSinkId`.

**Overrun policy.** `process` is not re-entrant per stream: while a call is in flight, newly captured blocks are
**dropped**, not queued. Latency therefore cannot accumulate; the cost is an audible glitch when the engine is too
slow. The renderer measures a smoothed round-trip time and shows `chunk size + inference time` as the latency
estimate. It is an estimate, not a loopback measurement.

**Known design debt.** One IPC round trip per 20 ms block is fine for a pass-through but will be wasteful for a real
model. The plan is a worker thread owning the engine and a `SharedArrayBuffer` ring between it and the worklet.

## Inference engine (`src/main/engine.ts`)

- Execution providers come from the selected device id: `cpu`, or `dml:<n>` meaning DirectML adapter *n*.
- DirectML requires `executionMode: 'sequential'` and `enableMemPattern: false`; both are always set.
- `load()` adds the CPU as a fallback provider so a model that a GPU rejects still runs. `benchmark()` does **not**,
  so a failing GPU is reported as failing.
- Changing device or thread count re-creates the session of the loaded model.
- Device list: `Win32_VideoController` via PowerShell (filtering virtual adapters) plus the CPU. DirectML adapter
  indices follow DXGI order, which normally matches but is not guaranteed to; the benchmark is the source of truth.

### Benchmark model

`onnxbench.ts` serialises a minimal ONNX `ModelProto` by hand: one `MatMul` of a 1024×1024 input by a 1024×1024
initializer, opset 13. This avoids committing a binary model. `tests/onnxbench.test.ts` loads it in ONNX Runtime and
compares the output with a reference matrix product.

### Shutdown

After a DirectML benchmark inside Electron the process did not exit: native ONNX Runtime threads kept it alive,
although the same code exited normally under plain Node. The engine now exposes `dispose()` (releases the session),
and on `window-all-closed` the app unregisters shortcuts, disposes the engine and calls `app.exit(0)`. Verified by
running the packaged app through a GPU benchmark and confirming the process ends by itself.

## UI

Plain TypeScript, DOM built with a tiny `h()` helper (no `innerHTML` for dynamic data), no framework. Pages are
sections toggled by the navigation rail. State lives in one `Settings` object persisted to `localStorage`.
`src/renderer/i18n.ts` holds the RU and EN dictionaries; the English one is typed `Record<Key, string>`, so a missing
key fails the typecheck. Static HTML is translated through `data-i18n*` attributes, dynamic parts re-render on switch.

## Packaging

`electron-builder` produces a per-user, one-click NSIS installer into `release/`. `onnxruntime-node` is listed in
`asarUnpack` because its native binaries cannot be loaded from inside an asar archive. Install scripts of the four
dependencies that need them are approved in `package.json` → `allowScripts`. Code signing is not set up.

## Testing and CI

`node:test` suites bundled by `build/test.mjs`. CI (`.github/workflows/ci.yml`) runs `npm ci`, typecheck, build and
tests on `windows-latest`. `release.yml` builds the installer on a `v*` tag and attaches it, with a SHA-256 file, to a
**draft pre-release**. It has not been exercised yet.

## Dev helpers

`RESONA_SHOT=<file.png>` makes the app take a screenshot of its window and close, with `RESONA_PAGE=fx|engine`,
`RESONA_LANG=ru|en`, `RESONA_BENCH=1` and `RESONA_WAIT=<ms>` to control what is captured. It is how the README
screenshots were produced and a cheap way to smoke-test the packaged build.
