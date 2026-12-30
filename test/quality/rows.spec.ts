import {test,expect,studio} from '../ui/session';
import {join,dirname,resolve} from 'node:path';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
const {parseDoc,pathFor,formatDoc}=require('../../core/v2/document.cjs');
const {initProject}=require('../../core/v2/import.cjs');
const {PNG}=require('pngjs');
test('row grid baseline and neighbors',async({},info)=>{
  test.setTimeout(75000);
  const root=info.outputPath('rows'),project='grid-check';
  process.env.LORE_STATE_DIR=info.outputPath('state');
  await initProject(root,'Test project');
  const initial=parseDoc('project.md',await readFile(join(root,'project.md')));
  const columns=[{key:'name',label:'Name',type:'text'},{key:'syntax',label:'Format',type:'sql'},{key:'order',label:'Order',type:'number'}];
  const tableViews=[{id:'grid',name:'Inventory',source:'children',category:'parts',columns}];
  const placement=(id:string,x:number)=>({id,ref:{project,id},renderer:'card',x,y:-70});
  for(const value of [
    {...initial,id:project,graph:{view:{mode:'graph',layout:'manual'},placements:[placement('owner',-280),placement('part',-30)]}},
    {kind:'category',id:'parts',name:'Parts',attributes:[{key:'syntax',type:'text',name:'Format'}]},
    {kind:'entity',id:'owner',name:'Owner',category:'parts',tableViews,body:'An article about the collection.'},
    {kind:'entity',id:'part',name:'Part',category:'parts',order:1,parent:'owner',attributes:{syntax:'BIGINT'},body:'A row with a type.'}
  ]){
    const doc={lore:2,body:'',...value};
    const path=join(root,pathFor(doc));
    await mkdir(dirname(path),{recursive:true});await writeFile(path,formatDoc(doc));
  }
  const host=info.project.name as 'browser'|'electron';
  const ui=await studio({root,host});
  try{
    const {page}=ui;
    page.setDefaultTimeout(6500);
    const path=info.outputPath('actual');
    await mkdir(path,{recursive:true});
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    const shot=async(name:string)=>{
      await page.mouse.move(2,2);
      await page.evaluate(()=>document.fonts.ready);
      const capture=()=>page.screenshot({animations:'disabled',scale:'css'});
      let last=await capture();
      await expect.poll(async()=>{const next=await capture();const stable=next.equals(last);last=next;return stable;}).toBeTruthy();
      const file=name+'.png';
      await writeFile(join(path,file),last);
      const reviewed=resolve('test/quality/baselines/rows-darwin-arm64-chrome-159',host,file);
      if(process.env.SCREENS==='update'){await writeFile(reviewed,last);return}
      const image=PNG.sync.read(last);
      const before=PNG.sync.read(await readFile(reviewed));
      expect([image.width,image.height]).toEqual([before.width,before.height]);
      let differing=0;
      for(let i=0;i<image.data.length;i+=4){
        // A corner drawn a shade lighter is not a change anyone can see.
        if([0,1,2].some(c=>Math.abs(image.data[i+c]-before.data[i+c])>48))differing++;
      }
      console.log(host,file,image.width,image.height,differing);
      expect.soft(differing,file).toBeLessThanOrEqual(40);
    };
    await page.setViewportSize({width:1440,height:900});
    await page.locator('.la-node[data-entity=owner]').click();
    const type=page.getByRole('combobox',{name:'Type for Part'});
    await expect(type).toHaveValue('BIGINT');
    await shot('panel');
    await page.getByRole('gridcell',{name:'Part · Name'}).click();
    await page.getByRole('textbox',{name:'Name',exact:true}).fill('Draft');
    await shot('edit');
    await button('Cancel edit').click();
    await button('Open in Wiki').click();
    await expect(page.getByRole('article')).toContainText('An article about the collection.');
    await expect(type).toHaveValue('BIGINT');
    await shot('article');
    await button('Paste rows').click();
    await page.getByLabel('Pasted rows').fill('Name\tFormat\nWeight\tINTEGER');
    await expect(page.getByRole('combobox',{name:'Map column 2'})).toContainText('Format');
    await shot('paste');
    await button('Cancel paste').click();
    await page.setViewportSize({width:390,height:790});
    await expect(type).toHaveValue('BIGINT');
    await shot('narrow');
    await page.setViewportSize({width:1440,height:900});
    await button('Table').click();
    await button('Expand Owner').first().click();
    await expect(page.locator('.la-table')).toContainText('BIGINT');
    await shot('table');
  }finally{await ui.close()}
});
