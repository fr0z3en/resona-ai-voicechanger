import { build } from 'esbuild';
import { readdirSync } from 'node:fs';

const entries = readdirSync('tools').filter(f => f.endsWith('.ts')).map(f => `tools/${f}`);
await build({ entryPoints: entries, outdir: 'dist-tools', bundle: true, platform: 'node', format: 'cjs',
  target: 'node24', external: ['onnxruntime-node'], logLevel: 'warning' });
