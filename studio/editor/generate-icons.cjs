// Run with node studio/editor/generate-icons.cjs after changing Lore.symbolGroups.
// Keep the local sprite in index.html so opening an offline project needs no build or asset request.
const fs=require('node:fs');
const path=require('node:path');
const {createElement}=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const lucide=require('lucide-react');
const brands=new Map(Object.values(require('simple-icons')).map(icon=>[icon.slug,icon]));
const Lore=require('../../prototype/lore.js');
const file=path.join(__dirname,'../../prototype/index.html');
const start='<!-- Begin generated node icons -->',end='<!-- End generated node icons -->';
const original=fs.readFileSync(file,'utf8');
const base=original.replace(new RegExp('    '+start+'[\\s\\S]*?'+end+'\\n'),'');
const symbols=Lore.symbols.filter(id=>!base.includes('id="i-'+id+'"')).map(id=>{
  const brand=Lore.symbolGroups.Technologies.includes(id) && brands.get(id);
  const name=id.split('-').map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join('');
  const body=brand ? '<path fill="currentColor" stroke="none" d="'+brand.path+'"/>' :
    renderToStaticMarkup(createElement(lucide[name])).replace(/^<svg[^>]*>|<\/svg>$/g,'');
  return '    <symbol id="i-'+id+'" viewBox="0 0 24 24">'+body+'</symbol>';
});
const license=fs.readFileSync(path.join(__dirname,'../../node_modules/lucide-react/LICENSE'),'utf8').trim();
const sprite=['    '+start,'    <!-- Simple Icons (CC0). Lucide license follows.',license,'    -->',...symbols,'    '+end].join('\n');
const html=base.replace('  </svg>',()=>sprite+'\n  </svg>');
if (html===base) throw Error('Missing SVG definitions');
if (html!==original) fs.writeFileSync(file,html);
