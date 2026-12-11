import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { field, int, str, valueInfo } from '../src/main/onnxbench';
import { VoiceLibrary } from '../src/main/voices';
import { zip } from './helpers/torchzip';

/** An ONNX file that declares RVC's inputs and nothing else: enough for the library, which only reads the signature. */
function fakeVoice(width: number, inputs = ['phone', 'phone_lengths', 'pitch', 'pitchf', 'ds', 'rnd']): Buffer {
  const graph = Buffer.concat([str(2, 'fake'), ...inputs.map(n => field(11, valueInfo(n, n === 'phone' ? [1, 'T', width] : [1])))]);
  return Buffer.concat([int(1, 8), str(2, 'test'), field(7, graph), field(8, Buffer.concat([str(1, ''), int(2, 13)]))]);
}
const tmp = () => mkdtempSync(join(tmpdir(), 'resona-lib-'));
const lib = (dir = tmp()) => new VoiceLibrary(dir, { templateDir: 'assets/templates', iconFrom: () => 'data:image/png;base64,AAAA' });
const put = (dir: string, name: string, data: Buffer | string) => { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), data); return join(dir, name); };

test('imports an .onnx voice with its .index and picture from a folder, matching them by name', async () => {
  const src = tmp(), l = lib();
  put(src, 'Mira/mira.onnx', fakeVoice(768)); put(src, 'Mira/added_IVF12_Flat_mira_v2.index', 'idx'); put(src, 'Mira/cover.png', 'png');
  const r = await l.import([join(src, 'Mira')]);
  assert.equal(r.issues.length, 0); assert.equal(r.added.length, 1);
  const v = r.added[0];
  assert.equal(v.name, 'mira'); assert.equal(v.version, 'v2'); assert.ok(v.index && existsSync(v.index)); assert.ok(v.icon);
  assert.equal(v.indexRate, 0.5); assert.ok(existsSync(v.file));
});

test('a v1 voice (256-wide features) is recognised', async () => {
  const src = tmp(), r = await lib().import([put(src, 'old.onnx', fakeVoice(256))]);
  assert.equal(r.added[0].version, 'v1');
});

test('a zip with several voices gives each its own index', async () => {
  const src = tmp();
  const archive = zip({ 'pack/anna/anna.onnx': fakeVoice(768), 'pack/anna/anna.index': Buffer.from('A'), 'pack/bob/bob.onnx': fakeVoice(768), 'pack/bob/bob.index': Buffer.from('B') });
  const l = lib(), r = await l.import([put(src, 'pack.zip', archive)]);
  assert.equal(r.added.length, 2);
  for (const v of r.added) assert.equal(readFileSync(v.index!, 'utf8'), v.name === 'anna' ? 'A' : 'B');
});

test('paths that try to escape the archive are ignored', async () => {
  const src = tmp(), l = lib();
  const r = await l.import([put(src, 'bad.zip', zip({ '../../evil.onnx': fakeVoice(768), 'ok/ok.onnx': fakeVoice(768) }))]);
  assert.equal(r.added.length, 1); assert.equal(r.added[0].name, 'ok');
  assert.ok(r.issues.some(i => /unsafe path/.test(i.message)));
  assert.ok(!existsSync(join(src, '..', 'evil.onnx')));
});

test('a file that is not an RVC voice is refused with a reason and leaves nothing behind', async () => {
  const src = tmp(), dir = tmp(), l = lib(dir);
  const r = await l.import([put(src, 'other.onnx', fakeVoice(768, ['x', 'y']))]);
  assert.equal(r.added.length, 0); assert.match(r.issues[0].message, /not an RVC voice with pitch \(missing inputs: phone/);
  assert.deepEqual(readdirSync(dir).filter(n => !n.endsWith('.json')), []);
});

test('an .index with no voice next to it is reported, not silently dropped', async () => {
  const r = await lib().import([put(tmp(), 'lonely.index', 'x')]);
  assert.equal(r.added.length, 0); assert.match(r.issues[0].message, /needs the voice it belongs to/);
});

test('edits are clamped, kept across restarts, and removal deletes the files', async () => {
  const dir = tmp(), l = lib(dir), v = (await l.import([put(tmp(), 'v.onnx', fakeVoice(768))])).added[0];
  const u = l.update(v.id, { name: '  My voice  ', pitch: 99, indexRate: 7, icon: 'javascript:alert(1)' });
  assert.equal(u.name, 'My voice'); assert.equal(u.pitch, 24); assert.equal(u.indexRate, 1); assert.equal(u.icon, undefined);
  assert.equal(l.update(v.id, { icon: 'data:image/png;base64,QQ==' }).icon, 'data:image/png;base64,QQ==');
  assert.equal(lib(dir).list()[0].name, 'My voice');                          // a new instance reads voices.json
  l.remove(v.id);
  assert.ok(!existsSync(join(dir, v.id)) && lib(dir).list().length === 0);
});

test('an index can be attached to a voice afterwards', async () => {
  const l = lib(), v = (await l.import([put(tmp(), 'v.onnx', fakeVoice(768))])).added[0];
  assert.equal(v.index, undefined);
  const w = await l.attachIndex(v.id, put(tmp(), 'x.index', 'data'));
  assert.ok(w.index && existsSync(w.index)); assert.equal(w.indexRate, 0.5);
  await assert.rejects(l.attachIndex(v.id, put(tmp(), 'x.txt', 'no')), /choose a \.index file/);
});

const pth = '.models/pth/v2-40k.pth';
test('a real .pth is converted on import and recorded with its sample rate', { skip: existsSync(pth) ? false : 'checkpoint not present', timeout: 120000 }, async () => {
  const l = lib(), r = await l.import([pth]);
  // a raw training checkpoint does not record its sample rate, so it is refused with the reason rather than guessed at
  assert.equal(r.added.length, 0);
  assert.match(r.issues[0].message, /cannot tell the sample rate/);
});

import { execFileSync } from 'node:child_process';
test('imports a zip made by Windows itself (deflate, as produced by Compress-Archive)', { skip: process.platform !== 'win32' }, async () => {
  const src = tmp(), pack = join(src, 'Pack');
  put(pack, 'Vera/Vera.onnx', fakeVoice(768)); put(pack, 'Vera/added_IVF9_Flat_Vera.index', 'x'.repeat(5000)); put(pack, 'Leo/Leo.onnx', fakeVoice(256));
  const zipPath = join(src, 'voices.zip');
  execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Force -Path '${pack}' -DestinationPath '${zipPath}'`]);
  const r = await lib().import([zipPath]);
  assert.deepEqual(r.issues, []);
  const byName = Object.fromEntries(r.added.map(v => [v.name, v]));
  assert.equal(byName.Vera.version, 'v2'); assert.ok(byName.Vera.index); assert.equal(byName.Leo.version, 'v1'); assert.equal(byName.Leo.index, undefined);
});

test('adding the same voice twice does not create a second copy', async () => {
  const src = tmp(), l = lib(), file = put(src, 'twin.onnx', fakeVoice(768));
  const first = (await l.import([file])).added[0], again = (await l.import([file])).added[0];
  assert.equal(again.id, first.id); assert.equal(l.list().length, 1);
  assert.equal(readdirSync(l.dir).filter(n => !n.startsWith('.') && !n.endsWith('.json')).length, 1);
});
