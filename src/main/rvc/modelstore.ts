import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface ModelSpec {
  id: string; file: string; title: string;
  size: number; sha256: string; // exact size and SHA-256 of the file; a download that does not match is discarded
  urls: string[];               // mirrors holding byte-identical copies, tried in order
}

/** Base models every RVC conversion needs. Both are MIT-licensed upstream (RVC / RMVPE / ContentVec) and are mirrored on Hugging Face. */
export const MODELS: ModelSpec[] = [
  {
    id: 'rmvpe', file: 'rmvpe.onnx', title: 'RMVPE (pitch)', size: 361688443,
    sha256: '5370e71ac80af8b4b7c793d27efd51fd8bf962de3a7ede0766dac0befa3660fd',
    urls: ['https://huggingface.co/ohnoitsaninja/rvc-base-onnx/resolve/main/assets/rmvpe.onnx',
      'https://huggingface.co/ozada/onnx_rvc/resolve/main/rmvpe.onnx', 'https://huggingface.co/DogManTC/test-rvc-onnx/resolve/main/rmvpe.onnx'],
  },
  {
    id: 'embedder-768', file: 'vec-768-layer-12.onnx', title: 'ContentVec 768 (features)', size: 377655729,
    sha256: 'b3886e7dff1495cda514f94f4680a7b1261e05d6929f5c764cdb17934b413c2a',
    urls: ['https://huggingface.co/ozada/onnx_rvc/resolve/main/vec-768-layer-12.onnx', 'https://huggingface.co/DogManTC/test-rvc-onnx/resolve/main/vec-768-layer-12.onnx'],
  },
];

export interface ModelStatus { id: string; title: string; size: number; present: boolean }
export interface Progress { id: string; received: number; total: number }

export class ModelStore {
  constructor(readonly dir: string, private fetchFn: typeof fetch = fetch, private specs: ModelSpec[] = MODELS) {}

  path(id: string): string {
    const s = this.specs.find(m => m.id === id); if (!s) throw new Error(`unknown model ${id}`);
    return join(this.dir, s.file);
  }

  /** "Present" means the file exists with the exact expected size; the hash is checked when downloading. */
  status(): ModelStatus[] {
    return this.specs.map(s => {
      const p = join(this.dir, s.file);
      return { id: s.id, title: s.title, size: s.size, present: existsSync(p) && statSync(p).size === s.size };
    });
  }
  missing(): ModelSpec[] { const st = this.status(); return this.specs.filter((_, i) => !st[i].present); }

  async download(spec: ModelSpec, onProgress?: (p: Progress) => void, signal?: AbortSignal): Promise<void> {
    mkdirSync(this.dir, { recursive: true });
    const finalPath = join(this.dir, spec.file), part = `${finalPath}.part`;
    let lastError: unknown = new Error('no download URL');
    for (const url of spec.urls) {
      try {
        const res = await this.fetchFn(url, { signal, redirect: 'follow' });
        if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
        const hash = createHash('sha256'); let received = 0;
        const total = Number(res.headers.get('content-length')) || spec.size;
        const meter = new Transform({ transform(chunk: Buffer, _enc, cb) { hash.update(chunk); received += chunk.length; onProgress?.({ id: spec.id, received, total }); cb(null, chunk); } });
        await pipeline(Readable.fromWeb(res.body as never), meter, createWriteStream(part), { signal });
        const digest = hash.digest('hex');
        if (received !== spec.size || digest !== spec.sha256) throw new Error(`${spec.file}: checksum mismatch (got ${digest.slice(0, 12)}…, ${received} bytes)`);
        renameSync(part, finalPath);
        return;
      } catch (e) {
        rmSync(part, { force: true });
        if (signal?.aborted) throw e;
        lastError = e; // try the next mirror
      }
    }
    throw new Error(`could not download ${spec.title}: ${(lastError as Error).message}`);
  }

  async downloadMissing(onProgress?: (p: Progress) => void, signal?: AbortSignal): Promise<void> {
    for (const spec of this.missing()) await this.download(spec, onProgress, signal);
  }
}
