import { build } from 'esbuild';

await build({
  entryPoints: ['studio/home/main.tsx'],
  outfile: 'prototype/build/home.js',
  globalName: 'LoreHome',
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info'
});
