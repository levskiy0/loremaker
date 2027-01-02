import {test,expect,stored,openRecords,readSaved} from './session';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import type {Page} from 'playwright/test';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function put(root:string,docs:Doc[]){for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}}

test('a number shows its unit until it is typed and steps by buttons and arrow keys without moving',async({fixture:{page,root}})=>{
  const hero=make('entity','mara',{name:'Mara',category:'people',attributes:{height:180,rate:'0.30'}});
  await put(root,[make('category','people',{name:'People',attributes:[{key:'height',name:'Height',type:'integer',unit:'cm',min:0,max:185},{key:'rate',name:'Rate',type:'decimal',precision:2},{key:'motto',name:'Motto',type:'text'}]}),hero]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  const row=page.locator('.li-inspector').getByRole('row').filter({has:page.getByRole('rowheader',{name:'Height'})}),unit=row.locator('.lk-unit:visible');
  const before=await row.boundingBox();
  await expect(unit).toHaveText('cm');
  await row.getByRole('button',{name:'Edit Height'}).click();
  const field=row.getByRole('textbox',{name:'Height'});
  expect(await row.boundingBox()).toEqual(before);
  await expect(unit).toHaveCount(0);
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
  for(const [view,now,next] of [['Graph','Mara','Mara of the salt port'],['Wiki','Mara of the salt port','Mara']]){
    await page.getByRole('button',{name:view,exact:true}).click();
    // The file is written a moment before the screen hears of it.
    await expect(name).toHaveText(now);
    const look=()=>name.evaluate(node=>{const {x,y,height}=node.getBoundingClientRect(),{font,letterSpacing}=getComputedStyle(node);return [x,y,height,font,letterSpacing].join()});
    // The panel may still be arriving. Measure once it rests.
    let before='';
    await expect.poll(async()=>{const last=before;before=await look();return before===last}).toBe(true);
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

test('keys typed into a name are letters, never commands',async({fixture:{page,root}})=>{
  const hero=make('entity','mara',{name:'Mara',category:'people'});
  await put(root,[make('category','people',{name:'People'}),hero]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  const name=page.getByLabel('Entity name',{exact:true}),connect=page.getByRole('button',{name:'Connect',exact:true});
  await name.click();await page.keyboard.press('ControlOrMeta+a');
  // On a board "/" opens search, C starts a link and Space drags the board.
  await page.keyboard.type('c / v');
  await expect(name).toBeFocused();
  await expect(page.getByRole('combobox',{name:'Search records and commands'})).toHaveCount(0);
  await expect(connect).toHaveAttribute('aria-pressed','false');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await stored(root,hero)).name).toBe('c / v');
});

test('the table names the unit next to the number and drops it while the cell is typed',async({fixture:{page,root}})=>{
  await put(root,[make('category','people',{name:'People',attributes:[{key:'height',name:'Height',type:'integer',unit:'cm'},{key:'friend',name:'Friend',type:'reference'}]}),
    make('entity','mara',{name:'Mara',category:'people',attributes:{height:180,friend:{project:parseDoc('project.md',await readSaved(join(root,'project.md'))).id,id:'ivar'}}}),make('entity','ivar',{name:'Ivar',category:'people'})]);
  await openRecords(page);
  await page.getByRole('navigation',{name:'Categories'}).getByRole('button',{name:/^People/}).click();
  const cell=page.getByRole('gridcell',{name:'Mara · Height'}),before=await cell.boundingBox();
  await expect(cell.locator('.lk-unit')).toHaveText('cm');
  await expect(page.getByRole('gridcell',{name:'Ivar · Height'}).locator('.lk-unit')).toHaveCount(0);
  // Database marks stay with databases.
  await expect(page.getByRole('gridcell',{name:'Mara · Name'})).not.toContainText('FK');
  await cell.dblclick();
  await expect(cell.getByRole('textbox')).toBeFocused();
  await expect(cell.locator('.lk-unit')).toHaveCount(0);
  expect(await cell.boundingBox()).toEqual(before);
});

// Where the letters stand and how they look, read the same way before and while typing.
const letters=(node:Element)=>{
  const input=node.querySelector('input'),words=node.querySelector('[contenteditable] p')??node.querySelector('.lr-value,.li-value'),style=getComputedStyle(input??words!);
  let x:number,y:number;
  if(input){const box=input.getBoundingClientRect();x=box.x+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth);y=box.y+box.height/2}
  else{const range=document.createRange();range.selectNodeContents(words!);const box=range.getBoundingClientRect();x=box.x;y=box.y+box.height/2}
  return {x,y,font:style.fontSize+' '+style.fontWeight+' '+style.fontFamily,digits:style.fontVariantNumeric,color:style.color,spacing:style.letterSpacing};
};
test('typing in a cell moves nothing: the same letters stand in the same place',async({fixture:{page,root}})=>{
  const fields=[{key:'height',name:'Height',type:'integer',unit:'cm'},{key:'motto',name:'Motto',type:'text'},{key:'price',name:'Price',type:'decimal'}];
  const hero=make('entity','mara',{name:'Mara',category:'people',attributes:{height:1181,motto:'Never late'}});
  await put(root,[make('category','people',{name:'People',attributes:fields}),hero]);
  await openRecords(page);
  await page.getByRole('navigation',{name:'Categories'}).getByRole('button',{name:/^People/}).click();
  async function still(cell:ReturnType<Page['locator']>,open:()=>Promise<void>,empty=false){
    const box=await cell.boundingBox(),before=await cell.evaluate(letters);
    await open();
    await expect(cell.getByRole('textbox')).toBeFocused();
    expect(await cell.boundingBox()).toEqual(box);
    const after=await cell.evaluate(letters);
    expect(Math.abs(after.x-before.x)).toBeLessThan(.6);expect(Math.abs(after.y-before.y)).toBeLessThanOrEqual(1);
    if(!empty)expect({...after,x:0,y:0}).toEqual({...before,x:0,y:0});
    // No frame, and no text painted over as selected.
    expect(await cell.getByRole('textbox').evaluate((input:HTMLInputElement)=>[getComputedStyle(input).outlineStyle,getComputedStyle(input).boxShadow,input.matches('input')?input.selectionStart===input.selectionEnd:getSelection()!.isCollapsed])).toEqual(['none','none',true]);
    await page.keyboard.press('Escape');
  }
  for(const [name,empty] of [['Height'],['Motto'],['Price',true]] as [string,boolean?][]){
    const cell=page.getByRole('gridcell',{name:'Mara · '+name});
    await still(cell,()=>cell.dblclick(),empty);
  }
  const cell=page.getByRole('gridcell',{name:'Mara · Motto'});
  // The caret stands at the letter that was pointed at.
  await cell.dblclick({position:{x:13,y:18}});
  await page.keyboard.type('Almost ');
  await page.keyboard.press('Enter');
  // From the first frame after saving, the old text never comes back.
  const seen=await cell.evaluate(node=>new Promise<string[]>(done=>{const list:string[]=[];const until=performance.now()+900;const look=()=>{const input=node.querySelector('input');list.push(input?input.value:node.textContent!);performance.now()<until?requestAnimationFrame(look):done([...new Set(list)])};look()}));
  expect(seen).toEqual(['Almost Never late']);
  await cell.click();
  const panel=page.locator('.li-inspector');
  // The letters of another system have other heights, and still nothing moves.
  for(const font of ['','Times New Roman','Courier New','Georgia','Verdana']){
    if(font)await page.addStyleTag({content:'body,body *{font-family:"'+font+'"!important}'});
    for(const [name,empty] of [['Height'],['Motto'],['Price',true]] as [string,boolean?][]){
      const row=panel.getByRole('row').filter({has:page.getByRole('rowheader',{name})}),value=row.getByRole('cell').first();
      await still(value,()=>row.getByRole('button',{name:'Edit '+name}).click(),empty);
    }
  }
});
test('while a save settles the table keeps its columns and tools, and the panel keeps the field just opened',async({fixture:{page,root}})=>{
  const fields=[{key:'height',name:'Height',type:'integer',unit:'cm'},{key:'motto',name:'Motto',type:'text'}];
  await put(root,[make('category','people',{name:'People',attributes:fields}),make('entity','mara',{name:'Mara',category:'people',attributes:{height:181,motto:'Never late'}})]);
  await openRecords(page);
  await page.getByRole('navigation',{name:'Categories'}).getByRole('button',{name:/^People/}).click();
  const cell=page.getByRole('gridcell',{name:'Mara · Motto'}),panel=page.locator('.li-inspector');
  await cell.click();
  const height=panel.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Height'})});
  await expect(height.getByRole('button',{name:'Edit Height'})).toBeVisible();
  await page.evaluate(()=>{
    const seen=new Set<string>(),names=['.lr-grid th','.lr-tools button','.lr-actions button','.ls-tools button','.ls-dock button','.lb-add','.ls-name svg'];
    (window as any).sizes=()=>[...seen];
    const look=()=>{seen.add(names.map(name=>document.querySelectorAll(name).length).join());requestAnimationFrame(look)};look();
  });
  for(const words of ['One','Two','Three']){
    await cell.dblclick();await page.keyboard.press('ControlOrMeta+a');await page.keyboard.type(words);await page.keyboard.press('Enter');
    await height.getByRole('button',{name:'Edit Height'}).click();
    const field=height.getByRole('textbox');
    await expect(field).toBeFocused();
    await expect.poll(async()=>(await stored(root,{kind:'entity',id:'mara',category:'people'} as {id:string}) as Record<string,any>).attributes.motto).toBe(words);
    // The table reads its rows again about now. The field stays under the hands.
    await page.waitForTimeout(1200);
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
  }
  expect(await page.evaluate(()=>(window as any).sizes())).toHaveLength(1);
});
