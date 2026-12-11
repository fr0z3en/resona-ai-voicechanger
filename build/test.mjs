import { build } from 'esbuild';
import { readdirSync, rmSync } from 'node:fs';

rmSync('dist-test', { recursive: true, force: true });
const entries = readdirSync('tests').filter(f => f.endsWith('.test.ts')).map(f => `tests/${f}`);
await build({ entryPoints: entries, outdir: 'dist-test', bundle: true, platform: 'node', format: 'cjs',
  target: 'node24', external: ['onnxruntime-node'], logLevel: 'warning' });
