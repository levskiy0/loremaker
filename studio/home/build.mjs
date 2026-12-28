import { build } from 'esbuild';

const entries = [
  ['home','studio/home/main.tsx','LoreHome'],
  ['editor','studio/editor/main.ts','LoreEditor']
];
for (const [name,entry,globalName] of entries) await build({
  entryPoints: [entry],
  outfile: `prototype/build/${name}.js`,
  globalName,
  bundle: true,
  jsx: 'automatic',
  format: 'iife',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info'
});
