import {test,expect,patient,type studio,openRecords,readSaved} from './session';
import {join,dirname} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
const {parseDoc,pathFor,formatDoc}=require('../../core/v2/document.cjs');

type Studio=Awaited<ReturnType<typeof studio>>;

async function prepare({page,root}:Studio,typed=true){
  page.setDefaultTimeout(patient(6000));
  const columns=[{key:'name',label:'Name',type:'text'},{key:'syntax',label:'Format',type:'sql'},
    {key:'order',label:'Order',type:'number'}];
  const tableViews=typed?[{id:'inventory',name:'Inventory',source:'children',category:'parts',columns}]:[];
  for(const value of [
    {kind:'category',id:'parts',name:'Parts',attributes:[{key:'syntax',name:'Format',type:'text'}]},
    {kind:'category',id:'tools',name:'Tools',attributes:[{key:'other',name:'Format',type:'text'}]},
    {kind:'entity',id:'owner',name:'Owner',category:'parts',tableViews,order:0},
    {kind:'entity',id:'tool',name:'Tool',category:'tools',parent:'owner',order:3},
    {kind:'entity',id:'part',name:'Part',category:'parts',parent:'owner',order:2,attributes:{syntax:'BIGINT'}}
  ]){
    const doc={lore:2,body:'',...value},path=join(root,pathFor(doc));
    await mkdir(dirname(path),{recursive:true});
    await writeFile(path,formatDoc(doc));
  }
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Owner').click();
  const grid=page.getByRole('region',{name:'Children'});
  await expect(grid.getByRole('gridcell',{name:'Part · Name'})).toBeVisible();
  return {button,grid};
}
async function read(root:string,path:string){return parseDoc(path,await readSaved(join(root,path)))}

// Hold the preview boundary so keyboard events reach the live editor during a real save.
async function holdPreview({app,page}:Studio){
  if(app){
    await app.evaluate(({app})=>{
      const load=process.getBuiltinModule('node:module').createRequire(app.getAppPath()+'/package.json');
      const session=load('./core/session.cjs'),dispatch=session.dispatch;
      session.dispatch=async(binding:unknown,op:string,...args:unknown[])=>{
        if(op==='preview'){
          session.dispatch=dispatch;
          await new Promise(resolve=>{(globalThis as any).resumePreview=resolve});
        }
        return dispatch(binding,op,...args);
      };
    });
    return {
      wait:()=>expect.poll(()=>app.evaluate(()=>!!(globalThis as any).resumePreview)).toBe(true),
      release:()=>app.evaluate(()=>(globalThis as any).resumePreview?.())
    };
  }
  const gate=Promise.withResolvers<void>();
  let waiting=false;
  await page.route('**/api/v2/preview',async route=>{
    waiting=true;
    await gate.promise;
    await route.fallback();
  },{times:1});
  return {wait:()=>expect.poll(()=>waiting).toBe(true),release:gate.resolve};
}

test('a double click on another cell saves the typed name first, then opens that cell',async({fixture})=>{
  const {root}=fixture,{grid}=await prepare(fixture);
  await grid.getByRole('gridcell',{name:'Part · Name'}).dblclick();
  await grid.getByRole('textbox',{name:'Name',exact:true}).fill('Rename Ω');
  await grid.getByRole('gridcell',{name:/ · (Format|Type|Syntax)$/}).dblclick();
  await expect(grid.getByRole('combobox',{name:'Type for Rename Ω'})).toBeFocused();
  const saved=(await read(root,'categories/parts/objects/part.md'));
  expect([saved.name,saved.attributes.syntax]).toEqual(['Rename Ω','BIGINT']);
});

test('cells stay closed while pasted rows wait for a decision',async({fixture})=>{
  const {page,root}=fixture,{grid,button}=await prepare(fixture);
  await button('Paste rows').click();
  await page.getByLabel('Pasted rows').fill('New row');
  await grid.getByRole('gridcell',{name:/ · (Format|Type|Syntax)$/}).dblclick();
  await expect(grid.getByRole('combobox',{name:'Type for Part'})).toHaveCount(0);
  await expect(page.getByLabel('Pasted rows')).toHaveValue('New row');
  expect((await read(root,'categories/parts/objects/part.md')).attributes.syntax).toBe('BIGINT');
});

test('an in-flight name save rejects typing and Escape until its receipt arrives',async({fixture})=>{
  const {page,root}=fixture;
  const {grid,button}=await prepare(fixture);
  await grid.getByRole('gridcell',{name:'Part · Name'}).dblclick();
  const name=grid.getByRole('textbox',{name:'Name',exact:true});
  await name.fill('Renamed Ω');
  const gate=await holdPreview(fixture);
  try{
    await name.press('Enter');
    await gate.wait();
    await expect(button('Save')).toBeDisabled();
    await page.keyboard.type(' extra');
    const cell=grid.getByRole('gridcell').filter({hasText:'Renamed Ω'});
    await expect.soft(cell).toHaveText('Renamed Ω',{timeout:400});
    await page.keyboard.press('Escape');
    await expect(cell).toHaveText('Renamed Ω');
  }finally{await gate.release()}
  await expect(button('Undo row change')).toBeEnabled();
  expect((await read(root,'categories/parts/objects/part.md')).name).toBe('Renamed Ω');
  await expect(button('Drafts')).toHaveCount(0);
});

test('manual paste headers, field IDs and target category survive reopening from Drafts',async({fixture})=>{
  const {page,root,markdownFiles}=fixture;
  const {grid,button}=await prepare(fixture,false);
  await expect(grid.getByRole('gridcell',{name:'Part · Format'})).toHaveText('BIGINT');
  await button('Paste rows').click();
  const text='SQL\tTitle\nINTEGER\tNew Ω';
  const rows=page.getByLabel('Pasted rows');
  await rows.fill(text);
  const header=page.getByRole('checkbox',{name:'First row contains headers'});
  await header.check();
  const mapping=(index:number)=>page.getByRole('combobox',{name:'Map column '+index});
  for(const [i,label] of ['Format','Name'].entries()){
    await mapping(i+1).click();
    await page.getByRole('option',{name:label,exact:true}).click();
  }
  const verify=async()=>{
    await expect(rows).toHaveValue(text);
    await expect(header).toBeChecked();
    await expect(mapping(1)).toHaveText('Format');
    await expect(mapping(2)).toHaveText('Name');
  };
  await verify();
  await button('Close inspector').click();
  await button('Drafts').click();
  await page.getByRole('menuitem',{name:/Table/}).click();
  await verify();
  const gate=await holdPreview(fixture);
  try{
    await button('Import 1 row').click();
    await gate.wait();
    await expect(header).toBeDisabled();
    await expect(mapping(1)).toBeDisabled();
    await expect(rows).not.toBeEditable();
  }finally{await gate.release()}
  await expect(button('Undo row change')).toBeEnabled();
  const imported=(await markdownFiles()).filter(p=>p.includes('/objects/ent-'));
  expect(imported).toHaveLength(1);
  expect(await read(root,imported[0])).toMatchObject({category:'parts',parent:'owner',name:'New Ω',attributes:{syntax:'INTEGER'}});
});

test('an unavailable paste binding requires an explicit remap',async({fixture})=>{
  const {page}=fixture;
  const {button}=await prepare(fixture);
  await openRecords(page);
  const table=page.getByRole('region',{name:'Table',exact:true});
  await table.getByRole('button',{name:/^Parts/}).first().click();
  await table.getByRole('button',{name:'More table actions'}).click();
  await page.getByRole('menuitem',{name:'Paste rows'}).click();
  await table.getByLabel('Pasted rows').fill('New part\tFLOAT');
  const mapped=table.getByRole('combobox',{name:'Map column 2'});
  await expect(mapped).toHaveText('Format');
  await table.getByRole('button',{name:'Columns',exact:true}).click();
  await page.getByRole('checkbox',{name:'Format',exact:true}).click();
  await page.keyboard.press('Escape');
  await expect(table.getByRole('alert')).toContainText('Remap');
  const submit=table.getByRole('button',{name:'Import 1 row'});
  await expect(submit).toBeDisabled();
  await mapped.click();
  await page.getByRole('option',{name:'Skip',exact:true}).click();
  await expect(submit).toBeEnabled();
});
