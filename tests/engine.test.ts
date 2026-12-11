import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, listDevices } from '../src/main/engine';

test('device list always offers the CPU, and it is the last entry', async () => {
  const devices = await listDevices();
  assert.ok(devices.length >= 1);
  const cpu = devices[devices.length - 1];
  assert.equal(cpu.id, 'cpu');
  assert.equal(cpu.kind, 'cpu');
  for (const d of devices.filter(x => x.kind === 'gpu')) assert.match(d.id, /^dml:\d+$/);
});

test('CPU benchmark returns a positive time', async () => {
  const r = await new Engine().benchmark('cpu', 0);
  assert.ok('ms' in r && r.ms > 0, JSON.stringify(r));
});

test('benchmark reports an error for a missing GPU instead of silently using the CPU', { skip: process.platform !== 'win32' }, async () => {
  const r = await new Engine().benchmark('dml:99', 0);
  assert.ok('error' in r, JSON.stringify(r));
});

test('process() is a pass-through while no voice model is loaded', () => {
  const block = new Float32Array([0.1, -0.2, 0.3]);
  assert.equal(new Engine().process(block), block);
});

test('info() reflects the selected device and no model', async () => {
  const e = new Engine();
  const info = await e.select({ device: 'cpu', threads: 2 });
  assert.equal(info.device, 'cpu');
  assert.equal(info.modelLoaded, null);
});
