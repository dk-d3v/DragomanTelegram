import { cpSync } from 'node:fs';
import { build } from 'esbuild';

// dist/host is not emptied: install.ps1 keeps the launcher and the host manifest there.
const common = { bundle: true, logLevel: 'info', charset: 'utf8' };
await Promise.all([
  build({ ...common, entryPoints: ['extension/src/background.ts', 'extension/src/content.ts', 'extension/src/options.ts'], outdir: 'dist/extension', format: 'iife', target: 'chrome130' }),
  build({ ...common, entryPoints: { host: 'host/main.ts' }, outdir: 'dist/host', outExtension: { '.js': '.mjs' }, platform: 'node', format: 'esm', target: 'node22' }),
]);
cpSync('extension/static', 'dist/extension', { recursive: true });
