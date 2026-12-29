const { resolve } = require('node:path');
const react = require('@vitejs/plugin-react').default;

module.exports = {
  plugins:[react()],
  base:'./',
  build:{manifest:'manifest.json',outDir:resolve(__dirname,'dist/studio'),emptyOutDir:true},
  test:{environment:'jsdom',include:['test/ui/*.test.tsx'],css:{include:[/tokens\.css$/]}}
} satisfies import('vitest/config').ViteUserConfigExport;
