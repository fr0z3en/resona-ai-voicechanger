import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Engine, listDevices } from '../src/main/engine';
import { ModelStore } from '../src/main/rvc/modelstore';

const emptyStore = () => new ModelStore(mkdtempSync(join(tmpdir(), 'resona-models-')));

test('device list always offers the CPU, and it is the last entry', async () => {
  const devices = await listDevices();
  assert.ok(devices.length >= 1);
  const cpu = devices[devices.length - 1];
  assert.equal(cpu.id, 'cpu');
  assert.equal(cpu.kind, 'cpu');
  for (const d of devices.filter(x => x.kind === 'gpu')) assert.match(d.id, /^dml:\d+$/);
});

test('CPU benchmark returns a positive time', async () => {
  const r = await new Engine(emptyStore(), { onOutput() {} }).benchmark('cpu', 0);
  assert.ok('ms' in r && r.ms > 0, JSON.stringify(r));
});

test('benchmark reports an error for a missing GPU instead of silently using the CPU', { skip: process.platform !== 'win32' }, async () => {
  const r = await new Engine(emptyStore(), { onOutput() {} }).benchmark('dml:99', 0);
  assert.ok('error' in r, JSON.stringify(r));
});

test('audio passes straight through while no voice is loaded', () => {
  const seen: Float32Array[] = [], block = new Float32Array([0.1, -0.2, 0.3]);
  new Engine(emptyStore(), { onOutput: p => seen.push(p) }).push(block);
  assert.equal(seen.length, 1); assert.equal(seen[0], block);
});

test('loading a voice without the base models fails with a recognisable error', async () => {
  await assert.rejects(new Engine(emptyStore(), { onOutput() {} }).loadVoice({ path: 'whatever.onnx' }), /^Error: models-missing:rmvpe: RMVPE/);
});

test('info() reflects the selected device and no voice', async () => {
  const info = await new Engine(emptyStore(), { onOutput() {} }).select({ device: 'cpu', threads: 2 });
  assert.equal(info.device, 'cpu');
  assert.equal(info.voice, null);
});
