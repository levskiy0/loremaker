import {test,expect,stored} from './session';
import {dirname,join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

const put=async(root:string,items:Record<string,unknown>[])=>{for(const item of items){const file=join(root,pathFor(item));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(item))}};
async function seed(root:string){
  for(const item of [
    {kind:'type',id:'money',name:'Money',attributes:[{key:'amount',name:'Amount',type:'decimal'},{key:'currency',name:'Currency',type:'enum',options:['EUR','USD']}]},
    {kind:'category',id:'product',name:'Product',attributes:[
      {key:'purchase_price',name:'Purchase price',type:'money'},{key:'selling_price',name:'Selling price',type:'money'}]},
    {kind:'category',id:'book',name:'Book',parent:'product',attributes:[{key:'pages',name:'Pages',type:'integer'}]},
    {kind:'entity',id:'dune',category:'book',name:'Dune'}
  ]){
    const file=join(root,pathFor(item));
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,formatDoc({lore:2,...item,body:''}));
  }
}

test('Money reaches two attributes',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  await expect(page.getByRole('button',{name:'Dune',exact:true}).first()).toBeVisible();
  const before=await fixture.markdownFiles();
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const diagram=page.getByRole('region',{name:'Data model',exact:true});
  const money=diagram.getByRole('button',{name:'Data type Money'});
  await expect(money).toHaveCount(1);
  await expect(diagram.locator('svg .lg-line')).toHaveCount(3);
  // Two different fields leave the box at two different heights.
  const starts=await diagram.locator('svg .lg-line').evaluateAll(lines=>lines.map(line=>line.getAttribute('d')!.split(' C')[0]));
  expect(new Set(starts).size).toBe(3);
  await money.click();
  const side=page.getByRole('complementary',{name:'Data type Money'});
  await expect(side.getByRole('region',{name:'Used by'}).getByRole('listitem')).toContainText(['Purchase price','Selling price']);
  await side.getByRole('button',{name:'Product'}).first().click();
  await page.getByRole('complementary',{name:'Category Product'}).getByRole('region',{name:'Kinds'}).getByRole('button',{name:'Book'}).click();
  const book=page.getByRole('complementary',{name:'Category Book'});
  await expect(book.getByText('from Product')).toHaveCount(2);
  await expect(book.getByRole('region',{name:'Fields'}).locator('tr[data-field]')).toHaveCount(3);
  // The name, its icon and the type share the first line, even above a second line.
  for(const row of await book.locator('tr[data-field]').all()){
    const [name,icon,type]=await row.evaluate(row=>[row.querySelector('th :is(span,input)')!,row.querySelector('th svg')!,row.querySelector('td :is(.lk-current,span)')!].map(node=>{const box=node.getBoundingClientRect();return box.y+box.height/2}));
    expect(Math.abs(name-type)).toBeLessThan(1.5);
    expect(Math.abs(icon-type)).toBeLessThan(2);
  }
  await book.getByRole('button',{name:'Show around it'}).click();
  await expect(page.getByRole('heading',{name:'Around Book'})).toBeVisible();
  // The general thing stands before its kinds.
  const left=async(name:string)=>(await diagram.getByRole('button',{name:new RegExp('^Category '+name)}).boundingBox())!.x;
  expect(await left('Product')).toBeLessThan(await left('Book'));
  // The same panel as a record: same place, same width.
  const place=await book.boundingBox();
  await page.keyboard.press('Escape');await expect(book).toHaveCount(0);
  await page.getByRole('treeitem',{name:'Dune'}).click();
  const record=page.getByRole('complementary',{name:'Inspector'});
  await expect(record).toBeVisible();
  expect(await record.boundingBox()).toEqual(place);
  // Reading the schema never touches the project.
  expect(await fixture.markdownFiles()).toEqual(before);
});

test('a definition opens for editing in place and the picture follows the change',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  await expect(page.getByRole('button',{name:'Dune',exact:true}).first()).toBeVisible();
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const diagram=page.getByRole('region',{name:'Data model',exact:true});
  await diagram.getByRole('button',{name:/^Category Book/}).click();
  await page.locator('.la-side').getByRole('textbox',{name:'Name',exact:true}).fill('Printed book');
  await page.keyboard.press('Enter');
  await expect(diagram.getByRole('button',{name:/^Category Printed book/})).toBeVisible();
  await page.getByRole('button',{name:'Filter definitions'}).click();
  await page.getByRole('checkbox',{name:'Data types'}).click();
  await expect(diagram.getByRole('button',{name:'Data type Money'})).toHaveCount(0);
});

test('the panel of a definition is edited where it is read',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  const source=(id:string,kind='category')=>stored(root,{kind,id} as {id:string});
  await put(root,[{lore:2,kind:'category',id:'maker',name:'Makers',attributes:[],body:''},{lore:2,kind:'entity',id:'dune',category:'book',name:'Dune',attributes:{pages:412},body:''}]);
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const diagram=page.getByRole('region',{name:'Data model',exact:true});
  await diagram.getByRole('button',{name:/^Category Book/}).click();
  const book=page.locator('.la-side');
  // The heading, a field name and a type change in place. No form opens.
  await book.getByRole('textbox',{name:'Name',exact:true}).fill('Printed book');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await source('book')).name).toBe('Printed book');
  await expect(diagram.getByRole('button',{name:/^Category Printed book/})).toBeVisible();
  await book.getByRole('textbox',{name:'Name of Pages'}).fill('Page count');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await source('book')).attributes[0]).toEqual({key:'pages',name:'Page count',type:'integer'});
  await book.getByRole('textbox',{name:'New field'}).fill('Written by');
  await page.keyboard.press('Enter');
  await book.getByRole('combobox',{name:'Type of Written by'}).click();
  await page.getByRole('option',{name:/^Makers/}).click();
  await expect.poll(async()=>(await source('book')).attributes[1]).toEqual({key:'written_by',name:'Written by',type:'reference',target:'maker'});
  // Fields of the general category are shown, but belong to it.
  await expect(book.getByRole('textbox',{name:'Name of Purchase price'})).toHaveCount(0);
  // A change that records would notice is asked about, and undone in one step.
  await book.getByRole('button',{name:'Remove Page count'}).click();
  const question=page.getByRole('dialog');
  await expect(question).toContainText('1 record has a value here');
  // The record changes elsewhere while the question is open. That edit stays.
  const kept={...await stored(root,{kind:'entity',id:'dune',category:'book'} as {id:string}),body:'Read twice.\n'};
  await writeFile(join(root,pathFor(kept)),formatDoc(kept));
  await expect(page.locator('body')).toContainText('1 record has a value here');
  await page.waitForTimeout(1200);
  await question.getByRole('button',{name:'Remove field'}).click();
  await expect.poll(async()=>(await source('book')).attributes.length).toBe(1);
  // The value leaves with its field and comes back with it.
  const dune=async()=>(await stored(root,{kind:'entity',id:'dune',category:'book'} as {id:string})).attributes;
  await expect.poll(dune).toEqual({});
  expect((await stored(root,{kind:'entity',id:'dune',category:'book'} as {id:string})).body.trim()).toBe('Read twice.');
  await expect(book.getByRole('combobox',{name:'Type of Written by'})).toBeVisible();
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect.poll(async()=>(await source('book')).attributes.length).toBe(2);
  await expect.poll(dune).toEqual({pages:412});
  // Something in use cannot disappear by accident.
  await book.getByRole('button',{name:'Delete category'}).click();
  await expect(page.getByRole('status').filter({hasText:'Not saved'})).toBeVisible();
  await book.getByRole('combobox',{name:'Kind of'}).click();
  await page.getByRole('option',{name:'Makers',exact:true}).click();
  await expect.poll(async()=>(await source('book')).parent).toBe('maker');
});

test('everything about a category is changed in its panel, without a form',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  await put(root,[{lore:2,kind:'field',id:'stats',name:'Stats',attributes:[{key:'speed',name:'Speed',type:'integer'}],body:''}]);
  const book=()=>stored(root,{kind:'category',id:'book'});
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  await page.getByRole('region',{name:'Data model',exact:true}).getByRole('button',{name:/^Category Book/}).click();
  const panel=page.locator('.la-side');
  await expect(panel.getByRole('button',{name:'All settings'})).toHaveCount(0);
  // Typed text is saved when it is finished, not on every key.
  await panel.getByRole('button',{name:'Settings of Pages'}).click();
  const settings=panel.getByRole('group',{name:'Settings of Pages'});
  await settings.getByLabel('Maximum',{exact:true}).pressSequentially('900');
  expect((await book()).attributes[0].max).toBeUndefined();
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await book()).attributes[0].max).toBe(900);
  await settings.getByLabel('Unit').fill('pp');
  await page.keyboard.press('Escape');
  await expect(settings.getByLabel('Unit')).toHaveValue('');
  await expect(panel).toBeVisible();
  // A list waits for its first option.
  await panel.getByRole('textbox',{name:'New field'}).fill('Cover');
  await page.keyboard.press('Enter');
  await panel.getByRole('combobox',{name:'Type of Cover'}).click();
  await page.getByRole('option',{name:'Choice',exact:true}).click();
  const cover=panel.getByRole('group',{name:'Settings of Cover'});
  await expect(cover).toContainText('Add an option');
  await cover.getByRole('textbox',{name:'Options'}).fill('Hard,Soft');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await book()).attributes[1]).toEqual({key:'cover',name:'Cover',type:'enum',options:['Hard','Soft']});
  await cover.getByRole('button',{name:'Move Cover up'}).click();
  await expect.poll(async()=>(await book()).attributes.map((field:{key:string})=>field.key)).toEqual(['cover','pages']);
  // Fields inside a field unfold too.
  await panel.getByRole('combobox',{name:'Type of Cover'}).click();
  await page.getByRole('option',{name:'Group of fields',exact:true}).click();
  await cover.getByRole('textbox',{name:'New inner field'}).fill('Artist');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await book()).attributes[0].attributes).toEqual([{key:'artist',name:'Artist',type:'text'}]);
  await cover.getByRole('button',{name:'Edit Artist'}).click();
  await cover.getByLabel('Field name').fill('Drawn by');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await book()).attributes[0].attributes[0].name).toBe('Drawn by');
  // The page layout, the shared fields and the icon.
  await panel.getByRole('radio',{name:/^Profile/}).check();
  await expect.poll(async()=>(await book()).presentation?.kind).toBe('profile');
  await panel.getByRole('combobox',{name:'Includes'}).click();
  await page.getByRole('option',{name:'Stats'}).click();
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('row',{name:/Speed/})).toContainText('from Stats');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Each step is one step back.
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect.poll(async()=>(await book()).bundles).toBeUndefined();
  expect((await book()).presentation.kind).toBe('profile');
});

test('a relation, a list and a data type are edited in the same panel',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  await put(root,[{lore:2,kind:'relation',id:'wrote',name:'Wrote',body:''},{lore:2,kind:'type',id:'size',name:'Size',type:'enum',options:['S'],body:''}]);
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const diagram=page.getByRole('region',{name:'Data model',exact:true}),panel=page.locator('.la-side');
  const open=(name:RegExp)=>diagram.getByRole('button',{name}).focus().then(()=>page.keyboard.press('Enter'));
  await open(/^Relation Wrote/);
  await panel.getByLabel('Read backwards').fill('Written by');
  await panel.getByRole('switch',{name:'Prevent cycles'}).check();
  await expect.poll(()=>stored(root,{kind:'relation',id:'wrote'})).toMatchObject({inverse:'Written by',acyclic:true});
  await open(/^Data type Size/);
  await panel.getByRole('textbox',{name:'Options'}).fill('M');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await stored(root,{kind:'type',id:'size'})).options).toEqual(['S','M']);
  await open(/^Data type Money/);
  // A template with a mistake is shown as one and never reaches the project.
  await panel.getByLabel('Display template').fill('{amount} {cur}');
  await page.keyboard.press('Enter');
  await expect(panel).toContainText('Use only the field paths');
  await panel.getByLabel('Display template').fill('{amount} {currency}');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await stored(root,{kind:'type',id:'money'})).display).toBe('{amount} {currency}');
});

test('the data model is handled like the graph',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const diagram=page.getByRole('region',{name:'Data model',exact:true}),book=diagram.getByRole('button',{name:/^Category Book/}),product=diagram.getByRole('button',{name:/^Category Product/});
  const at=async(item=book)=>(await item.boundingBox())!;
  await expect(book).toBeVisible();
  const first=await at(),grab={x:first.x+first.width/2,y:first.y+14};
  // The wheel zooms, and what is under the pointer stays there.
  await page.mouse.move(grab.x,grab.y);
  await page.mouse.wheel(0,-240);
  await expect.poll(async()=>(await at()).width).toBeGreaterThan(first.width*1.2);
  const near=await at(),scale=near.width/first.width;
  expect(Math.abs(near.x+near.width/2-grab.x)).toBeLessThan(2);
  expect(Math.abs(near.y+14*scale-grab.y)).toBeLessThan(2);
  await page.mouse.wheel(0,240);
  await expect.poll(async()=>Math.abs((await at()).width-first.width)).toBeLessThan(1);
  // The right button moves the sheet, even when it starts on a box, and opens no menu.
  const still=await at(product);
  await page.mouse.down({button:'right'});await page.mouse.move(grab.x+40,grab.y+30,{steps:3});await page.mouse.move(grab.x+90,grab.y+60,{steps:3});await page.mouse.up({button:'right'});
  expect((await at()).x-first.x).toBeCloseTo(90,0);
  expect((await at(product)).y-still.y).toBeCloseTo(60,0);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.la-side')).toHaveCount(0);
  // The left button takes one box along with its arrows. The rest stays.
  const lines=async()=>diagram.locator('svg .lg-line').evaluateAll(list=>list.map(line=>line.getAttribute('d')));
  const drawn=await lines(),before=await at(),other=await at(product);
  await page.mouse.move(before.x+60,before.y+14);await page.mouse.down();await page.mouse.move(before.x+90,before.y+60,{steps:3});await page.mouse.move(before.x+130,before.y+94,{steps:3});await page.mouse.up();
  expect((await at()).x-before.x).toBeCloseTo(70,0);expect((await at()).y-before.y).toBeCloseTo(80,0);
  expect(await at(product)).toEqual(other);
  expect(await lines()).not.toEqual(drawn);
  await expect(page.locator('.la-side')).toHaveCount(0);
  // It stands there after a look at another page, until the sheet is arranged.
  const view=page.getByRole('group',{name:'Project view'});
  await view.getByRole('button',{name:'Wiki'}).click();
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const gap=async()=>{const a=await at(),b=await at(product);return Math.round((a.y-b.y)/a.width*100)};
  await expect.poll(gap).toBe(Math.round((before.y+80-other.y)/before.width*100));
  await diagram.getByRole('button',{name:'Arrange automatically'}).click();
  await expect.poll(gap).toBe(Math.round((before.y-other.y)/before.width*100));
  // A plain right click offers what can be done here.
  await book.click({button:'right'});
  await expect(page.getByRole('menuitem')).toContainText(['Open','Show around it']);
  await page.keyboard.press('Escape');
  await page.mouse.click(grab.x,(await at(product)).y+(await at(product)).height+140,{button:'right'});
  await page.getByRole('menuitem',{name:'New category'}).click();
  await expect(page.getByRole('dialog').or(page.locator('.la-side')).first()).toBeVisible();
});

test('the tools of the data model stand where the tools of the graph stand',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  const rail=page.getByRole('toolbar',{name:'Board tools'}),zoom=page.locator('.la-zoom');
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Graph'}).click();
  await expect(rail).toBeVisible();
  const [left,corner]=[(await rail.boundingBox())!,(await zoom.boundingBox())!];
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  await expect(page.getByRole('region',{name:'Data model',exact:true})).toBeVisible();
  const now=(await rail.boundingBox())!;
  expect([now.x,now.width]).toEqual([left.x,left.width]);
  expect(await zoom.boundingBox()).toEqual(corner);
  await expect(page.locator('.lp-head')).toHaveCount(0);
  await expect(page.locator('.la-stats')).toHaveText('3 definitions · 3 links');
  await rail.getByRole('button',{name:'Filter definitions'}).click();
  await page.getByRole('checkbox',{name:'Data types'}).click();
  await expect(page.locator('.la-stats')).toHaveText('2 definitions · 1 link');
});

test('a panel that opens on the right leaves the rest of the screen where it was',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  for(const width of [1200,1280,1440,1700]){
    await page.setViewportSize({width,height:900});
    await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
    await expect(page.locator('.lg-node').first()).toBeVisible();
    const places=()=>page.evaluate(()=>Object.fromEntries(['.ls-dock','.ls-modes button:last-child','.la-rail','.la-stats','.lg-node'].map(name=>{
      const box=document.querySelector(name)!.getBoundingClientRect();
      return [name,[box.x,box.y,box.width,box.height].map(Math.round)];
    })));
    await page.waitForTimeout(100);
    const before=await places();
    await page.locator('.lg-node').first().click({position:{x:20,y:12}});
    await expect(page.locator('.la-side')).toBeVisible();
    await page.waitForTimeout(100);
    const after=await places();
    // Between two panels of a small window the names of the views lose their icons.
    if(width===1200)for(const name of ['.ls-dock','.ls-modes button:last-child']){before[name].length=after[name].length=2;before[name][0]=after[name][0]=0}
    // A chosen box may come out from under the panel, but never otherwise.
    const right=await page.locator('.la-side').evaluate(node=>node.getBoundingClientRect().left);
    if(before['.lg-node'][0]+before['.lg-node'][2]>right-24)delete (before as any)['.lg-node'],delete (after as any)['.lg-node'];
    expect(after,'at '+width).toEqual(before);
    await page.getByRole('button',{name:'Close panel'}).click();
    await page.waitForTimeout(100);
  }
});
