import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface ModelSpec {
  id: string; file: string; title: string;
  size: number; sha256: string; // exact size and SHA-256 of the file; a download that does not match is discarded
  urls: string[];               // mirrors holding byte-identical copies, tried in order
  optional?: boolean;           // only needed for some voices (RVC v1); not offered until one is used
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
  {
    id: 'embedder-256', file: 'vec-256-layer-9.onnx', title: 'ContentVec 256 (features for v1 voices)', size: 293348935, optional: true,
    sha256: '61d0d0598803f74d5a4bcba65ca367571889accc0e86196f0982e8e455d56393',
    urls: ['https://huggingface.co/ozada/onnx_rvc/resolve/main/vec-256-layer-9.onnx', 'https://huggingface.co/Huxleyy/rvc_onnx_version/resolve/main/baseline/vec-256-layer-9.onnx'],
  },
];

export interface ModelStatus { id: string; title: string; size: number; present: boolean; optional: boolean }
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
      return { id: s.id, title: s.title, size: s.size, optional: !!s.optional, present: existsSync(p) && statSync(p).size === s.size };
    });
  }
  /** Specs that are absent. Without ids, only the ones every voice needs (not the optional ones). */
  missing(ids?: string[]): ModelSpec[] { const st = this.status(); return this.specs.filter((s, i) => !st[i].present && (ids ? ids.includes(s.id) : !s.optional)); }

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

  async downloadMissing(onProgress?: (p: Progress) => void, signal?: AbortSignal, ids?: string[]): Promise<void> {
    for (const spec of this.missing(ids)) await this.download(spec, onProgress, signal);
  }
}
