import {test,expect,stored} from './session';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function put(root:string,docs:Doc[]){for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}}

test('a number keeps its unit in view and steps by buttons and arrow keys without moving',async({fixture:{page,root}})=>{
  const hero=make('entity','mara',{name:'Mara',category:'people',attributes:{height:180,rate:'0.30'}});
  await put(root,[make('category','people',{name:'People',attributes:[{key:'height',name:'Height',type:'integer',unit:'cm',min:0,max:185},{key:'rate',name:'Rate',type:'decimal',precision:2},{key:'motto',name:'Motto',type:'text'}]}),hero]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  const row=page.locator('.li-inspector').getByRole('row').filter({has:page.getByRole('rowheader',{name:'Height'})}),unit=row.getByText('cm').last();
  const before=await row.boundingBox(),chip=await unit.boundingBox();
  await row.getByRole('button',{name:'Edit Height'}).click();
  const field=row.getByRole('textbox',{name:'Height'});
  expect(await row.boundingBox()).toEqual(before);
  expect(await unit.boundingBox()).toEqual(chip);
  await field.press('ArrowUp');await field.press('ArrowUp');await field.press('ArrowDown');
  await expect(field).toHaveValue('181');
  await row.getByRole('button',{name:'Increase Height'}).click();
  await expect(field).toHaveValue('182');
  await expect(field).toBeFocused();
  // Ten at once, but never past the limit.
  await field.press('Shift+ArrowUp');
  await expect(field).toHaveValue('185');
  await expect(row.getByRole('button',{name:'Increase Height'})).toBeDisabled();
  await field.press('Enter');
  await expect.poll(async()=>(await stored(root,hero)).attributes).toEqual({height:185,rate:'0.30'});
  // The buttons also work on a value that is only being read.
  const rate=page.locator('.li-inspector').getByRole('row').filter({has:page.getByRole('rowheader',{name:'Rate'})});
  await rate.hover();await rate.getByRole('button',{name:'Increase Rate'}).click();
  await expect(rate.getByRole('textbox',{name:'Rate'})).toHaveValue('1.30');
  await rate.getByRole('textbox',{name:'Rate'}).press('Enter');
  await expect.poll(async()=>(await stored(root,hero)).attributes.rate).toBe('1.30');
});
test('a relation is a small table whose cells save by themselves',async({fixture:{page,root}})=>{
  const hero=make('entity','mara',{name:'Mara',category:'people'});
  await put(root,[make('category','people',{name:'People'}),hero,make('entity','ivar',{name:'Ivar',category:'people'}),make('entity','nera',{name:'Nera',category:'people'}),
    make('relation','knows',{name:'Knows',attributes:[{key:'verb',name:'Verb',type:'text'},{key:'years',name:'Years',type:'integer',unit:'y'}]})]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  const links=async()=>((await stored(root,hero)).relations??[]).map(({id:_,...edge}:Doc)=>edge),panel=page.locator('.li-inspector');
  await panel.getByRole('button',{name:'Add relation'}).click();
  const fresh=panel.getByRole('group',{name:'New relation'});
  await fresh.getByRole('combobox',{name:'Relation type'}).click();
  await page.getByRole('option',{name:'Knows'}).click();
  await fresh.getByRole('combobox',{name:'Target'}).click();
  await page.getByRole('option',{name:/^Ivar/}).click();
  const target=(id:string)=>({project:expect.any(String),id});
  await expect.poll(links).toEqual([expect.objectContaining({type:'knows',target:target('ivar')})]);
  const link=panel.getByRole('group',{name:'Relation',exact:true});
  await link.getByRole('button',{name:'Edit Verb'}).click();
  await link.getByRole('textbox',{name:'Verb'}).fill('trusts');
  await link.getByRole('textbox',{name:'Verb'}).press('Enter');
  await link.getByRole('radio',{name:'4'}).check({force:true});
  await link.getByRole('combobox',{name:'Target'}).click();
  await page.getByRole('option',{name:/^Nera/}).click();
  await expect.poll(links).toEqual([expect.objectContaining({type:'knows',target:target('nera'),weight:4,attributes:{verb:'trusts'}})]);
  await expect(page.getByRole('button',{name:'Done'})).toHaveCount(0);
  await panel.getByRole('button',{name:'Remove relation'}).click();
  await expect.poll(links).toEqual([]);
  await expect(link).toHaveCount(0);
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect.poll(links).toHaveLength(1);
});

test('on a phone the property table slides sideways and the names stay in sight',async({fixture:{page,root}})=>{
  const hero=make('entity','mara',{name:'Mara',category:'people',attributes:{height:180}});
  await put(root,[make('category','people',{name:'People',attributes:[{key:'height',name:'Height',type:'integer',unit:'cm'},{key:'motto',name:'Motto',type:'text'}]}),hero]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  await page.setViewportSize({width:390,height:844});
  const table=page.getByRole('table',{name:'Properties'}),name=table.getByRole('rowheader',{name:'Height'}),value=table.getByRole('button',{name:'Edit Height'});
  await table.scrollIntoViewIfNeeded();
  const frame=(await page.locator('.lp-frame[data-wide]').boundingBox())!;
  expect((await table.boundingBox())!.width).toBeGreaterThan(frame.width+100);
  expect((await value.boundingBox())!.width).toBeGreaterThan(120);
  const before=await name.boundingBox();
  await page.locator('.lp-frame[data-wide]').evaluate(node=>{node.scrollLeft=9999});
  expect(await name.boundingBox()).toEqual(before);
  const source=(await table.getByRole('cell',{name:'Set here'}).boundingBox())!;
  expect(source.x+source.width).toBeLessThanOrEqual(frame.x+frame.width+1);
  // Only the table slides, never the page.
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('the name is typed in the heading itself, which keeps its place, size and letters',async({fixture:{page,root}})=>{
  const hero=make('entity','mara',{name:'Mara',category:'people'});
  await put(root,[make('category','people',{name:'People'}),hero]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  const name=page.getByLabel('Entity name',{exact:true});
  for(const [view,next] of [['Graph','Mara of the salt port'],['Wiki','Mara']]){
    await page.getByRole('button',{name:view,exact:true}).click();
    const look=()=>name.evaluate(node=>{const {x,y,height}=node.getBoundingClientRect(),{font,letterSpacing}=getComputedStyle(node);return [x,y,height,font,letterSpacing].join()});
    const before=await look();
    await name.click();
    await expect(name).toBeFocused();
    expect(await look()).toBe(before);
    await name.fill(next);
    await page.keyboard.press('Enter');
    await expect.poll(async()=>(await stored(root,hero)).name).toBe(next);
  }
  // Pasted lines become one name, and an empty name is never saved.
  await name.click();await page.keyboard.press('ControlOrMeta+a');
  await name.evaluate(node=>{const data=new DataTransfer();data.setData('text/plain','Mara\nVey');node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))});
  await expect(name).toHaveText('Mara Vey');
  await page.keyboard.press('Escape');
  await expect(name).toHaveText('Mara');
  await name.fill('');
  await page.keyboard.press('Enter');
  await expect(name).toHaveText('Mara');
  expect((await stored(root,hero)).name).toBe('Mara');
});
