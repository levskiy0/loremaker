import {test,expect,stored} from './session';
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import type {Page} from 'playwright/test';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function put(root:string,docs:Doc[]){for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}}
const swords=make('category','swords',{name:'Swords',attributes:[{key:'metal',name:'Metal',type:'text'},{key:'grade',name:'Grade',type:'enum',options:['Fine','Plain']}]});
const sabre=make('entity','sabre',{name:'Sabre',category:'swords',attributes:{metal:'Steel',grade:'Plain'}});
const world=[swords,sabre,make('category','materials',{name:'Materials'}),make('category','places',{name:'Places'}),make('entity','wood',{name:'Wood',category:'materials'}),make('entity','mine',{name:'Deep mine',category:'places'}),make('relation','found',{name:'Found in'})];
async function pick(page:Page,name:string,text:string,option:string){
  await page.locator('.li-inspector').getByRole('combobox',{name,exact:true}).click();
  await page.getByRole('searchbox',{name:'Search '+name}).fill(text);
  await page.getByRole('option',{name:option}).click();
}
async function named(root:string,name:string){
  for(const file of await readdir(root,{recursive:true}))if(file.endsWith('.md')){
    const doc=parseDoc(file,await readFile(join(root,file)).catch(()=>''));
    if(doc?.name===name)return doc as Doc;
  }
}

test('a list grows from the cell, and a closed list never takes a stray word',async({fixture:{page,root}})=>{
  await put(root,world);
  await page.getByRole('treeitem',{name:'Sabre'}).click();
  await pick(page,'Grade','fi','Fine');
  await expect.poll(async()=>(await stored(root,sabre)).attributes.grade).toBe('Fine');
  await page.locator('.li-inspector').getByRole('combobox',{name:'Grade'}).click();
  await page.getByRole('searchbox',{name:'Search Grade'}).fill('Royal');
  await expect(page.getByRole('option')).toHaveText(['Add “Royal” to the list']);
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await stored(root,sabre)).attributes.grade).toBe('Royal');
  expect((await stored(root,swords)).attributes[1].options).toEqual(['Fine','Plain','Royal']);
});

test('a text field becomes a list of records or own words, and nothing written before is lost',async({fixture:{page,root}})=>{
  await put(root,[{...swords,attributes:[swords.attributes[0],{key:'grade',name:'Grade',type:'enum',options:['Fine','Plain']}]},...world.slice(1)]);
  await page.getByRole('treeitem',{name:'Sabre'}).click();
  // The field itself says how it is filled.
  await page.locator('.li-inspector').getByRole('button',{name:'Set up Metal'}).click();
  // The settings unfold in the panel of the category, over the record.
  const field=page.locator('.la-side').getByRole('group',{name:'Settings of Metal'});
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await field.getByText('List or own text').click();
  await field.getByText('Records',{exact:true}).click();
  await field.getByRole('combobox',{name:'Target categories'}).click();
  await page.getByRole('option',{name:'Materials'}).click();
  await page.keyboard.press('Escape');
  await expect.poll(async()=>(await stored(root,swords)).attributes[0]).toEqual({key:'metal',name:'Metal',type:'reference',target:['materials'],open:true});
  await page.keyboard.press('Escape');
  await expect(page.locator('.la-side')).toHaveCount(0);
  const cell=page.locator('.li-inspector').getByRole('row').filter({has:page.getByRole('rowheader',{name:'Metal'})});
  await expect(cell).toContainText('Steel');
  expect((await stored(root,sabre)).attributes.metal).toBe('Steel');
  await pick(page,'Metal','bone','Use “bone”');
  await expect.poll(async()=>(await stored(root,sabre)).attributes.metal).toBe('bone');
  await pick(page,'Metal','woo','Wood');
  await expect.poll(async()=>(await stored(root,sabre)).attributes.metal?.id).toBe('wood');
  // A new material is a real record: it has an article and links of its own.
  await pick(page,'Metal','Adamant','Add “Adamant” to the list');
  await expect(cell).toContainText('Adamant');
  await expect.poll(async()=>(await named(root,'Adamant'))?.category).toBe('materials');
  const id=(await named(root,'Adamant'))!.id;
  await expect.poll(async()=>(await stored(root,sabre)).attributes.metal?.id).toBe(id);
  await cell.getByRole('button',{name:'Open Adamant'}).click();
  await expect(page.getByLabel('Entity name',{exact:true})).toHaveText('Adamant');
  await page.getByRole('textbox',{name:'Description'}).fill('Mined only in the deep.');
  await page.getByRole('button',{name:'Add relation'}).click();
  for(const [name,option] of [['Relation type','Found in'],['Target','Deep mine']]){
    await page.getByRole('combobox',{name,exact:true}).click();await page.getByRole('option',{name:option}).click();
  }
  await expect.poll(async()=>{const doc=await named(root,'Adamant');return [doc?.description,doc?.relations?.[0]?.target.id]}).toEqual(['Mined only in the deep.','mine']);
});
test('opening a list to own words keeps its usual value',async({fixture:{page,root}})=>{
  const list={key:'grade',name:'Grade',type:'enum',options:['Fine','Plain'],default:'Plain'};
  await put(root,[{...swords,attributes:[swords.attributes[0],list]},...world.slice(1)]);
  await page.getByRole('treeitem',{name:'Sabre'}).click();
  await page.locator('.li-inspector').getByRole('button',{name:'Set up Grade'}).click();
  const field=page.locator('.la-side').getByRole('group',{name:'Settings of Grade'});
  await field.getByText('List or own text').click();
  await expect.poll(async()=>(await stored(root,swords)).attributes[1]).toEqual({...list,open:true});
});
test('every setting of a property looks like a field and the unit is typed in place',async({fixture:{page,root}})=>{
  const weight={key:'weight',name:'Weight',type:'integer',unit:'g',min:0};
  await put(root,[{...swords,attributes:[weight]},{...sabre,attributes:{weight:900}}]);
  await page.getByRole('treeitem',{name:'Sabre'}).click();
  await page.locator('.li-inspector').getByRole('button',{name:'Set up Weight'}).click();
  const settings=page.locator('.la-side').getByRole('group',{name:'Settings of Weight'}),unit=settings.getByLabel('Unit');
  await page.mouse.move(2,2);
  // The frame of a word and of a number is drawn on the same line, before anyone points at it.
  const frame=(node:Element)=>{const box=(node.closest('.lk-number')??node).getBoundingClientRect(),style=getComputedStyle(node.closest('.lk-number')??node);
    return {x:Math.round(box.x),right:Math.round(box.right),height:Math.round(box.height),shadow:style.boxShadow,fill:style.backgroundColor}};
  const like=await settings.getByRole('spinbutton',{name:'Minimum'}).evaluate(frame);
  expect(like.shadow).not.toBe('none');
  expect(await unit.evaluate(frame)).toEqual(like);
  await unit.click();
  await page.keyboard.press('ControlOrMeta+a');await page.keyboard.type('kg');await page.keyboard.press('Enter');
  await expect.poll(async()=>(await stored(root,swords)).attributes[0]).toEqual({...weight,unit:'kg'});
  // Two open panels leave a narrow board. Its buttons still stand clear of each other.
  const modes=(await page.locator('.ls-modes').boundingBox())!,create=(await page.locator('.ls-tools').getByRole('button',{name:'Create'}).boundingBox())!;
  expect(modes.x+modes.width).toBeLessThanOrEqual(create.x);
  await expect(page.locator('.lk-unit').filter({hasText:'kg'}).first()).toBeAttached();
});

test('an answer about an earlier choice neither closes an open list nor brings the old value back',async({fixture:{page,root}},info)=>{
  test.skip(info.project.name!=='browser','the desktop app has no requests to hold');
  test.setTimeout(60000);
  const items=make('category','swords',{name:'Swords',attributes:[{key:'metal',name:'Metal',type:'reference',target:['materials'],open:true}]});
  await put(root,[items,make('entity','sabre',{name:'Sabre',category:'swords',attributes:{metal:'Steel'}}),...world.slice(2)]);
  await page.getByRole('treeitem',{name:'Sabre'}).click();
  const box=page.locator('.li-inspector').getByRole('combobox',{name:'Metal',exact:true}),search=page.getByRole('searchbox',{name:'Search Metal'});
  await expect(box).toHaveText('Steel');
  // On a slow machine the answer about the first choice comes after the second
  // one was made, and before the second one is stored.
  let holding=false;
  await page.route('**/api/v2/*',async route=>{
    const wait=/commit/.test(route.request().url())?holding?4000:0:700;
    try{const response=wait>=4000?undefined:await route.fetch();await new Promise(done=>setTimeout(done,wait));await (response?route.fulfill({response}):route.continue())}catch{/* The page has moved on. */}
  });
  await pick(page,'Metal','bone','Use “bone”');
  await expect.poll(async()=>(await stored(root,world[1])).attributes.metal,{timeout:20000}).toBe('bone');
  holding=true;
  await pick(page,'Metal','horn','Use “horn”');
  await expect(box).toHaveText('horn');
  await page.evaluate(()=>{
    const cell=document.querySelector('.li-inspector tr[data-row="metal"]')!,seen=(window as any).shown=new Set<string>();
    const look=()=>{seen.add(cell.querySelector('[role=combobox] .lk-current')?.textContent??'nothing');requestAnimationFrame(look)};look();
  });
  await box.click();
  await search.fill('Adam');
  await expect.poll(async()=>(await stored(root,world[1])).attributes.metal,{timeout:20000}).toBe('horn');
  await page.waitForTimeout(4000);
  await expect(search).toHaveValue('Adam');
  expect(await page.evaluate(()=>[...(window as any).shown])).toEqual(['horn']);
});
