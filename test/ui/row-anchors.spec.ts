import {test,expect,studio,readSaved,patient} from './session';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,realpath,mkdir,writeFile,rm} from 'node:fs/promises';
const {parseDoc,pathFor,formatDoc}=require('../../core/v2/document.cjs');
const {initProject}=require('../../core/v2/import.cjs');
const {writeCorpus}=require('../../bench/corpus.cjs');
const {openSession}=require('../../core/session.cjs');

async function write(root:string,value:Record<string,unknown>){
  const doc={lore:2,body:'',...value};
  const file=join(root,pathFor(doc));
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,formatDoc(doc));
}
async function read(root:string,path:string){return parseDoc(path,await readSaved(join(root,path)))}

test('a scoped cursor opens the exact child and rejects a different parent or revoked scope',async({},info)=>{
  const root=info.outputPath('scope'),cacheDir=info.outputPath('index');
  await initProject(root,'Scoped rows');
  const project=(await read(root,'project.md')).id;
  await write(root,{id:'objects',name:'Parts',kind:'category'});
  for(const id of ['left','right','a','b','c'])await write(root,{id,name:id,kind:'entity',category:'objects',
    ...('abc'.includes(id)?{parent:'left',order:17}:{})});
  const scope={principal:'reader',epoch:1,roots:{[project]:root},operations:['read'],allowedFields:['order','parent'],
    audiences:'*',allowedDocuments:{[project]:['left','right','b','c']},allowedCategories:['objects']};
  const client=await openSession(root,()=>scope,{cacheDir});
  try{
    await client.ready();
    const locate=(id:string)=>client.query({type:'locateChild',ref:{project,id}});
    const found=await locate('b');
    expect(found).toMatchObject({parent:'left',order:17,cursor:expect.any(String)});
    const page={type:'page',parent:'left',cursor:found.cursor};
    expect((await client.query(page)).items.map((row:any)=>row.ref.id)).toEqual(['b','c']);
    await expect(locate('a')).rejects.toMatchObject({code:'NOT_FOUND'});
    await expect(client.query({...page,parent:'right'})).rejects.toMatchObject({code:'CURSOR_EXPIRED'});
    scope.epoch++;
    scope.allowedDocuments[project]=['b','c'];
    await expect(locate('b')).rejects.toMatchObject({code:'NOT_FOUND'});
    await expect(client.query(page)).rejects.toMatchObject({code:'CURSOR_EXPIRED'});
  }finally{await client.close()}
});

test('row 4999 in a 5000-child container',async({},info)=>{
  // Most of it is writing and reading five thousand files.
  test.setTimeout(360000);
  const dir=await realpath(await mkdtemp(join(tmpdir(),'lore-rows-')));
  const root=join(dir,'project');
  try{
    await mkdir(root);
    await writeCorpus(root,'M');
    const doc=await read(root,'project.md');
    const parent='ent-1',targetId='ent-5000',ref={project:doc.id,id:targetId};
    const second='ent-5002';
    const item=(id:string)=>'categories/column/objects/'+id+'.md';
    const published=()=>read(root,item(targetId)).catch(error=>{if(error.code!=='ENOENT')throw error;return {}});
    const extra=async(id:string,patch:Record<string,unknown>)=>{
      const path='categories/group-'+(2+(Number(id.slice(4))%28)+1)+'/objects/'+id+'.md';
      await write(root,{...await read(root,path),...patch});
    };
    await extra(second,{name:'Second container',order:-1});
    await extra('ent-5003',{parent:second,order:1,relations:[{type:'related',id:'fk',target:ref,weight:5}]});
    const container=(id:string,x:number)=>({id,ref:{project:doc.id,id},renderer:'table',x,y:-85});
    await write(root,{...doc,graph:{view:{mode:'graph',layout:'manual'},placements:[container(parent,-175),container(second,175)]}});
    const fixture={edgeTarget:async()=>(await read(root,'categories/group-22/objects/ent-5003.md')).relations[0].target};
    const original=await fixture.edgeTarget();
    expect(original).toEqual(ref);
    const ui=await studio({host:info.project.name as 'browser'|'electron',root});
    try{
      const {page}=ui;
      page.setDefaultTimeout(patient(7500));
      const panel=page.locator('[data-row-parent="'+parent+'"]');
      const rows=panel.locator('[data-row-id]');
      const button=(name:string)=>page.getByRole('button',{name,exact:true});
      await expect(rows).toHaveCount(50,{timeout:90000});
      expect(await rows.count()).toBeLessThanOrEqual(50);
      const port=page.locator('[data-edge-id="fk"]');
      const fold=(id:string)=>page.locator('[data-row-parent="'+id+'"] .lr-fold').getByRole('button',{name:/^(Collapse|Expand) rows/});
      await expect(port).toHaveAttribute('data-target-slot','bottom');
      await panel.locator('[data-row-scroll]').evaluate(node=>{node.scrollTop=320});
      await fold('ent-1').click();
      await fold('ent-5002').click();
      await expect(port).toHaveAttribute('data-target-slot','header');
      await expect(port).toHaveAttribute('data-source-slot','header');
      await fold('ent-1').click();
      await fold('ent-5002').click();
      await panel.getByRole('button',{name:'Reverse order'}).click();
      await panel.getByLabel('Find row by name').fill(targetId);
      await panel.getByLabel('Find row by name').press('Enter');
      await expect(port).toHaveAttribute('data-target-slot','row');
      const endpoint=panel.locator('[data-row-id="'+targetId+'"]');
      await expect(endpoint).toBeInViewport();
      // The line follows the row on the frame after a scroll.
      const middle=()=>endpoint.evaluate(row=>{const box=row.getBoundingClientRect();return box.y+box.height/2});
      const tip=()=>port.locator('line').evaluate(line=>{
        const matrix=line.getScreenCTM()!;
        return new DOMPoint(line.x2.baseVal.value,line.y2.baseVal.value).matrixTransform(matrix).y;
      });
      await expect.poll(async()=>Math.abs(await tip()-await middle()),{timeout:1000}).toBeLessThan(2);
      await page.locator('.la-node[data-entity="'+parent+'"]').press('Enter');
      const grid=page.getByRole('region',{name:'Children'});
      await grid.getByLabel('Find row by name').fill(targetId);
      await grid.getByLabel('Find row by name').press('Enter');
      const row=grid.locator('[data-row-id="'+targetId+'"]');
      await row.getByRole('gridcell',{name:/ · Name$/}).dblclick();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('Renamed Ω');
      await page.keyboard.press('Enter');
      await expect(grid.getByRole('button',{name:'Undo row change'})).toBeEnabled({timeout:30000});
      await expect.poll(async()=>(await published()).name,{timeout:30000}).toBe('Renamed Ω');
      await button('Open in Wiki').click();
      await grid.getByLabel('Find row by name').fill(targetId);
      await grid.getByLabel('Find row by name').press('Enter');
      await expect(row).toBeVisible();
      await expect(row).toContainText('Renamed Ω');
      await row.getByRole('gridcell',{name:/ · Name$/}).dblclick();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('Cancelled');
      await page.keyboard.press('Escape');
      await expect(row).toBeVisible();
      await expect(row).toContainText('Renamed Ω');
      const sibling=grid.locator('[data-row-id="ent-5001"]');
      await sibling.getByRole('gridcell',{name:/ · Name$/}).dblclick();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      await page.keyboard.press('Enter');
      await expect(sibling.getByRole('alert')).toContainText('required');
      await page.keyboard.press('Escape');
      await expect(sibling.getByRole('alert')).toHaveCount(0);
      expect((await read(root,item('ent-5001'))).name).toBe('Item 1');
      await row.getByRole('gridcell',{name:/ · Order$/}).dblclick();
      await page.keyboard.press('ControlOrMeta+a');await page.keyboard.type('2');
      await page.keyboard.press('Enter');
      await expect.poll(async()=>(await published()).order,{timeout:30000}).toBe(2);
      expect(await fixture.edgeTarget()).toEqual(original);
      await grid.getByRole('button',{name:'Undo row change'}).click();
      await expect.poll(async()=>(await published()).order,{timeout:30000}).toBe(4999);
      await page.reload();
      await expect(rows).toHaveCount(50,{timeout:30000});
      expect(await fixture.edgeTarget()).toEqual(original);
    }finally{await ui.close()}
  }finally{await rm(dir,{recursive:true,force:true})}
});

test('a named typed view preserves bindings, disambiguates pasted references and rolls back the full batch',async({fixture:{page,root,markdownFiles}},info)=>{
  const attributes=[{key:'role',type:'text',name:'Role'},{key:'born',type:'text',name:'Birth'},
    {key:'skill',type:'integer',name:'Skill'},{key:'friend',type:'reference',name:'Friend',target:'cast'}];
  await write(root,{kind:'category',id:'cast',name:'Cast',attributes});
  await write(root,{kind:'entity',category:'cast',id:'crew',name:'Crew'});
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const click=async(name:string)=>button(name).click({timeout:patient(4500)});
  await click('Crew');
  await click('Open in Wiki');
  await click('New table view');
  await page.getByLabel('View name').fill('Roster');
  await page.getByRole('combobox',{name:'Source',exact:true}).click();
  await page.getByRole('option',{name:'Children',exact:true}).click();
  await page.getByRole('combobox',{name:'Row category',exact:true}).click();
  await page.getByRole('option',{name:'Cast',exact:true}).click();
  await page.getByLabel('Header for Birth').fill('Date of birth');
  await page.getByLabel('Editor for Birth').selectOption('date');
  await click('Move Skill up');
  await click('Save view');
  await click('Paste rows');
  const area=page.getByLabel('Pasted rows');
  await area.fill('Name\tRole\tSkill\tDate of birth\tFriend\nJane\tPilot\t8\t2001-01-02\tJohn\nJohn\tCaptain\t9\t1999-02-02\tJane\nJohn\tDoctor\t1');
  await click('Import 3 rows');
  await expect(page.getByRole('alert')).toContainText('unique name');
  await expect(area).toHaveValue(/Doctor/);
  const entities=async()=>Promise.all((await markdownFiles()).filter(p=>p.includes('/objects/')).map(p=>read(root,p)));
  expect(await entities()).toHaveLength(1);
  await area.fill('Role\tSkill\tName\tDate of birth\tFriend\nPilot\t8\tJane\t2001-01-02\tJohn\nCaptain\t9\tJohn\t1999-02-02\tJane');
  await click('Import 2 rows');
  await expect.poll(async()=>(await entities()).length).toBe(3);
  const records=await entities();
  const jane=records.find(doc=>doc.name==='Jane'),john=records.find(doc=>doc.name==='John');
  expect(jane).toMatchObject({parent:'crew',attributes:{skill:8,role:'Pilot',born:'2001-01-02',friend:{id:john.id}}});
  expect(john.attributes.friend.id).toBe(jane.id);
  // The index is read again right after a save. A step back that meets that moment waits for it.
  let refused=0;
  await page.route('**/api/v2/preview',route=>refused++<3?route.fulfill({status:409,json:{error:'INDEX_PENDING'}}):route.continue());
  await click('Undo row change');
  await expect.poll(async()=>(await entities()).length).toBe(1);
  // The desktop app does not save over the network, so nothing is refused there.
  if(info.project.name==='browser')expect(refused).toBe(4);
  await page.unroute('**/api/v2/preview');
  await page.reload();
  await click('Crew');
  await click('Open in Wiki');
  await expect(page.getByRole('heading',{name:'Roster'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Children'}).getByRole('columnheader')).toHaveText(['Name','Role','Skill','Date of birth','Friend','']);
});

test('declarative editors support searchable custom types, key badges, FK navigation and safe deletion',async({fixture:{page,root}})=>{
  page.setDefaultTimeout(patient(5500));
  const doc=await read(root,'project.md');
  const attributes=[{key:'syntax',name:'Format',type:'text'},{key:'unique',name:'Key',type:'boolean'},
    {key:'points',name:'Target',type:'reference',target:'parts'}];
  await write(root,{kind:'category',id:'parts',name:'Parts',attributes});
  await write(root,{kind:'entity',id:'anchor',category:'parts',name:'Anchor'});
  await write(root,{kind:'entity',id:'slot',category:'parts',parent:'anchor',name:'Slot',attributes:{
    syntax:'INTEGER',unique:true,points:{project:doc.id,id:'anchor'}}});
  const rule={category:'parts',children:'rows',columns:[{key:'name',label:'Name',type:'text'},
    {key:'syntax',label:'Format',type:'sql'},{key:'unique',label:'Key',type:'key'},{key:'points',label:'Target',type:'reference'}]};
  await write(root,{...doc,graph:{view:{mode:'graph',layout:'force',rules:[rule]},
    placements:[{id:'p',ref:{project:doc.id,id:'slot'},renderer:'card'}]}});
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await page.locator('.la-node[data-entity=anchor]').click();
  const type=page.getByRole('combobox',{name:'Type for Slot'});
  const format=page.getByRole('gridcell',{name:'Slot · Format',exact:true});
  // One click only marks the cell.
  await format.click();
  await expect(format).toBeFocused();
  await expect(type).toHaveCount(0);
  await format.dblclick();
  await expect(type).toBeFocused();
  await expect(page.getByRole('listbox',{name:'SQL types'}).getByRole('option')).toHaveCount(31);
  await type.fill('numeric(12, 2)');
  await type.press('Enter');
  const file='categories/parts/objects/slot.md';
  await expect(button('Undo row change')).toBeEnabled();
  expect((await read(root,file)).attributes.syntax).toBe('numeric(12, 2)');
  await expect(format).toHaveText('numeric(12, 2)');
  await expect(format).toBeFocused();
  await page.keyboard.press('Enter');
  await type.fill('app.Status[]');
  await type.press('Escape');
  await expect(format).toHaveText('numeric(12, 2)');
  await expect(format).toBeFocused();
  await page.keyboard.press('Enter');
  await type.fill('app.Status[]');
  await type.press('Tab');
  await expect(format).toHaveText('app.Status[]');
  await expect(page.getByRole('gridcell',{name:'Slot · Key',exact:true})).toBeFocused();
  expect((await read(root,file)).attributes.syntax).toBe('app.Status[]');
  await button('Undo row change').click();
  await expect(format).toHaveText('numeric(12, 2)');
  await expect(page.getByText('PK',{exact:true})).toBeVisible();
  await expect(button('Open reference of Slot')).toBeVisible();
  await page.setViewportSize({width:390,height:790});
  const details=button('Details for Slot');
  if(await details.getAttribute('aria-expanded')==='false')await details.click();
  await button('Delete row Slot').click();
  await button('Delete row').click();
  await expect(type).toHaveCount(0);
  await expect(button('Undo row change')).toBeEnabled();
  expect((await read(root,'project.md')).graph.placements).toEqual([]);
  await expect(read(root,file)).rejects.toMatchObject({code:'ENOENT'});
});

test('mixed inherited fields stay bound by row ID through Tab, insertion, stale drafts and a view change',async({fixture:{page,root}})=>{
  page.setDefaultTimeout(patient(5500));
  const format={key:'syntax',name:'Format',type:'text'};
  await write(root,{kind:'category',id:'fields',name:'Fields',attributes:[format]});
  await write(root,{kind:'category',id:'extras',parent:'fields',name:'Extra fields'});
  await write(root,{kind:'entity',id:'top',name:'Owner',category:'fields'});
  const child={kind:'entity',id:'child',name:'Child',category:'extras',parent:'top',order:4,attributes:{syntax:'Child text'}};
  await write(root,{kind:'entity',id:'other',name:'Other',category:'fields',parent:'top',order:2,attributes:{syntax:'Other text'}});
  await write(root,child);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const cell=(name:string)=>page.getByRole('gridcell',{name,exact:true});
  await button('Owner').click();
  await expect(cell('Child · Format')).toHaveText('Child text');
  await expect(cell('Other · Format')).toHaveText('Other text');
  await cell('Child · Name').dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Лодка');
  await page.keyboard.press('Tab');
  await expect(cell('Лодка · Format')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cell('Лодка · Name')).toBeFocused();
  await button('Add row').click();
  await page.keyboard.type('Third');
  await page.keyboard.press('Enter');
  await expect(cell('Third · Name')).toBeVisible();
  await button('Undo row change').click();
  await expect(cell('Third · Name')).toHaveCount(0);
  await expect(cell('Лодка · Format')).toHaveText('Child text');
  await cell('Лодка · Format').dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Pending');
  const grid=page.getByRole('region',{name:'Children'});
  const input=grid.getByRole('textbox',{name:'Format'});
  await expect(input).toHaveText('Pending');
  // Reading the project again is no reason to call anything unavailable, not even for a moment.
  await page.evaluate(()=>{
    const told=new Set<string>();Object.assign(window,{told});
    new MutationObserver(()=>document.querySelectorAll('[role=alert]').forEach(node=>told.add(node.textContent??''))).observe(document.body,{subtree:true,childList:true,characterData:true});
  });
  await write(root,{...child,name:'Externally edited'});
  await expect(grid.getByRole('alert')).toContainText('project changed');
  expect(await page.evaluate(()=>[...(window as unknown as {told:Set<string>}).told].filter(text=>text.includes('unavailable')))).toEqual([]);
  await expect(input).toHaveText('Pending');
  await expect(button('Save')).toBeDisabled();
  await button('Open in Wiki').click();
  await expect(input).toHaveText('Pending');
  await button('Cancel edit').click();
  await expect(cell('Externally edited · Format')).toHaveText('Child text');
  await expect(cell('Other · Format')).toHaveText('Other text');
});

test('a related view inserts a real outgoing link, lists direct links once and excludes containment',async({fixture:{page,root}})=>{
  page.setDefaultTimeout(patient(6000));
  const project=(await read(root,'project.md')).id;
  await write(root,{kind:'category',id:'records',name:'Records'});
  await write(root,{kind:'relation',id:'knows',name:'Knows'});
  const attrs={kind:'entity',category:'records'};
  const link=(id:string,target:string)=>({id,type:'knows',weight:3,target:{project,id:target}});
  const columns=[{key:'name',label:'Name',type:'text'}];
  const tableViews=[{id:'people',name:'Contacts',category:'records',source:'related',relation:'knows',columns}];
  await write(root,{...attrs,id:'top',name:'Owner',tableViews,relations:[link('a','other'),link('b','other')]});
  await write(root,{...attrs,id:'other',name:'Other',relations:[link('a','top')]});
  await write(root,{...attrs,id:'child',name:'Child',parent:'top'});
  await page.getByRole('button',{name:'Owner',exact:true}).click();
  const grid=page.getByRole('grid',{name:'Contacts'});
  await expect(grid.locator('[data-row-id]')).toHaveCount(1);
  await expect(grid).toContainText('Other');
  await page.getByRole('button',{name:'Add row'}).click();
  await page.keyboard.type('Alice');
  await page.keyboard.press('Enter');
  await expect(grid).toContainText('Alice');
  await expect.poll(async()=>(await read(root,'categories/records/objects/top.md').catch(()=>undefined))?.relations?.length).toBe(3);
  const original=await read(root,'categories/records/objects/top.md');
  expect(original.relations).toHaveLength(3);
  const target=original.relations[2].target;
  expect(target.project).toBe(project);
  expect((await read(root,'categories/records/objects/'+target.id+'.md')).name).toBe('Alice');
  await page.getByRole('button',{name:'Undo row change'}).click();
  await expect(grid).not.toContainText('Alice');
  await expect(grid).toContainText('Other');
  // The screen lets go of the record first, the files follow.
  await expect.poll(async()=>(await read(root,'categories/records/objects/top.md')).relations).toHaveLength(2);
  await expect.poll(()=>read(root,'categories/records/objects/'+target.id+'.md').then(()=>true,()=>false)).toBe(false);
});

test('a relation column retargets exactly one edge, keeps metadata, and links to the original wiki after undo',async({fixture:{page,root}})=>{
  page.setDefaultTimeout(patient(6000));
  const project=(await read(root,'project.md')).id;
  await write(root,{kind:'category',id:'records',name:'Records'});
  await write(root,{kind:'relation',id:'links',name:'Linked to',attributes:[{key:'memo',name:'Memo',type:'text'}]});
  const attrs={kind:'entity',category:'records'};
  const edge={id:'fk',type:'links',weight:5,target:{project,id:'one'},attributes:{memo:'Keep me'}};
  const columns=[{key:'name',label:'Name',type:'text'},{key:'links',label:'Destination',type:'relation'}];
  const tableViews=[{id:'children',name:'Ports',category:'records',source:'children',columns}];
  await write(root,{...attrs,id:'top',name:'Owner',tableViews});
  await write(root,{...attrs,id:'one',name:'First'});
  await write(root,{...attrs,id:'two',name:'Second'});
  await write(root,{...attrs,id:'child',name:'Child',parent:'top',relations:[edge]});
  const path='categories/records/objects/child.md';
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Owner').click();
  const target=page.getByRole('gridcell',{name:'Child · Destination',exact:true});
  await expect(target).toContainText('First');
  await target.dblclick();
  await page.getByRole('option',{name:'Second',exact:true}).click();
  await expect(target).toContainText('Second');
  expect((await read(root,path)).relations).toEqual([{...edge,target:{project,id:'two'}}]);
  await button('Undo row change').click();
  await expect(target).toContainText('First');
  expect((await read(root,path)).relations).toEqual([edge]);
  await page.getByRole('gridcell',{name:'Child · Destination'}).or(page.getByRole('row',{name:/Child/})).first().hover();
  await button('Open Destination of Child').click();
  await expect(page.getByRole('article').getByRole('heading',{name:'First'})).toBeVisible();
});

test('a pending paste can be recovered from Drafts after navigating away',async({fixture:{page,root}})=>{
  page.setDefaultTimeout(patient(5000));
  await write(root,{kind:'category',id:'parts',name:'Parts'});
  await write(root,{kind:'entity',id:'owner',name:'Owner',category:'parts'});
  await write(root,{kind:'entity',id:'part',name:'Part',category:'parts',parent:'owner'});
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Owner').click();
  await button('Paste rows').click();
  await page.getByLabel('Pasted rows').fill('New part');
  await button('Close inspector').click();
  await button('Drafts').click();
  await page.getByRole('menuitem',{name:/Table/}).click();
  await expect(page.getByLabel('Pasted rows')).toHaveValue('New part');
  await button('Cancel paste').click();
  await expect(button('Drafts')).toHaveCount(0);
});
