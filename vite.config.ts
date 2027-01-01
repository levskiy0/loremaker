const { resolve } = require('node:path');
const react = require('@vitejs/plugin-react').default;

module.exports = {
  // Reuse the checked-in, licensed offline symbol sprite. No project
  // document participates in this build-time HTML transformation.
  define:{__LORE_SYMBOLS__:JSON.stringify(require('./prototype/lore.js').symbolGroups)},
  plugins:[react(),{name:'lore-offline-symbols',transformIndexHtml(html:string){
    const source=require('node:fs').readFileSync(resolve(__dirname,'prototype/index.html'),'utf8');
    return html.replace('<body>','<body>'+source.slice(source.indexOf('<svg'),source.indexOf('</svg>')+6));
  }}],
  base:'./',
  build:{manifest:'manifest.json',outDir:resolve(__dirname,'dist/studio'),emptyOutDir:true},
  test:{environment:'jsdom',testTimeout:20000,setupFiles:['test/ui/dom.ts'],include:['test/ui/*.test.{ts,tsx}'],css:{include:[/tokens\.css$/]}}
} satisfies import('vitest/config').ViteUserConfigExport;
