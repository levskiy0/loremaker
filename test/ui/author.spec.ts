import {test,expect,studio} from './session';
import {join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import type {Page} from 'playwright/test';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

function controls(page:Page) {
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const click=(name:string)=>button(name).click({timeout:5000});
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
  test.setTimeout(65000);
  const {page,root}=studio;
  const {button,click,input,choose}=controls(page);
  const docs=async()=>Promise.all((await studio.markdownFiles()).map(async path=>parseDoc(path,await readFile(join(root,path)))));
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
  await choose('Field type','Integer');
  await input('Default').fill('10');
  await click('Apply field');
  await confirm();
  await click('Create category');
  await input('Category name').fill('Swords');
  await choose('Parent category','Weapons');
  await expect(button('Damage from Weapons')).toBeVisible();
  await confirm();
  await click('Schema');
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
  await expect(article.getByTitle(/^Weapons · /)).toBeVisible();
  await article.getByRole('button',{name:'Edit',exact:true}).click();
  await page.evaluate(()=>{(window as any).scriptExecutions=0});
  const source='# History\n<script>window.scriptExecutions++</script>\n<img src=x onerror="window.scriptExecutions++">';
  await input('Article source').fill(source);
  await input('Damage').fill('120');
  await click('Save');
  await expect(article.getByRole('heading',{name:'History',exact:true})).toBeVisible();
  await expect(article).toContainText('<script>');
  await expect(article.locator('script,img[src=x]')).toHaveCount(0);
  const scriptExecutions=await page.evaluate(()=>(window as any).scriptExecutions);
  expect(scriptExecutions).toBe(0);
  await click('Table');
  const cell=page.getByRole('gridcell',{name:'Needle · Damage'});
  await expect(cell).toContainText('120');
  await cell.press('Enter');
  await input('Damage').fill('125');
  await click('Save');
  await expect(page.getByRole('form',{name:'Edit entity'})).toHaveCount(0);
  await expect(cell).toContainText('125');
  const updated=(await entities()).find(doc=>doc.id===original.id);
  expect(updated).toEqual({...original,attributes:{damage:125},body:source});
  await click('Graph');
  await click('Edit');
  const draft=input('Entity name');
  await draft.fill('Unsaved');
  await write(root,{...updated,name:'From disk'});
  await expect(page.getByText('External changes')).toBeVisible();
  await click('Wiki');
  await click('Table');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(button('Wiki')).toHaveAttribute('aria-pressed','true');
  await expect(draft).toHaveValue('Unsaved');
  await expect(button('Save')).toBeDisabled();
  await click('Reload');
  await page.keyboard.press('Escape');
  await expect(button('Reload')).toBeFocused();
  await expect(draft).toHaveValue('Unsaved');
  await click('Reload');
  await click('Discard and reload');
  await expect(article.getByRole('heading',{name:'From disk'})).toBeVisible();
  const weapons=(await docs()).find(doc=>doc.name==='Weapons');
  const damage={name:'Damage',key:'damage',type:'text',default:'Light'};
  await write(root,{...weapons,attributes:[damage]});
  await expect(article).toContainText('Needs review');
  await expect(article).toContainText('125');
  await click('Edit');
  await click('Set value');
  await input('Damage').fill('Heavy');
  await click('Save');
  await expect(article).toContainText('Heavy');
  await write(root,{...weapons,attributes:[{...damage,type:'boolean',default:false}]});
  await expect(article).toContainText('Needs review');
  await click('Edit');
  await click('Use default');
  await click('Save');
  await expect(article.getByRole('heading',{name:'From disk'})).toBeVisible();
  await expect(article).not.toContainText('Needs review');
  await expect(article).toContainText('No');
  expect((await entities()).find(doc=>doc.id===original.id).attributes?.damage).toBeUndefined();
  expect(await fixture.uneditedOverride()).toBe(150);
});

test('graph actions, inherited shape, local art, pending drafts, and deletion',async({fixture:{page,root}})=>{
  const {button,click,input}=controls(page);
  await write(root,{lore:2,kind:'category',id:'people',name:'People',shape:'diamond',body:''});
  await write(root,{lore:2,kind:'category',id:'cast',name:'Cast',parent:'people',body:''});
  await write(root,{lore:2,kind:'entity',category:'cast',id:'alex',name:'Alex',body:''});
  const node=button('Alex');
  await expect(node).toHaveAttribute('data-shape','diamond');
  await node.press('Shift+F10');
  await expect(page.getByRole('menuitem',{name:'Edit'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(node).toBeFocused();
  await node.click({button:'right'});
  await page.getByRole('menuitem',{name:'Edit'}).click();
  await click('Appearance');
  await click('Compass');
  await click('Square');
  await click('Save');
  await expect(node).toHaveAttribute('data-shape','square');
  await click('Change image');
  await click('Inherit');
  await click('Icons');
  await input('Search icons').fill('k8s');
  await input('Search icons').press('Enter');
  await click('Save');
  await expect(node).toHaveAttribute('data-shape','diamond');
  await expect(node.locator('use')).toHaveAttribute('href','#i-kubernetes');
  await click('Edit');
  await input('Entity name').fill('Unsaved');
  await click('Undo');
  await expect(input('Entity name')).toHaveValue('Alex');
  await click('Redo');
  await click('Close inspector');
  await click('Drafts');
  await page.getByRole('menuitem',{name:/Unsaved/}).click();
  await expect(input('Entity name')).toHaveValue('Unsaved');
  await click('Cancel');
  await click('Discard');
  await click('Delete');
  await click('Delete entity');
  await expect(page.getByRole('heading',{name:'No entities yet'})).toBeVisible();
  await expect(page.getByRole('complementary',{name:'Inspector'})).toHaveCount(0);
});

test('two drafts survive search and our unrelated save, external writes still conflict',async({fixture:{page,root}})=>{
  const {button,click,input}=controls(page);
  const entities=['Alex','Morgan'].map(name=>({kind:'entity',name,id:name.toLowerCase(),category:'cast',lore:2,body:''}));
  await write(root,{lore:2,kind:'category',id:'cast',name:'Cast',body:''});
  for(const item of entities)await write(root,item);
  await click('Alex');
  await click('Edit');
  await input('Entity name').fill('First draft');
  const search=input('Search entities');
  await search.fill('Morgan');
  await page.locator('.la-matches').getByRole('button',{name:'Morgan'}).click();
  await click('Edit');
  await input('Entity name').fill('Second draft');
  await click('Save');
  await expect(page.getByRole('heading',{name:'Second draft'})).toBeVisible();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(search).toHaveValue('Morgan');
  await expect(input('Entity name')).toHaveValue('First draft');
  await expect(button('Save')).toBeEnabled();
  await click('Save');
  await expect(page.getByRole('heading',{name:'First draft'})).toBeVisible();
  await click('Edit');
  await input('Entity name').fill('Third draft');
  await write(root,{...entities[0],name:'On disk'});
  await expect(page.getByText('External changes')).toBeVisible();
  await expect(button('Save')).toBeDisabled();
  await expect(input('Entity name')).toHaveValue('Third draft');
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
  await click('Edit');
  await page.getByText('Price',{exact:true}).click();
  await input('Amount').fill('1000000000000000000000.30');
  await choose('Currency','GBP');
  await choose('Related','Berry');
  await page.getByText('Sizes',{exact:true}).click();
  await click('Add item');
  await input('Item 1').fill('0');
  await page.getByText('Labels',{exact:true}).click();
  await input('Map key').fill('de');
  await click('Add entry');
  await input('de').fill('Äpfel');
  await page.getByRole('radiogroup',{name:'Visible'}).getByRole('radio',{name:'No'}).check();
  const json=page.locator('.cm-content[aria-label="Request JSON"]');
  await json.fill('{bad');
  await click('Save');
  await expect(page.locator('.lk-error').filter({hasText:/Invalid JSON/})).toBeVisible();
  await click('Expand Request JSON');
  await json.fill('{"a":12345678901234567890123}');
  await page.getByRole('dialog').getByRole('button',{name:'Format JSON'}).click();
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('heading',{name:'Apple'})).toBeVisible();
  const file=pathFor(original);
  const doc=parseDoc(file,await readFile(join(root,file)));
  const project=parseDoc('project.md',await readFile(join(root,'project.md'))).id;
  expect(doc.body).toEqual(original.body);
  expect(doc.attributes).toEqual({price:{amount:'1000000000000000000000.30',currency:'GBP'},
    related:{project,id:'b'},sizes:[0],labels:{de:'Äpfel'},visible:false,blob:'{\n  "a": 12345678901234567890123\n}'});
  await expect(page.getByText('1,000,000,000,000,000,000,000.30 GBP')).toBeVisible();
});

test('a save notice leaves the next Save reachable on narrow and wide screens',async({fixture:{page,root}})=>{
  const {button,click,input}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:''});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:''});
  await click('Apple');
  for(const width of [1440,1024,390]){
    await page.setViewportSize({width,height:844});
    await click('Edit');
    await input('Entity name').fill('Apple '+width);
    await click('Save');
    await expect(page.getByRole('heading',{name:'Apple '+width})).toBeVisible();
    await click('Edit');
    await input('Entity name').fill('Next '+width);
    const active=await button('Save').evaluate(element=>{
      const {left,top,width,height}=element.getBoundingClientRect();
      return document.elementFromPoint(left+width/2,top+height/2)===element;
    });
    expect(active).toBe(true);
    expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
    await click('Save');
    await expect(page.getByRole('heading',{name:'Next '+width})).toBeVisible();
  }
});

test('small graph fits a narrow canvas and weak links appear on focus',async({fixture:{root,page}})=>{
  const {button}=controls(page);
  await page.setViewportSize({width:390,height:800});
  const project=parseDoc('project.md',await readFile(join(root,'project.md'))).id;
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:''});
  await write(root,{kind:'relation',id:'meets',name:'Meets',lore:2,body:''});
  for(const name of ['Alex','Morgan','Quinn'])await write(root,{kind:'entity',id:name.toLowerCase(),name,category:'items',lore:2,body:'',
    relations:name==='Alex'?[{id:'rel',type:'meets',target:{project,id:'morgan'},weight:1}]:[]});
  await expect(button('Quinn')).toBeInViewport({ratio:1});
  await expect(button('Morgan')).toBeInViewport({ratio:1});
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
  await click('Table');
  await click('Next columns');
  const cell=page.getByRole('gridcell',{name:'Apple · Property 50'});
  await expect(cell).toContainText('50');
  await cell.press('Enter');
  const value=input('Property 50');
  await expect(value).toBeFocused();
  await value.fill('101');
  await click('Save');
  await expect(button('Edit')).toBeVisible();
  await expect(cell).toContainText('101');
});

test('a read-only profile never exposes private attributes, captions or article text',async({fixture:session})=>{
  const {page,root}=session;
  await write(root,{kind:'category',id:'cast',name:'Secret category',lore:2,body:'',
    attributes:[{key:'name',name:'Secret attribute',type:'text',default:'Hidden field'}]});
  await write(root,{kind:'entity',id:'one',name:'Public name',category:'cast',lore:2,body:'Hidden article',tags:['hidden']});
  await expect(page.getByRole('button',{name:'Public name'})).toBeVisible();
  const project=parseDoc('project.md',await readFile(join(root,'project.md'))).id;
  const restricted=await studio({host:'browser',root,cacheDir:session.cacheDir,grant:{principal:'reader',
    roots:{[project]:root},operations:['read'],allowedCategories:'*',allowedFields:['name'],audiences:'*',epoch:2}});
  try{
    const reader=restricted.page;
    const {click,button}=controls(reader);
    await click('Public name');
    for(const view of ['Graph','Wiki','Table']){
      await click(view);
      await expect(reader.getByRole('heading',{name:'Public name'})).toBeVisible();
      await expect(reader.getByText(/Hidden|Secret|cast|hidden/)).toHaveCount(0);
      await expect(button('Edit')).toHaveCount(0);
      await expect(button('Create')).toHaveCount(0);
    }
  }finally{await restricted.close()}
});

test('a global search can focus a row beyond the first table window',async({fixture:{page,root}})=>{
  const {click,input}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:''});
  const item={kind:'entity',category:'items',lore:2,body:''};
  await Promise.all(Array.from({length:54},(_,i)=>write(root,{...item,id:'e-'+i,name:'Item '+i,order:i})));
  await input('Search entities').fill('Item 53');
  await page.locator('.la-matches').getByRole('button',{name:'Item 53'}).click();
  await click('Table');
  const selected=page.getByRole('row',{selected:true});
  await expect(selected).toContainText('Item 53');
  await expect(page.getByRole('heading',{name:'Item 53'})).toBeVisible();
  await expect(input('Search entities')).toHaveValue('Item 53');
  await click('First rows');
  await expect(page.getByRole('gridcell',{name:'Item 0 · Name'})).toBeVisible();
});

test('a collapsed composite does not mount every nested member, paging preserves both edits',async({fixture:{root,page}})=>{
  const {input,click}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:[{key:'nested',name:'Dimensions',type:'composite',attributes:
      Array.from({length:52},(_,i)=>({key:'d'+i,name:'Size '+i,type:'integer'}))}]});
  const original={kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:''};
  await write(root,original);
  await click('Apple');
  await click('Edit');
  await expect(page.getByText('Dimensions',{exact:true})).toBeVisible();
  await expect(input('Size 0')).toHaveCount(0);
  await page.getByText('Dimensions',{exact:true}).click();
  await input('Size 0').fill('0');
  await expect(input('Size 51')).toHaveCount(0);
  await click('Next Dimensions');
  await input('Size 51').fill('17');
  await click('Save');
  await expect(page.getByRole('heading',{name:'Apple'})).toBeVisible();
  const file=pathFor(original);
  expect(parseDoc(file,await readFile(join(root,file))).attributes).toEqual({nested:{d0:0,d51:17}});
});

test('imported metadata survives unrelated edits, pending tags survive escape and stale refresh',async({fixture:{root,page}})=>{
  const {click,input,button}=controls(page);
  await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:''});
  const item={lore:2,kind:'entity',category:'items',body:''};
  const raw={...item,id:'foreign',name:314,tags:'draft'};
  const ordinary={...item,id:'ordinary',name:'Ordinary'};
  await write(root,raw);
  await write(root,ordinary);
  await click('Ordinary');
  await click('Edit');
  await input('Tags').fill('uncommitted');
  await expect(button('Save')).toBeEnabled();
  await input('Tags').press('Escape');
  await click('foreign');
  await click('Edit');
  await input('Article source').fill('Only the article changes.');
  await click('Save');
  await expect(button('Edit')).toBeVisible();
  const file=pathFor(raw);
  expect(parseDoc(file,await readFile(join(root,file)))).toEqual({...raw,body:'Only the article changes.'});
  await click('Ordinary');
  await expect(input('Tags')).toHaveValue('uncommitted');
  await write(root,{...ordinary,body:'On disk'});
  await expect(page.getByText('External changes')).toBeVisible();
  await expect(input('Tags')).toHaveValue('uncommitted');
  await expect(button('Save')).toBeDisabled();
});

test('repairing zero and resetting overrides updates draft cells before save',async({fixture:{root,page}})=>{
  const {click,input}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:[{key:'amount',name:'Amount',type:'integer',min:1,default:5},{key:'note',name:'Note',type:'text'}]});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:'',attributes:{amount:0,note:'hello'}});
  await click('Table');
  const cell=(name:string)=>page.getByRole('gridcell',{name:'Apple · '+name});
  await expect(cell('Amount')).toHaveText('Needs review');
  await cell('Amount').press('Enter');
  await expect(page.getByText('Amount · Needs review')).toBeVisible();
  await expect(cell('Amount')).toHaveText('Needs review');
  await click('Set value');
  await expect(input('Amount')).toBeVisible();
  await expect(cell('Amount')).toHaveText('Needs review');
  await input('Amount').fill('9');
  await expect(cell('Amount')).toHaveText('9');
  await click('Use default');
  await expect(cell('Amount')).toHaveText('5');
  await click('Unset');
  await expect(cell('Note')).toHaveText('—');
  await click('Undo');
  await expect(cell('Note')).toHaveText('hello');
  await click('Undo');
  await expect(cell('Amount')).toHaveText('9');
  await click('Save');
  await expect(page.getByRole('button',{name:'Edit',exact:true})).toBeVisible();
  await expect(cell('Amount')).toHaveText('9');
});

test('a full edge page batches lookups and repairs a stable edge without changing sibling overrides',async({fixture:{root,page,host}})=>{
  const {click,input,button}=controls(page);
  const project=parseDoc('project.md',await readFile(join(root,'project.md'))).id;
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
  await click('Source record');
  await expect(button('Edit')).toBeVisible();
  let calls=0;
  page.on('request',request=>{if(request.url().endsWith('/query'))calls++});
  await click('Edit');
  const edges=page.locator('.le-relation');
  await expect(edges).toHaveCount(50);
  await expect(input('Note')).toHaveCount(50);
  await expect(input('Note').last()).toHaveValue(note);
  await expect(input('Size')).toHaveCount(47);
  await expect(page.getByText('Size · Needs review')).toHaveCount(3);
  await expect(edges.last()).toContainText('Other');
  await expect(edges.last()).toContainText('Owns');
  if(host==='browser'){
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThan(25);
  }
  await edges.first().locator('.la-review').getByRole('button',{name:'Set value'}).click();
  await edges.first().getByLabel('Size',{exact:true}).fill('4');
  await edges.nth(1).getByRole('button',{name:'Use default'}).click();
  await click('Save');
  await expect(button('Edit')).toBeVisible();
  const file=pathFor(source);
  const saved=parseDoc(file,await readFile(join(root,file))).relations;
  expect(saved[0]).toEqual({...relations[0],attributes:{size:4}});
  expect(saved[1].attributes?.size).toBeUndefined();
  expect(saved.slice(2)).toEqual(relations.slice(2));
});

test('node, list and canvas menus target the caller and list scope clamps paging',async({fixture:{root,page}})=>{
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
  await canvas.click({button:'right',position:{x:100,y:110}});
  await page.getByRole('menuitem',{name:'Create entity'}).click();
  await expect(input('Entity name')).toHaveValue('');
  await click('Cancel');await click('Discard');
  await button('Child 0').press('Shift+F10');
  await page.getByRole('menuitem',{name:'Add relation'}).click();
  await expect(input('Entity name')).toHaveValue('Child 0');
  await expect(input('Relation type')).toBeVisible();
  await click('Cancel');await click('Discard');
  await click('Entity list');
  await page.locator('.la-node-list').getByRole('button',{name:'Anchor'}).click({button:'right'});
  await page.getByRole('menuitem',{name:'Add relation'}).click();
  await expect(input('Entity name')).toHaveValue('Anchor');
  await expect(input('Relation type')).toBeVisible();
  await click('Cancel');await click('Discard');
  await page.locator('.la-node-list').getByRole('button',{name:'Next',exact:true}).click();
  await click('Graph scope');
  await page.getByRole('combobox',{name:'Categories'}).click();
  await page.getByRole('option',{name:'more'}).click();
  await expect(page.locator('.la-node-list').getByRole('button',{name:'Child 0'})).toBeVisible();
  expect(invalidQueries).toEqual([]);
});

test('repair input keeps a prefix identical to the invalid raw integer',async({fixture:{root,page}})=>{
  const {click,input}=controls(page);
  await write(root,{kind:'category',id:'items',name:'Items',lore:2,body:'',
    attributes:[{key:'amount',name:'Amount',type:'integer',min:10}]});
  await write(root,{kind:'entity',id:'a',name:'Apple',category:'items',lore:2,body:'',attributes:{amount:1}});
  await click('Apple');
  await click('Edit');
  await click('Set value');
  await input('Amount').pressSequentially('15');
  await expect(input('Amount')).toHaveValue('15');
  await click('Save');
  await expect(page.getByRole('heading',{name:'Apple'})).toBeVisible();
  await click('Table');
  await expect(page.getByRole('gridcell',{name:'Apple · Amount'})).toHaveText('15');
});

test('nested reset in a draft previews the published member default',async({fixture:{root,page}})=>{
  const {click,button}=controls(page);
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
  await click('Table');
  const cell=page.getByRole('gridcell',{name:'Apple · Stats'});
  await expect(cell).toHaveText('{"score":8}');
  await cell.press('Enter');
  await click('Use default');
  await expect(cell).toHaveText('{"score":5}');
  await click('Save');
  await expect(button('Edit')).toBeVisible();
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
    const {button,click,input}=controls(page);
    const list=collection==='list';
    const field={key:'sizes',name:'Sizes',type:collection,...(list?{items:'integer'}:{values:'number'})};
    await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:'',attributes:[field]});
    const original={lore:2,kind:'entity',id:'a',name:'Apple',category:'items',body:'',
      attributes:{sizes:list?[0,1,0]:{small:0,large:1}}};
    await write(root,original);
    const file=pathFor(original);
    const saved=async()=>parseDoc(file,await readFile(join(root,file)));
    const first=input(list?'Item 1':'small'),second=input(list?'Item 2':'large');
    await click('Apple');
    await click('Edit');
    await input('Article source').fill('Unrelated edit');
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
    await expect(button('Save')).toBeDisabled();
    await page.getByText('Sizes',{exact:true}).click();
    await expect(second).toHaveCount(0);
    await page.keyboard.press('Control+s');
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await saved()).toEqual(original);
    await click('Wiki');
    await expect(second).toHaveValue('');
    await expect(button('Save')).toBeDisabled();
    await second.pressSequentially(list?'35':'2.5');
    await click('Save');
    await expect(button('Edit')).toBeVisible();
    expect((await saved()).attributes.sizes).toEqual(list?[-12,35,0]:{small:-12,large:2.5});
    await click('Edit');
    await first.fill('');
    await click('Remove '+(list?'Item 1':'small'));
    await click('Save');
    await expect(button('Edit')).toBeVisible();
    expect((await saved()).attributes.sizes).toEqual(list?[35,0]:{large:2.5});
  });
}

test('Undo and Use default keep inherited JSON absent and preserve Redo',async({fixture:{page,root}})=>{
  const {button,click,input}=controls(page);
  await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:'',attributes:[
    {key:'payload',name:'Request JSON',type:'text',default:'{"original":true}'}]});
  await write(root,{lore:2,kind:'category',id:'food',name:'Food',body:'',parent:'items'});
  const original={lore:2,kind:'entity',id:'a',name:'Apple',category:'food',body:''};
  await write(root,original);
  await click('Apple');
  await click('Edit');
  const json=page.locator('.cm-content[aria-label="Request JSON"]');
  await expect(json).toHaveText('{"original":true}');
  await json.fill('{"override":42}');
  await click('Undo');
  await expect(json).toHaveText('{"original":true}');
  await expect(button('Redo')).toBeEnabled();
  await expect(button('Save')).toBeDisabled();
  await expect(button('Use default')).toHaveCount(0);
  await click('Redo');
  await expect(json).toHaveText('{"override":42}');
  await click('Use default');
  await expect(json).toHaveText('{"original":true}');
  await expect(button('Use default')).toHaveCount(0);
  await json.press('Control+z');
  await expect(json).toHaveText('{"original":true}');
  await input('Article source').fill('Only the article changes');
  await click('Save');
  await expect(button('Edit')).toBeVisible();
  const file=pathFor(original);
  expect(parseDoc(file,await readFile(join(root,file))).attributes?.payload).toBeUndefined();
});

test('nested templates agree in preview, inspector, Wiki and Table after publication',async({fixture:{page,root}})=>{
  const {click,input,button}=controls(page);
  await write(root,{lore:2,kind:'type',id:'offer',name:'Offer',body:'',display:'{price.amount}',attributes:[
    {key:'price',name:'Price',type:'composite',attributes:[
      {key:'amount',name:'Amount',type:'decimal',precision:2},
      {key:'currency',name:'Currency',type:'text'}]}]});
  await write(root,{lore:2,kind:'category',id:'items',name:'Items',body:'',attributes:[
    {key:'quote',name:'Quote',type:'offer'}]});
  await write(root,{lore:2,kind:'entity',id:'a',name:'Apple',category:'items',body:'',
    attributes:{quote:{price:{amount:'1250.0',currency:'GBP'}}}});
  await click('Apple');
  await click('Schema');
  await input('Data types').check();
  await click('Offer');
  const dialog=page.getByRole('dialog',{name:'Edit type'});
  await dialog.getByLabel('Appearance').check();
  await input('Display template').fill('{price.amount} {price.currency}');
  await input('Sample Amount').fill('1250.0');
  await input('Sample Currency').fill('GBP');
  await expect(page.getByRole('status',{name:'Display preview'})).toHaveText('1,250.00 GBP');
  await click('Review changes');
  await click('Confirm changes');
  await expect(button('Edit')).toBeVisible();
  await expect(page.getByRole('complementary')).toContainText('1,250.00 GBP');
  await click('Open in Wiki');
  await expect(page.getByRole('article')).toContainText('1,250.00 GBP');
  await click('Table');
  await expect(page.getByRole('gridcell',{name:'Apple · Quote'})).toHaveText('1,250.00 GBP');
});
