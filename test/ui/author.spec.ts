import {test,expect,find,openRecords,rename,studio,stored,openSchema,readSaved} from './session';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import type {Page} from 'playwright/test';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

function controls(page:Page) {
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const click=(name:string)=>button(name).click();
  const input=(name:string)=>page.getByLabel(name,{exact:true});
  const choose=async(label:string,name:string)=>{
    await page.getByRole('combobox',{name:label,exact:true}).click();
    await page.getByRole('option',{name,exact:true}).click();
  };
  return {button,click,input,choose};
}
async function write(root:string,doc:Record<string,unknown>) {
  const path=pathFor(doc);
  await mkdir(join(root,path,'..'),{recursive:true});
  await writeFile(join(root,path),formatDoc(doc));
}
test('one key across three views',async({fixture:studio})=>{
  test.setTimeout(150000);
  const {page,root}=studio;
  const {button,click,input,choose}=controls(page);
  const docs=async()=>Promise.all((await studio.markdownFiles()).map(async path=>parseDoc(path,await readSaved(join(root,path)))));
  const entities=async()=>(await docs()).filter(doc=>doc.kind==='entity');
  const fixture={
    entityCount:async()=>(await entities()).length,
    linkCount:async()=>(await entities()).reduce((n,doc)=>n+(doc.relations?.length??0),0),
    uneditedOverride:async()=>(await entities()).find(doc=>doc.name==='Excalibur').attributes.damage
  };
  const confirm=async()=>{
    await click('Review changes');
    await click('Confirm changes');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await click('Create category');
  await input('Category name').fill('Weapons');
  await click('Add field');
  await input('Field name').fill('Damage');
  await choose('Field type','Whole number');
  await input('Default').fill('10');
  await click('Apply field');
  await confirm();
  await click('Create category');
  await input('Category name').fill('Swords');
  await choose('Parent category','Weapons');
  await expect(button('Damage from Weapons')).toBeVisible();
  await confirm();
  await openSchema(page);
  await input('Relations').check();
  await click('New relation');
  await input('Relation name').fill('Defeats');
  await click('Add field');
  await input('Field name').fill('Reason');
  await click('Apply field');
  await confirm();
  await click('Create');
  await choose('Category','Swords');
  await input('Entity name').fill('Excalibur');
  await input('Damage').fill('150');
  await click('Save');
  await expect(page.getByRole('heading',{name:'Excalibur'})).toBeVisible();
  await click('Add child');
  await choose('Category','Swords');
  await input('Entity name').fill('Needle');
  await input('Order').fill('7');
  await input('Tags').fill('rare,');
  await click('Add relation');
  await choose('Relation type','Defeats');
  await choose('Target','Excalibur');
  await page.getByRole('radio',{name:'4'}).check();
  await input('Reason').fill('Sharp');
  await click('Save');
  await expect(page.getByRole('heading',{name:'Needle'})).toBeVisible();
  expect(await fixture.entityCount()).toBe(2);
  expect(await fixture.linkCount()).toBe(1);
  const original=(await entities()).find(doc=>doc.name==='Needle');
  expect(original).toMatchObject({tags:['rare'],order:7,parent:(await entities()).find(doc=>doc.name==='Excalibur').id,
    relations:[{weight:4,attributes:{reason:'Sharp'}}]});
  expect(original.attributes?.damage).toBeUndefined();
  await expect(page.getByRole('region',{name:'Outgoing relations'})).toContainText('Weight 4');
  await click('Open in Wiki');
  const article=page.getByRole('article');
  await expect(article.getByTitle('Defined in Weapons')).toBeVisible();
  await page.evaluate(()=>{(window as any).scriptExecutions=0});
  await article.getByRole('button',{name:'Article',exact:true}).click();
  const source='# History\n<script>window.scriptExecutions++</script>\n<img src=x onerror="window.scriptExecutions++">';
  await click('Source');
  await page.getByRole('textbox',{name:'Article'}).fill(source);
  await page.keyboard.press('ControlOrMeta+Enter');
  await click('Source');
  await click('Edit Damage');
  await input('Damage').fill('120');
  await page.keyboard.press('Enter');
  await expect(article.getByRole('heading',{name:'History',exact:true})).toBeVisible();
  await expect(article).toContainText('<script>');
  await expect(article.locator('script,img[src=x]')).toHaveCount(0);
  const scriptExecutions=await page.evaluate(()=>(window as any).scriptExecutions);
  expect(scriptExecutions).toBe(0);
  // Folders wait for their names: a nameless one would move under the pointer.
  await page.evaluate(()=>{(window as any).nameless=0;new MutationObserver(()=>{if(document.querySelector('.lr-folder [aria-label^="Untitled"]'))(window as any).nameless++}).observe(document.body,{subtree:true,childList:true,attributes:true})});
  await openRecords(page);
  await click('Expand Excalibur');
  expect(await page.evaluate(()=>(window as any).nameless)).toBe(0);
  const cell=page.getByRole('gridcell',{name:'Needle · Damage'});
  await expect(cell).toContainText('120');
  await cell.press('Enter');
  await input('Damage').fill('125');
  await page.keyboard.press('Enter');
  await expect(cell).toContainText('125');
  await expect.poll(async()=>(await entities()).find(doc=>doc.id===original.id)?.attributes).toEqual({damage:125});
  const updated=(await entities()).find(doc=>doc.id===original.id);
  expect(updated).toEqual({...original,attributes:{damage:125},body:source});
  // Someone else changes the same name while it is being typed.
  // The save before it is over: one that is overtaken halfway is refused and keeps its cell open.
  await expect.poll(()=>existsSync(join(root,'.lore-write.lock'))).toBe(false);
  await click('Graph');
  await find(page,'Needle');
  await page.locator('.li-inspector h2 .ld-text').click();
  const draft=input('Entity name');
  await draft.fill('Unsaved');
  await write(root,{...updated,name:'From disk'});
  await expect(page.locator('.la-canvas').getByRole('button',{name:'From disk'})).toBeVisible();
  await expect(draft).toHaveText('Unsaved');
  await draft.press('Enter');
  await expect(page.getByRole('alert')).toContainText('changed somewhere else');
  await expect(draft).toHaveText('Unsaved');
  expect((await entities()).find(doc=>doc.id===original.id).name).toBe('From disk');
  await draft.press('Escape');
  await click('Open in Wiki');
  await expect(article.getByRole('heading',{name:'From disk'})).toBeVisible();
  const weapons=(await docs()).find(doc=>doc.name==='Weapons');
  const damage={name:'Damage',key:'damage',type:'text',default:'Light'};
  await write(root,{...weapons,attributes:[damage]});
  await expect(article).toContainText('Needs review');
  await expect(article).toContainText('125');
  await click('Change Damage');
  await input('Damage').fill('Heavy');
  await click('Done');
  await expect(article).toContainText('Heavy');
  await write(root,{...weapons,attributes:[{...damage,type:'boolean',default:false}]});
  await expect(article).toContainText('Needs review');
  await click('Reset Damage');
  await expect(article).not.toContainText('Needs review');
  await expect(article.getByRole('checkbox',{name:'Damage'})).not.toBeChecked();
  await expect.poll(async()=>{const doc=(await entities()).find(doc=>doc.id===original.id);return doc?doc.attributes?.damage:'not read'}).toBeUndefined();
  expect(await fixture.uneditedOverride()).toBe(150);
});

test('graph actions, inherited shape, local art, pending drafts, and deletion',async({fixture:{page,root}})=>{
  const {button,click,input}=controls(page);
  await write(root,{lore:2,kind:'category',id:'people',name:'People',shape:'diamond',body:''});
  await write(root,{lore:2,kind:'category',id:'cast',name:'Cast',parent:'people',body:''});
  await write(root,{lore:2,kind:'entity',category:'cast',id:'alex',name:'Alex',body:''});
  const node=page.locator('.la-canvas').getByRole('button',{name:'Alex',exact:true});
  await expect(node).toHaveAttribute('data-shape','diamond');
  await node.press('Shift+F10');
  await expect(page.getByRole('menuitem',{name:'Rename'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(node).toBeFocused();
  await node.click({button:'right'});
  await page.getByRole('menuitem',{name:'Rename'}).click();
  await expect(input('Entity name')).toBeFocused();
  await page.keyboard.press('Escape');
  await click('Change image');
  await click('Art');
  await click('Compass');
  // The picker is only about the picture: the name and portrait stand right above it.
  const picker=page.getByRole('group',{name:'Picture',exact:true});
  await expect(picker).not.toContainText('Alex');
  await expect(picker.getByRole('group',{name:'Node shape'})).toHaveCount(0);
  await expect(page.locator('.li-inspector .portrait').first()).toBeVisible();
  for(const [shape,value] of [['Square','square'],['Inherit','diamond']]){
    await click('Graph appearance');
    await click(shape);
    await click('Save');
    await expect(node).toHaveAttribute('data-shape',value);
  }
  await click('Icons');
  await input('Search icons').fill('k8s');
  await input('Search icons').press('Enter');
  await expect(node.locator('use')).toHaveAttribute('href','#i-kubernetes');
  await click('Change image');
  // Every direct edit can be taken back, newest first, even before it is written.
  await rename(page,'Alexandra');
  await click('Undo last change');
  await expect(page.locator('.li-inspector h2')).toHaveText('Alex');
  await expect(node.locator('use')).toHaveAttribute('href','#i-kubernetes');
  // A new record waits in Drafts until it is saved or discarded.
  await click('Create');
  await input('Entity name').fill('Unsaved');
  await click('Undo');
  await expect(input('Entity name')).toHaveValue('');
  await click('Redo');
  await click('Close inspector');
  await click('Drafts');
  await page.getByRole('menuitem',{name:/Unsaved/}).click();
  await expect(input('Entity name')).toHaveValue('Unsaved');
  await click('Cancel');
  await click('Discard');
  await find(page,'Alex');
  await click('Delete');
  await click('Delete entity');
  await expect(page.getByRole('heading',{name:'No entities yet'})).toBeVisible();
  await expect(page.getByRole('complementary',{name:'Inspector'})).toHaveCount(0);
});

test('a new record survives search and an unrelated rename, external writes still conflict',async({fixture:{page,root}})=>{
  const {button,click,input}=controls(page);
  const entities=['Alex','Morgan'].map(name=>({kind:'entity',name,id:name.toLowerCase(),category:'cast',lore:2,body:''}));
  await write(root,{lore:2,kind:'category',id:'cast',name:'Cast',body:''});
  for(const item of entities)await write(root,item);
  // Without a category the same button starts one, so the files are read first.
  await expect(page.getByRole('treeitem',{name:'Cast'})).toBeVisible();
  await click('Create');
  await page.getByRole('combobox',{name:'Category',exact:true}).click();
  await page.getByRole('option',{name:'Cast',exact:true}).click();
  await input('Entity name').fill('First draft');
  // Renaming another record does not disturb the one being created.
  await find(page,'Morgan');
  await rename(page,'Second name');
  await click('Drafts');
  await page.getByRole('menuitem',{name:/First draft/}).click();
  await expect(input('Entity name')).toHaveValue('First draft');
  await expect(button('Save')).toBeEnabled();
  await write(root,{...entities[0],name:'On disk'});
  await expect(page.getByText('External changes')).toBeVisible();
  await expect(button('Save')).toBeDisabled();
  await expect(input('Entity name')).toHaveValue('First draft');
});

test('nested money, list, map, reference and CodeMirror JSON preserve precise values',async({fixture:{page,root}})=>{
  const {button,click,input,choose}=controls(page);
  const money={lore:2,id:'money',kind:'type',name:'Money',display:'{amount} {currency}',body:'',attributes:[
    {key:'amount',name:'Amount',type:'decimal',precision:2},{key:'currency',name:'Currency',type:'enum',options:['GBP','USD']}]};
  await write(root,money);
  await write(root,{kind:'category',id:'products',name:'Products',lore:2,body:'',attributes:[
    {key:'price',name:'Price',type:'money'},{key:'related',name:'Related',type:'reference',target:'products'},
    {key:'sizes',name:'Sizes',type:'list',items:'integer'},{key:'labels',name:'Labels',type:'map',values:'text'},
    {key:'blob',name:'Request JSON',type:'text'},{key:'visible',name:'Visible',type:'boolean',default:true}
  ]});
  const original={kind:'entity',id:'a',name:'Apple',category:'products',lore:2,body:'A'.repeat(65000)+'果'.repeat(1000)};
  await write(root,original);
  await write(root,{...original,id:'b',name:'Berry',body:''});
  await click('Apple');
  const panel=page.locator('.li-inspector');
  const editor=page.locator('.ld-value');
  await click('Edit Price');
  await input('Amount').fill('1000000000000000000000.30');
  await choose('Currency','GBP');
  await click('Done');
  await panel.getByRole('combobox',{name:'Related'}).click();
  await page.getByRole('option',{name:'Berry'}).click();
  await click('Edit Sizes');
  await click('Add item');
  await input('Item 1').fill('0');
  await click('Done');
  await click('Edit Labels');
  await input('Map key').fill('de');
  await click('Add entry');
  await input('de').fill('Äpfel');
  await click('Done');
  await panel.getByRole('checkbox',{name:'Visible'}).uncheck();
  await click('Edit Request JSON');
  const json=page.locator('.cm-content[aria-label="Request JSON"]');
  await json.fill('{bad');
  await expect(page.locator('.lk-error').filter({hasText:/Invalid JSON/})).toBeVisible();
  // Broken text stays in its field and never reaches the file.
  await click('Done');
  await expect(json).toHaveText('{bad');
  const attributes=async()=>(await stored(root,original)).attributes;
  // Five edits stand in line, and each one writes the long article again.
  await expect.poll(async()=>(await attributes())?.visible,{timeout:60000}).toBe(false);
  expect((await attributes()).blob).toBeUndefined();
  await click('Expand Request JSON');
  await json.fill('{"a":12345678901234567890123}');
  await page.getByRole('dialog').getByRole('button',{name:'Format JSON'}).click();
  await page.keyboard.press('Escape');
  await click('Done');
  // The pasted text may be saved on its own before the formatted one.
  await expect.poll(async()=>(await attributes()).blob).toBe('{\n  "a": 12345678901234567890123\n}');
  const file=pathFor(original);
  const doc=parseDoc(file,await readSaved(join(root,file)));
  const project=parseDoc('project.md',await readSaved(join(root,'project.md'))).id;
  expect(doc.body).toEqual(original.body);
  expect(doc.attributes).toEqual({price:{amount:'1000000000000000000000.30',currency:'GBP'},
    related:{project,id:'b'},sizes:[0],labels:{de:'Äpfel'},visible:false,blob:'{\n  "a": 12345678901234567890123\n}'});
  await expect(page.getByText('1,000,000,000,000,000,000,000.30 GBP')).toBeVisible();
});

test('renaming again right after a save works on narrow and wide screens',async({fixture:{page,root}})=>{
  const {click}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:''});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:''});
  await click('Apple');
  for(const width of [1440,1024,390]){
    await page.setViewportSize({width,height:844});
    await rename(page,'Apple '+width);
    await rename(page,'Next '+width);
    expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('small graph fits a narrow canvas and weak links appear on focus',async({fixture:{root,page}})=>{
  const {button}=controls(page);
  await page.setViewportSize({width:390,height:800});
  const project=parseDoc('project.md',await readSaved(join(root,'project.md'))).id;
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:''});
  await write(root,{kind:'relation',id:'meets',name:'Meets',lore:2,body:''});
  for(const name of ['Alex','Morgan','Quinn'])await write(root,{kind:'entity',id:name.toLowerCase(),name,category:'items',lore:2,body:'',
    relations:name==='Alex'?[{id:'rel',type:'meets',target:{project,id:'morgan'},weight:1}]:[]});
  await expect(button('Quinn')).toBeInViewport({ratio:.99});
  await expect(button('Morgan')).toBeInViewport({ratio:.99});
  await expect(page.getByText('3 nodes · 1 link',{exact:true})).toBeVisible();
  await expect(page.locator('.la-edges line')).toHaveCount(0);
  await button('Morgan').focus();
  await expect(page.locator('.la-edges line')).toHaveCount(1);
});

test('empty Create opens categories first and a late property is editable from the table',async({fixture:{page,root}})=>{
  const {click,button,input}=controls(page);
  await click('Create');
  await expect(input('Category name')).toBeVisible();
  await page.keyboard.press('Escape');
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:Array.from({length:51},(_,i)=>({name:'Property '+i,key:'key_'+i,type:'integer',default:i}))});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:''});
  await click('Apple');
  await openRecords(page);
  await click('Items, 1 record');
  await click('Next columns');
  const cell=page.getByRole('gridcell',{name:'Apple · Property 50'});
  await expect(cell).toContainText('50');
  await cell.press('Enter');
  const value=input('Property 50');
  await expect(value).toBeFocused();
  await value.fill('101');
  await page.keyboard.press('Enter');
  await expect(cell).toContainText('101');
});

test('a read-only profile never exposes private attributes, captions or article text',async({fixture:session})=>{
  const {page,root}=session;
  await write(root,{kind:'category',id:'cast',name:'Secret category',lore:2,body:'',
    attributes:[{key:'name',name:'Secret attribute',type:'text',default:'Hidden field'}]});
  await write(root,{kind:'entity',id:'one',name:'Public name',category:'cast',lore:2,body:'Hidden article',tags:['hidden']});
  await expect(page.getByRole('button',{name:'Public name'})).toBeVisible();
  const project=parseDoc('project.md',await readSaved(join(root,'project.md'))).id;
  const restricted=await studio({host:'browser',root,cacheDir:session.cacheDir,grant:{principal:'reader',
    roots:{[project]:root},operations:['read'],allowedCategories:'*',allowedFields:['name'],audiences:'*',epoch:2}});
  try{
    const reader=restricted.page;
    const {click,button}=controls(reader);
    await click('Public name');
    for(const view of ['Graph','Wiki']){
      await click(view);
      await expect(reader.getByRole('heading',{name:'Public name'})).toBeVisible();
      await expect(reader.getByText(/Hidden|Secret|cast|hidden/)).toHaveCount(0);
      await expect(reader.locator('.ld-text,.le-inline')).toHaveCount(0);
      await expect(button('Undo last change')).toHaveCount(0);
      await expect(button('Create')).toHaveCount(0);
    }
  }finally{await restricted.close()}
});

test('finding a row by name reaches beyond the first table window',async({fixture:{page,root}})=>{
  const {click}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:''});
  const item={kind:'entity',category:'items',lore:2,body:''};
  await Promise.all(Array.from({length:54},(_,i)=>write(root,{...item,id:'e-'+i,name:'Item '+i,order:i})));
  await openRecords(page);
  await click('Items, 54 records');
  const table=page.getByRole('grid',{name:'Entities'});
  await expect(table.getByRole('gridcell',{name:'Item 53 · Name'})).toHaveCount(0);
  await page.getByLabel('Find row by name').fill('Item 53');
  await expect(table.getByRole('gridcell',{name:'Item 53 · Name'})).toBeVisible();
  await page.getByLabel('Find row by name').press('Escape');
  await expect(page.getByRole('gridcell',{name:'Item 0 · Name'})).toBeVisible();
  await click('Next rows');
  await expect(table.getByRole('gridcell',{name:'Item 53 · Name'})).toBeVisible();
});

test('a collapsed composite does not mount every nested member, paging preserves both edits',async({fixture:{root,page}})=>{
  const {input,click}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:[{key:'nested',name:'Dimensions',type:'composite',attributes:
      Array.from({length:52},(_,i)=>({key:'d'+i,name:'Size '+i,type:'integer'}))}]});
  const original={kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:''};
  await write(root,original);
  await click('Apple');
  await expect(input('Size 0')).toHaveCount(0);
  await click('Edit Dimensions');
  await input('Size 0').fill('0');
  await expect(input('Size 51')).toHaveCount(0);
  await click('Next Dimensions');
  await input('Size 51').fill('17');
  await click('Done');
  await expect(input('Size 51')).toHaveCount(0);
  const file=pathFor(original);
  expect(parseDoc(file,await readSaved(join(root,file))).attributes).toEqual({nested:{d0:0,d51:17}});
});

test('imported metadata survives unrelated edits, leaving a record saves its text and tags merge',async({fixture:{root,page}})=>{
  const {click,input,button}=controls(page);
  await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:''});
  const item={lore:2,kind:'entity',category:'items',body:''};
  const raw={...item,id:'foreign',name:314,tags:'draft'};
  const ordinary={...item,id:'ordinary',name:'Ordinary'};
  await write(root,raw);
  await write(root,ordinary);
  await click('foreign');
  await input('Description').fill('Only the description changes.');
  // Leaving for another record saves what was typed.
  await click('Ordinary');
  await expect(page.locator('.li-inspector h2')).toHaveText('Ordinary');
  const file=pathFor(raw);
  await expect.poll(async()=>parseDoc(file,await readSaved(join(root,file)))).toEqual({...raw,description:'Only the description changes.'});
  await input('Tags').fill('one');
  await input('Tags').press('Enter');
  await expect(button('Remove tag one')).toBeVisible();
  // A tag added elsewhere stays when another one is added here.
  await write(root,{...ordinary,tags:['one','theirs']});
  await expect(button('Remove tag theirs')).toBeVisible();
  await input('Tags').fill('two,');
  await expect.poll(async()=>parseDoc(pathFor(ordinary),await readSaved(join(root,pathFor(ordinary)))).tags).toEqual(['one','theirs','two']);
});

test('repairing zero and resetting overrides shows in the table and undoes step by step',async({fixture:{root,page}})=>{
  const {click,input}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:[{key:'amount',name:'Amount',type:'integer',min:1,default:5},{key:'note',name:'Note',type:'text'}]});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:'',attributes:{amount:0,note:'hello'}});
  await openRecords(page);
  const cell=(name:string)=>page.getByRole('gridcell',{name:'Apple · '+name});
  await expect(cell('Amount')).toHaveText('Needs review');
  await cell('Amount').press('Enter');
  await expect(input('Amount')).toBeVisible();
  await expect(cell('Amount')).toHaveText('Needs review');
  await input('Amount').fill('9');
  await click('Done');
  await expect(cell('Amount')).toHaveText('9');
  await click('Reset Amount');
  await expect(cell('Amount')).toHaveText('5');
  await click('Reset Note');
  await expect(cell('Note')).toHaveText('—');
  await click('Undo last change');
  await expect(cell('Note')).toHaveText('hello');
  await click('Undo last change');
  await expect(cell('Amount')).toHaveText('9');
});

test('a full edge page batches lookups and repairs a stable edge without changing sibling overrides',async({fixture:{root,page,host}})=>{
  const {click,input}=controls(page);
  const project=parseDoc('project.md',await readSaved(join(root,'project.md'))).id;
  await write(root,{kind:'category',lore:2,id:'items',name:'Items',body:''});
  const note='x'.repeat(24*1024);
  await write(root,{kind:'relation',id:'owns',lore:2,name:'Owns',body:'',
    attributes:[{key:'note',name:'Note',type:'text',default:note},
      {key:'size',name:'Size',type:'integer',min:1,default:7}]});
  const entity={kind:'entity',lore:2,category:'items',body:''};
  const relations=Array.from({length:50},(_,i)=>({type:'owns',id:'edge-'+i,weight:3,target:{project,id:'other'},
    attributes:{size:i<3?0:i}}));
  await write(root,{...entity,id:'other',name:'Other'});
  const source={...entity,id:'source',name:'Source record',relations};
  await write(root,source);
  await expect(page.getByRole('button',{name:'Source record',exact:true}).first()).toBeVisible();
  // Count only what opening the record costs, not the files that just arrived.
  let calls=0,last=Date.now();
  page.on('request',request=>{if(request.url().endsWith('/query')){calls++;last=Date.now()}});
  await expect.poll(()=>Date.now()-last).toBeGreaterThan(900);
  calls=0;
  await click('Source record');
  const edges=page.locator('.ld-relation');
  await expect(edges).toHaveCount(50);
  await expect(edges.last()).toContainText('Other');
  await expect(edges.last()).toContainText('Owns');
  if(host==='browser')expect(calls).toBeLessThan(26);
  const editor=page.getByRole('group',{name:'Relation',exact:true});
  await edges.first().getByRole('button',{name:/^Edit relation/}).click();
  await expect(editor.getByRole('row',{name:/Note/})).toContainText(note);
  // A very long text takes a few lines of the table, not the whole card.
  expect((await editor.getByRole('row',{name:/Note/}).boundingBox())!.height).toBeLessThan(110);
  await expect(editor.locator('[data-row=size]')).toContainText('Needs review');
  await editor.getByRole('button',{name:'Change Size'}).click();
  await editor.getByLabel('Size',{exact:true}).fill('4');
  await click('Done');
  await expect(editor.locator('[data-row=size]')).toContainText('4');
  await edges.first().getByRole('button',{name:/^Edit relation/}).click();
  await expect(editor).toHaveCount(0);
  await edges.nth(1).getByRole('button',{name:/^Edit relation/}).click();
  await editor.getByRole('button',{name:'Reset Size'}).click();
  const file=pathFor(source);
  await expect.poll(async()=>'size' in ((await stored(root,source)).relations[1].attributes??{})).toBe(false);
  const saved=parseDoc(file,await readSaved(join(root,file))).relations;
  expect(saved[0]).toEqual({...relations[0],attributes:{size:4}});
  expect(saved[1].attributes?.size).toBeUndefined();
  expect(saved.slice(2)).toEqual(relations.slice(2));
});

test('node and canvas menus target the caller',async({fixture:{root,page}})=>{
  const {click,input,button}=controls(page);
  const invalidQueries:string[]=[];
  page.on('request',request=>{
    if(!request.url().endsWith('/api/v2/query'))return;
    const query=request.postDataJSON();
    if(query.type==='definitions'&&query.ids?.includes(''))invalidQueries.push(query.kind);
    if(query.type==='neighbors'&&query.ref.id.startsWith('ent-'))invalidQueries.push('unsaved node');
  });
  for(const id of ['items','more'])await write(root,{kind:'category',lore:2,id,name:id,body:''});
  const entity={kind:'entity',lore:2,category:'items',body:''};
  await write(root,{...entity,id:'a',name:'Anchor',order:0});
  await Promise.all(Array.from({length:51},(_,i)=>write(root,{...entity,id:'child-'+i,name:'Child '+i,
    parent:'a',category:i===0?'more':'items',order:i+1})));
  await expect(button('Child 0')).toBeVisible();
  const canvas=page.locator('.la-canvas');
  await expect(page.locator('.la-node[data-entity]')).toHaveCount(52);
  // Records still move while the graph settles, so the free spot is looked up once they rest.
  let seen='',spot:{x:number,y:number}|undefined;
  await expect.poll(async()=>{
    const last=seen;
    [seen,spot]=await canvas.evaluate(node=>{
      const box=node.getBoundingClientRect();
      const nodes=[...node.querySelectorAll('.la-node')].map(item=>item.getBoundingClientRect());
      for(let y=100;y<box.height-150;y+=40)for(let x=60;x<box.width-60;x+=40){
        const at={x:box.x+x,y:box.y+y};
        if(nodes.some(r=>at.x>r.left-30&&at.x<r.right+30&&at.y>r.top-30&&at.y<r.bottom+30))continue;
        if(node.contains(document.elementFromPoint(at.x,at.y)))return [nodes.map(r=>Math.round(r.x)+','+Math.round(r.y)).join(),{x,y}];
      }
      return ['',undefined];
    }) as [string,typeof spot];
    return !!seen&&seen===last;
  }).toBe(true);
  await canvas.click({button:'right',position:spot});
  await page.getByRole('menuitem',{name:'Create entity'}).click();
  await expect(input('Entity name')).toHaveValue('');
  await click('Cancel');await click('Discard');
  await button('Child 0').press('Shift+F10');
  await page.getByRole('menuitem',{name:'Add relation'}).click();
  await expect(page.locator('.li-inspector h2')).toHaveText('Child 0');
  await expect(input('Relation type')).toBeVisible();
  // A relation without a type and target is never written.
  await click('Cancel relation');
  await expect(input('Relation type')).toHaveCount(0);
  await find(page,'Anchor');
  await button('Anchor').press('Shift+F10');
  await page.getByRole('menuitem',{name:'Add relation'}).click();
  await expect(page.locator('.li-inspector h2')).toHaveText('Anchor');
  await expect(input('Relation type')).toBeVisible();
  expect(invalidQueries).toEqual([]);
});

test('repair input keeps a prefix identical to the invalid raw integer',async({fixture:{root,page}})=>{
  const {click,input}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:[{key:'amount',name:'Amount',type:'integer',min:10}]});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:'',attributes:{amount:1}});
  await click('Apple');
  await click('Change Amount');
  await input('Amount').pressSequentially('15');
  await expect(input('Amount')).toHaveValue('15');
  await click('Done');
  await openRecords(page);
  await expect(page.getByRole('gridcell',{name:'Apple · Amount'})).toHaveText('15');
});

test('resetting a nested value shows the published member default',async({fixture:{root,page}})=>{
  const {click}=controls(page);
  const note='Shared article '+'x'.repeat(24*1024);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:[{key:'note',name:'Note',type:'text',default:note},{key:'stats',name:'Stats',type:'composite',default:{},
      attributes:[{key:'score',name:'Score',type:'integer',default:5}]}]});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:'',attributes:{stats:{score:8}}});
  const property=page.locator('.li-value').filter({hasText:'Shared article'});
  await click('Apple');
  await expect(property).toHaveText(note);
  await click('Open in Wiki');
  await expect(property).toHaveText(note);
  await openRecords(page);
  const cell=page.getByRole('gridcell',{name:'Apple · Stats'});
  await expect(cell).toHaveText('{"score":8}');
  await cell.press('Enter');
  await click('Reset Stats');
  await expect(cell).toHaveText('{"score":5}');
});

test('canvas offers both create actions and retains a new entity at its board point',async({fixture:{root,page}})=>{
  const {click,input,choose,button}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:''});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:''});
  await expect(button('Apple')).toBeVisible();
  const canvas=page.locator('.la-canvas');
  await canvas.press('Shift+F10');
  await page.getByRole('menuitem',{name:'Create category'}).click();
  await expect(input('Category name')).toBeVisible();
  await page.keyboard.press('Escape');
  await click('Zoom in');
  const rect=(await canvas.boundingBox())!;
  const point={x:225,y:195};
  await page.mouse.move(rect.x+100,rect.y+110);
  await page.mouse.down();
  await page.mouse.move(rect.x+150,rect.y+145,{steps:4});
  await page.mouse.up();
  const world=page.locator('.la-world');
  const origin=(await world.boundingBox())!;
  await canvas.click({button:'right',position:point});
  await page.getByRole('menuitem',{name:'Create entity'}).click();
  await choose('Category','Items');
  await input('Entity name').fill('Placed');
  await click('Save');
  await expect(page.getByRole('heading',{name:'Placed'})).toBeVisible();
  await click('Close inspector');
  const position=async()=>{const r=(await button('Placed').boundingBox())!;return [r.x+r.width/2,r.y+r.height/2]};
  // The board shifts back as the inspector leaves.
  await expect.poll(async()=>Math.abs((await position())[0]-rect.x-point.x)).toBeLessThan(2);
  const [x,y]=await position();
  expect(Math.abs(y-rect.y-point.y)).toBeLessThan(2);
  const expected=[(x-origin.x)/1.15,(y-origin.y)/1.15];
  await click('Wiki');await click('Graph');
  const [left,top]=await position();
  const now=(await world.boundingBox())!;
  // The zoom level also survives the change of view.
  expect(Math.abs((left-now.x)/1.15-expected[0])).toBeLessThan(2);
  expect(Math.abs((top-now.y)/1.15-expected[1])).toBeLessThan(2);
  await button('Placed').press('Shift+F10');
  await page.getByRole('menuitem',{name:'Locate in graph'}).click();
  await click('Close inspector');
  await expect.poll(async()=>{
    const located=(await world.boundingBox())!,[afterX,afterY]=await position();
    return Math.hypot((afterX-located.x)/1.15-expected[0],(afterY-located.y)/1.15-expected[1]);
  }).toBeLessThan(2);
});

for(const collection of ['list','map']){
  test('keyboard replacement keeps numeric '+collection+' entries until explicit removal',async({fixture:{page,root}})=>{
    const {click,input}=controls(page);
    const list=collection==='list';
    const field={key:'sizes',name:'Sizes',type:collection,...(list?{items:'integer'}:{values:'number'})};
    await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:'',attributes:[field]});
    const original={lore:2,kind:'entity',id:'a',name:'Apple',category:'items',body:'',
      attributes:{sizes:list?[0,1,0]:{small:0,large:1}}};
    await write(root,original);
    const saved=()=>stored(root,original);
    const first=input(list?'Item 1':'small'),second=input(list?'Item 2':'large');
    await click('Apple');
    await click('Edit Sizes');
    const editor=page.locator('.ld-value');
    await first.press('End');
    await first.press('Backspace');
    await expect(first).toHaveValue('');
    await expect(second).toHaveValue('1');
    await page.keyboard.type('-12');
    await expect(first).toHaveValue('-12');
    await expect(second).toHaveValue('1');
    if(list)await expect(input('Item 3')).toHaveValue('0');
    await second.press('End');
    await second.press('Backspace');
    await page.keyboard.type('-');
    await expect(second).toHaveAttribute('aria-invalid','true');
    // A half-typed number stays open and keeps the file as it was.
    await click('Done');
    await expect(second).toBeVisible();
    expect(((await saved()).attributes.sizes as any)[list?1:'large']).toBe(1);
    await second.pressSequentially(list?'35':'2.5');
    await click('Done');
    await expect(editor).toHaveCount(0);
    await expect.poll(async()=>(await saved()).attributes.sizes).toEqual(list?[-12,-35,0]:{small:-12,large:-2.5});
    await click('Edit Sizes');
    await first.fill('');
    await click('Remove '+(list?'Item 1':'small'));
    await click('Done');
    await expect.poll(async()=>(await saved()).attributes.sizes).toEqual(list?[-35,0]:{large:-2.5});
  });
}

test('inherited JSON stays absent after an override is undone or reset',async({fixture:{page,root}})=>{
  const {click}=controls(page);
  await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:'',attributes:[
    {key:'payload',name:'Request JSON',type:'text',default:'{"original":true}'}]});
  await write(root,{lore:2,kind:'category',id:'food',name:'Food',body:'',parent:'items'});
  const original={lore:2,kind:'entity',id:'a',name:'Apple',category:'food',body:''};
  await write(root,original);
  const payload=async()=>(await stored(root,original)).attributes?.payload;
  await click('Apple');
  const json=page.locator('.cm-content[aria-label="Request JSON"]');
  const value=page.getByRole('table',{name:'Properties'});
  for(const back of ['Undo last change','Reset Request JSON']){
    await click('Edit Request JSON');
    await expect(json).toHaveText('{"original":true}');
    await json.fill('{"override":42}');
    await click('Done');
    await expect.poll(payload).toBe('{"override":42}');
    await expect(value).toContainText('override');
    await click(back);
    await expect.poll(payload).toBeUndefined();
    await expect(value).toContainText('original');
  }
});

test('nested templates agree in preview, inspector, Wiki and Table after publication',async({fixture:{page,root}})=>{
  const {click,input}=controls(page);
  await write(root,{lore:2,kind:'type',id:'offer',name:'Offer',body:'',display:'{price.amount}',attributes:[
    {key:'price',name:'Price',type:'composite',attributes:[
      {key:'amount',name:'Amount',type:'decimal',precision:2},
      {key:'currency',name:'Currency',type:'text'}]}]});
  await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:'',attributes:[
    {key:'quote',name:'Quote',type:'offer'}]});
  await write(root,{lore:2,kind:'entity',id:'a',name:'Apple',category:'items',body:'',
    attributes:{quote:{price:{amount:'1250.0',currency:'GBP'}}}});
  await click('Apple');
  await openSchema(page);
  await input('Data types').check();
  await click('Offer');
  const panel=page.locator('.la-side');
  await panel.getByLabel('Display template').fill('{price.amount} {price.currency}');
  await panel.getByLabel('Sample Amount').fill('1250.0');
  await panel.getByLabel('Sample Currency').fill('GBP');
  await expect(page.getByRole('status',{name:'Display preview'})).toHaveText('1,250.00 GBP');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('complementary')).toContainText('1,250.00 GBP');
  await click('Open in Wiki');
  await expect(page.getByRole('article')).toContainText('1,250.00 GBP');
  await openRecords(page);
  await expect(page.getByRole('gridcell',{name:'Apple · Quote'})).toHaveText('1,250.00 GBP');
});
