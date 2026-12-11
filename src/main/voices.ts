import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve, sep } from 'node:path';
import type { ImportIssue, ImportResult, LibraryVoice, VoicePatch } from '../shared/ipc';
import { convertPth } from './convert/pth';
import { inspectOnnx } from './convert/template';
import { readZip } from './convert/torchpth';
import { RVC_INPUTS } from './rvc/voice';

interface Entry { id: string; name: string; hash?: string; hasIndex: boolean; icon?: string; pitch: number; indexRate: number; rate?: number; version?: 'v1' | 'v2'; source: string }
export interface LibraryDeps {
  templateDir: string;
  /** Turns an image file into a small square data URL (Electron's nativeImage in the app). */
  iconFrom?: (path: string) => string | undefined;
}

const MODEL = new Set(['.onnx', '.pth']), IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp']), WANTED = new Set([...MODEL, '.index', ...IMAGE]);
interface Found { path: string; origin: string }
interface Group { models: Found[]; indexes: Found[]; images: Found[] }

/**
 * The voices the user has added. Every voice is copied (or, for .pth, converted) into Resona's own folder, so the
 * originals can be moved or deleted. Metadata lives in voices.json next to the files.
 */
export class VoiceLibrary {
  private records: Entry[] = [];
  constructor(readonly dir: string, private deps: LibraryDeps) {
    mkdirSync(dir, { recursive: true });
    try { this.records = (JSON.parse(readFileSync(join(dir, 'voices.json'), 'utf8')) as Entry[]).filter(r => existsSync(this.file(r.id))); } catch { this.records = []; }
  }

  private file = (id: string) => join(this.dir, id, 'voice.onnx');
  private indexFile = (id: string) => join(this.dir, id, 'voice.index');
  private save() { const tmp = join(this.dir, 'voices.json.tmp'); writeFileSync(tmp, JSON.stringify(this.records, null, 2)); renameSync(tmp, join(this.dir, 'voices.json')); }
  private view(r: Entry): LibraryVoice {
    return { id: r.id, name: r.name, file: this.file(r.id), index: r.hasIndex ? this.indexFile(r.id) : undefined, icon: r.icon, pitch: r.pitch, indexRate: r.indexRate, rate: r.rate, version: r.version, source: r.source };
  }

  list(): LibraryVoice[] { return this.records.map(r => this.view(r)); }

  update(id: string, patch: VoicePatch & { rate?: number; version?: 'v1' | 'v2' }): LibraryVoice {
    const r = this.records.find(x => x.id === id); if (!r) throw new Error('unknown voice');
    if (patch.name !== undefined) r.name = patch.name.trim().slice(0, 80) || r.name;
    if (patch.pitch !== undefined) r.pitch = Math.max(-24, Math.min(24, Math.round(patch.pitch)));
    if (patch.indexRate !== undefined) r.indexRate = Math.max(0, Math.min(1, patch.indexRate));
    if (patch.icon !== undefined) r.icon = patch.icon.startsWith('data:image/') && patch.icon.length < 300_000 ? patch.icon : r.icon;
    if (patch.rate !== undefined) r.rate = patch.rate;
    if (patch.version !== undefined) r.version = patch.version;
    this.save(); return this.view(r);
  }

  remove(id: string) {
    this.records = this.records.filter(r => r.id !== id);
    rmSync(join(this.dir, id), { recursive: true, force: true }); this.save();
  }

  async attachIndex(id: string, indexPath: string): Promise<LibraryVoice> {
    const r = this.records.find(x => x.id === id); if (!r) throw new Error('unknown voice');
    if (extname(indexPath).toLowerCase() !== '.index') throw new Error('choose a .index file');
    await copyFile(indexPath, this.indexFile(id));
    r.hasIndex = true; if (!r.indexRate) r.indexRate = 0.5; this.save(); return this.view(r);
  }

  async import(paths: string[]): Promise<ImportResult> {
    const result: ImportResult = { added: [], issues: [] };
    const temp = await mkdtemp(join(this.dir, '.import-'));
    try {
      const groups = new Map<string, Group>();
      for (const p of paths) await this.collect(p, p, groups, temp, result.issues, 0);
      for (const g of groups.values()) {
        for (const m of g.models) {
          try { result.added.push(await this.addOne(m, g)); }
          catch (e) { result.issues.push({ file: m.origin, message: (e as Error).message }); }
        }
        if (!g.models.length) for (const x of g.indexes) result.issues.push({ file: x.origin, message: 'an .index file needs the voice it belongs to: add them together, or use "Attach index" on the voice' });
      }
      if (!result.added.length && !result.issues.length) result.issues.push({ file: paths[0] ?? '', message: 'no voice files (.pth, .onnx) found' });
    } finally { rmSync(temp, { recursive: true, force: true }); }
    return result;
  }

  /** Walks files, folders and zip archives, sorting what it finds into groups by folder (so a model finds its own index). */
  private async collect(p: string, origin: string, groups: Map<string, Group>, temp: string, issues: ImportIssue[], depth: number) {
    if (depth > 5) return;
    let st; try { st = statSync(p); } catch { issues.push({ file: origin, message: 'cannot read this file' }); return; }
    if (st.isDirectory()) { for (const n of readdirSync(p)) await this.collect(join(p, n), join(origin, n), groups, temp, issues, depth + 1); return; }
    const ext = extname(p).toLowerCase();
    if (ext === '.zip') { await this.unzip(p, origin, groups, temp, issues, depth); return; }
    if (!WANTED.has(ext)) return;
    const key = resolve(p, '..'), g = groups.get(key) ?? { models: [], indexes: [], images: [] }; groups.set(key, g);
    (MODEL.has(ext) ? g.models : ext === '.index' ? g.indexes : g.images).push({ path: p, origin });
  }

  private async unzip(zip: string, origin: string, groups: Map<string, Group>, temp: string, issues: ImportIssue[], depth: number) {
    let entries; try { entries = readZip(await readFile(zip)); } catch (e) { issues.push({ file: origin, message: `cannot open the archive: ${(e as Error).message}` }); return; }
    const root = await mkdtemp(join(temp, 'z-'));
    for (const [name, read] of entries) {
      const ext = extname(name).toLowerCase(); if (!WANTED.has(ext) && ext !== '.zip') continue;
      const target = resolve(root, name.replace(/\\/g, '/'));
      if (target !== root && !target.startsWith(root + sep)) { issues.push({ file: origin, message: `ignored an unsafe path in the archive: ${name}` }); continue; } // zip-slip
      await mkdir(resolve(target, '..'), { recursive: true }); await writeFile(target, read());
    }
    await this.collect(root, origin, groups, temp, issues, depth + 1);
  }

  private async addOne(model: Found, g: Group): Promise<LibraryVoice> {
    const source = await readFile(model.path), hash = createHash('sha256').update(source).digest('hex');
    const known = this.records.find(r => r.hash === hash);
    if (known) return this.view(known);                         // the same file again: use the voice that is already here
    const id = randomUUID(), dir = join(this.dir, id), stem = basename(model.path, extname(model.path));
    await mkdir(dir, { recursive: true });
    try {
      let rate: number | undefined, version: 'v1' | 'v2';
      if (extname(model.path).toLowerCase() === '.pth') {
        const { onnx, info } = convertPth(source, this.deps.templateDir);
        await writeFile(this.file(id), onnx); rate = info.sampleRate; version = info.version;
      } else {
        const onnx = source, { inputs, featureWidth } = inspectOnnx(onnx);
        const missing = RVC_INPUTS.filter(n => !inputs.includes(n));
        if (missing.length) throw new Error(`not an RVC voice with pitch (missing inputs: ${missing.join(', ')})`);
        if (featureWidth !== 256 && featureWidth !== 768) throw new Error(`unsupported feature width ${featureWidth}`);
        await writeFile(this.file(id), onnx); version = featureWidth === 256 ? 'v1' : 'v2';
      }
      const index = this.pick(g.indexes, stem, g.models.length), image = this.pick(g.images, stem, g.models.length);
      if (index) await copyFile(index.path, this.indexFile(id));
      const rec: Entry = { id, name: stem, hash, hasIndex: !!index, icon: image && this.deps.iconFrom?.(image.path), pitch: 0, indexRate: index ? 0.5 : 0, rate, version, source: basename(model.origin) };
      this.records.push(rec); this.save();
      return this.view(rec);
    } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
  }

  /** The file that belongs to a model: same name, or the only one next to a single model. */
  private pick(files: Found[], stem: string, models: number): Found | undefined {
    const s = stem.toLowerCase();
    return files.find(f => basename(f.path).toLowerCase().includes(s)) ?? (models === 1 ? files[0] : undefined);
  }
}
