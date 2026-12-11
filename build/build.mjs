import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

const common = { bundle: true, sourcemap: true, logLevel: 'info' };
mkdirSync('dist/renderer', { recursive: true });

await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.js',
    platform: 'node', format: 'cjs', target: 'node24', external: ['electron', 'onnxruntime-node'] }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/main/preload.js',
    platform: 'node', format: 'cjs', target: 'node24', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js',
    platform: 'browser', format: 'iife', target: 'chrome140' }),
  build({ ...common, entryPoints: ['src/renderer/worklet.ts'], outfile: 'dist/renderer/worklet.js',
    platform: 'browser', format: 'iife', target: 'chrome140' }),
]);
cpSync('src/renderer/index.html', 'dist/renderer/index.html');
cpSync('src/renderer/styles.css', 'dist/renderer/styles.css');
