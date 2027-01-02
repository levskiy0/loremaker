import {expect,fling,savedFile,stored,test,openRow,shown,unfold} from './session';
import type {Page} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

type At=[number,number];
// The project of the fixture has an id of its own. Here it is called atlas.
const own=async(root:string)=>/^id: (.+)$/m.exec(await readFile(join(root,'project.md'),'utf8'))![1].replace(/^['"]|['"]$/g,'');
async function read<T>(root:string,doc:object){const id=await own(root);return JSON.parse(JSON.stringify(await stored(root,doc as never)).replaceAll(JSON.stringify(id),'"atlas"')) as T}
async function seed(root:string,docs:Record<string,unknown>[]){
  const id=await own(root);
  await Promise.all(docs.map(async raw=>{
    const doc=JSON.parse(JSON.stringify(raw).replaceAll('"atlas"',JSON.stringify(id)));
    const path=join(root,pathFor(doc));
    await mkdir(join(path,'..'),{recursive:true});
    await writeFile(path,formatDoc({lore:2,body:'',...doc}));
  }));
}
const project='atlas',ref=(id:string)=>({project,id});
const sheet=(id:string,name:string,drawing:object,order=1)=>({kind:'sheet',id,name,order,view:{mode:'drawing',layout:'manual'},drawing});
const place=(id:string,name:string,more={})=>({kind:'entity',id,name,category:'places',...more});
const categories=[{kind:'category',id:'places',name:'Places'},{kind:'category',id:'items',name:'Items',attributes:[{key:'length',name:'Length',type:'number',unit:'m',min:0},{key:'weight',name:'Weight',type:'integer',unit:'kg'}]}];
const box=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];

// The header offers the drawing of a chosen record. Without one a command leads to the map.
async function mode(page:Page){
  const own=page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Drawing',exact:true});
  if(await own.count()){await own.click();return}
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('Switch to Drawing');
  await page.getByRole('option',{name:'Switch to Drawing'}).click();
}
const shapes=(page:Page)=>page.locator('.dw-shape');
const shape=(page:Page,id:string)=>page.locator('.dw-shape[data-shape="'+id+'"]');
const chosen=(page:Page)=>page.locator('.dw-shape[data-selected]');
// Where a point of the sheet is on the screen right now.
const spot=(page:Page,at:At)=>page.locator('.dw-main .dw-svg>g').evaluate((node,[x,y])=>{const to=(node as SVGGElement).getScreenCTM()!;return [to.a*x+to.e,to.d*y+to.f] as [number,number]},at);
async function tap(page:Page,at:At,options={}){const [x,y]=await spot(page,at);await page.mouse.move(x,y);await page.mouse.click(x,y,options)}
async function drag(page:Page,from:At,to:At){
  const [a,b]=[await spot(page,from),await spot(page,to)];
  await page.mouse.move(...a);await page.mouse.down();await page.mouse.move((a[0]+b[0])/2,(a[1]+b[1])/2,{steps:4});await page.mouse.move(...b,{steps:4});await page.mouse.up();
}
const tool=(page:Page,name:string)=>page.getByRole('toolbar',{name:'Drawing tools'}).getByRole('button',{name:new RegExp('^'+name)}).click();
const kept=async(root:string,id:string)=>(await read<{drawing:{shapes:Record<string,any>[],sheets:Record<string,any>[],relation?:string}}>(root,{kind:'sheet',id})).drawing;
const undo=(page:Page)=>page.getByRole('button',{name:'Undo last change'}).click();
const inspector=(page:Page)=>page.locator('.la-inspector');
const column=(page:Page)=>page.getByRole('complementary',{name:'Parts of the drawing'});
const sheetRow=(page:Page,name:string)=>column(page).locator('ul:is([aria-label=Floors],[aria-label=Views]) .dw-to').filter({has:page.getByText(name,{exact:true})});
const onSheet=(page:Page,name:string)=>sheetRow(page,name).click();
const beside=(page:Page,name:string)=>page.getByRole('region',{name:'Side view '+name});

const world=sheet('world','World',{unit:'m',category:'places',grid:{step:1},sheets:[{id:'map',name:'Map',kind:'plan'}],shapes:[
  {id:'land',type:'area',look:'land',sheet:'map',points:box(0,0,100,60)},{id:'port',type:'place',sheet:'map',at:[20,30],ref:ref('port')},{id:'mine',type:'place',sheet:'map',at:[70,30],ref:ref('mine')}]});

test('a world is started, a place gets a name and a record, and a road becomes a relation',async({fixture:{page,root}})=>{
  await seed(root,[...categories,place('port','Port')]);
  await mode(page);
  await page.getByRole('button',{name:/^Territory/}).click();
  await expect(page.getByRole('heading',{name:'An empty sheet'})).toBeVisible();
  await tool(page,'Place');
  await tap(page,[-6,0]);
  const name=page.getByRole('textbox',{name:'Name of the shape'});
  await expect(name).toBeFocused();
  // A name that is already a record finds it.
  await name.fill('port');
  await page.getByRole('button',{name:/^Port/}).click();
  await expect(inspector(page)).toContainText('Port');
  await page.keyboard.press('Escape');
  await tool(page,'Place');
  await tap(page,[6,0]);
  await name.fill('Salt mine');
  await page.getByRole('combobox',{name:'New records go to'}).click();
  await page.getByRole('option',{name:'Places'}).click();
  await page.getByRole('button',{name:/^Create “Salt mine”/}).click();
  await expect(page.locator('.dw-name',{hasText:'Salt mine'})).toBeVisible();
  await expect(page.getByRole('treeitem',{name:'Salt mine'})).toBeVisible();
  await page.keyboard.press('Escape');

  await tool(page,'Line');
  await tap(page,[-6,0]);await tap(page,[0,-3]);await tap(page,[6,0]);
  await page.keyboard.press('Enter');
  await page.getByRole('option',{name:'New relation: Road to'}).click();
  await page.getByRole('button',{name:'Done'}).click();
  const port=()=>stored(root,{kind:'entity',id:'port',category:'places'} as never) as Promise<never>;
  await expect.poll(async()=>((await port() as {relations?:unknown[]}).relations??[]).length).toBe(1);
  // The same road is a line of the graph and of the article.
  await openRow(page,'Port');
  await expect(inspector(page)).toContainText('Salt mine');
  // One step back takes the road and its relation together. The line itself was drawn before.
  await undo(page);
  await expect.poll(async()=>((await port() as {relations?:unknown[]}).relations??[]).length).toBe(0);
});

test('a road is deleted with its relation or without it',async({fixture:{page,root}})=>{
  const link={from:ref('port'),to:ref('mine'),edge:'way'};
  await seed(root,[...categories,{kind:'relation',id:'road',name:'Road to'},place('port','Port',{relations:[{id:'way',type:'road',target:ref('mine'),weight:5}]}),place('mine','Mine'),
    {...world,drawing:{...world.drawing,relation:'road',shapes:[...(world.drawing as {shapes:object[]}).shapes,{id:'way-line',type:'line',sheet:'map',points:[[20,30],[45,20],[70,30]],link}]}}]);
  await mode(page);
  await tap(page,[45,20]);
  await expect(shape(page,'way-line')).toHaveAttribute('data-selected');
  await page.keyboard.press('Backspace');
  await page.getByRole('button',{name:'Only the line'}).click();
  await expect(shape(page,'way-line')).toHaveCount(0);
  const edges=async()=>((await stored(root,{kind:'entity',id:'port',category:'places'} as never) as never as {relations:unknown[]}).relations??[]).length;
  await expect.poll(async()=>(await kept(root,'world')).shapes.length).toBe(3);
  expect(await edges()).toBe(1);
  await undo(page);
  await expect(shape(page,'way-line')).toHaveCount(1);
  await tap(page,[45,20]);
  await page.keyboard.press('Backspace');
  await page.getByRole('button',{name:'The line and the relation'}).click();
  await expect.poll(edges).toBe(0);
  await undo(page);
  await expect.poll(edges).toBe(1);
  await expect(shape(page,'way-line')).toHaveCount(1);
});

test('a place opens from the inside, and the path leads back',async({fixture:{page,root}})=>{
  await seed(root,[...categories,place('port','Port'),place('mine','Mine'),world]);
  await mode(page);
  const [x,y]=await spot(page,[20,30]);
  await page.mouse.dblclick(x,y);
  await page.getByRole('dialog',{name:'Draw Port'}).getByRole('button',{name:/^Building/}).click();
  const path=page.getByRole('navigation',{name:'Where it lies'});
  await expect(path).toContainText('World');
  await expect(page.getByRole('button',{name:/^Room/})).toBeVisible();
  await path.getByRole('button',{name:'World'}).click();
  await expect(shape(page,'mine')).toBeVisible();
  await expect(shape(page,'port')).toHaveAttribute('data-selected');
  // The place is in sight already, so the map stays where it is.
  await page.waitForTimeout(200);
  expect((await spot(page,[20,30])).map(Math.round)).toEqual([x,y].map(Math.round));
  // Now it has an inside, so the second time it simply opens.
  await page.mouse.dblclick(...await spot(page,[20,30]));
  await expect(path).toContainText('World');
  await expect(page.locator('.dw-sheets')).toContainText('Floor 1');
  // The mode follows the record that is open. The mine is only marked on the map.
  await openRow(page,'Mine');
  await page.getByRole('button',{name:'Graph',exact:true}).click();
  await mode(page);
  await expect(shape(page,'mine')).toHaveAttribute('data-selected');
  await expect(page.getByRole('status')).toContainText('has no drawing of its own');
});

test('shapes are drawn by hand, by number and in steps, and every step comes back',async({fixture:{page,root}})=>{
  await seed(root,[...categories,sheet('plan','Plan',{unit:'m',grid:{step:1},sheets:[{id:'one',name:'One',kind:'plan',level:0,height:3}],shapes:[{id:'floor',type:'room',sheet:'one',points:box(0,0,20,12),name:'Hall'}]})]);
  await mode(page);
  await tool(page,'Wall');
  await tap(page,[2,2]);
  // A typed length goes toward the pointer.
  const [x,y]=await spot(page,[9,2]);await page.mouse.move(x,y);
  await page.keyboard.type('7,5');await page.keyboard.press('Enter');
  await expect(page.locator('.dw-draft circle')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.locator('.dw-draft')).toHaveCount(0);
  await tap(page,[2,2]);await page.mouse.move(x,y);await page.keyboard.type('7.5');await page.keyboard.press('Enter');await page.keyboard.press('Enter');
  await expect.poll(async()=>(await kept(root,'plan')).shapes.at(-1)).toMatchObject({type:'wall',points:[[2,2],[9.5,2]]});
  await tool(page,'Thing');
  await drag(page,[4,5],[7,7]);
  await expect.poll(async()=>(await kept(root,'plan')).shapes.at(-1)).toMatchObject({type:'item',at:[5.5,6],size:[3,2]});
  // One click repeats the last size.
  await tap(page,[13,8]);
  await expect.poll(async()=>(await kept(root,'plan')).shapes.at(-1)).toMatchObject({type:'item',at:[13,8],size:[3,2]});
  await tool(page,'Door');
  await tap(page,[5,2.1]);
  await expect.poll(async()=>(await kept(root,'plan')).shapes.at(-1)).toMatchObject({type:'door',turn:0});
  expect((await kept(root,'plan')).shapes.at(-1)!.at[1]).toBe(2);
  await page.keyboard.press('v');
  await drag(page,[13,8],[15,9]);
  await expect.poll(async()=>(await kept(root,'plan')).shapes.find(item=>item.type==='item'&&item.at[0]===15)?.at).toEqual([15,9]);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async()=>(await kept(root,'plan')).shapes.some(item=>item.at?.[0]===16)).toBe(true);
  await page.keyboard.press('ControlOrMeta+d');
  await expect(shapes(page)).toHaveCount(6);
  await expect(chosen(page)).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect(shapes(page)).toHaveCount(5);
  // Back through delete, copy, arrow and move.
  for(const count of [6,5,5,5]){await undo(page);await expect(shapes(page)).toHaveCount(count)}
  await expect.poll(async()=>(await kept(root,'plan')).shapes.some(item=>item.type==='item'&&item.at[0]===13)).toBe(true);
});

// Steps made while a save is under way leave together in the next one.
test('a copy that is deleted before it was saved still comes back step by step',async({fixture:{page,root}},info)=>{
  // The desktop app saves without the network, so nothing can be held back there.
  test.skip(info.project.name==='electron');
  await seed(root,[...categories,sheet('plan','Plan',{unit:'m',grid:{step:1},sheets:[{id:'one',name:'One',kind:'plan'}],shapes:[{id:'box',type:'item',sheet:'one',at:[5,5],size:[3,2]}]})]);
  await mode(page);
  await tap(page,[5,5]);
  await expect(chosen(page)).toHaveCount(1);
  let release=()=>{},held=0;
  const gate=new Promise<void>(done=>{release=done});
  await page.route(/api\/v2\/commit/,async route=>{held++;await gate;await route.continue()});
  await page.keyboard.press('ArrowRight');
  await expect.poll(()=>held).toBe(1);
  await page.keyboard.press('ControlOrMeta+d');
  await expect(shapes(page)).toHaveCount(2);
  await page.keyboard.press('Backspace');
  await expect(shapes(page)).toHaveCount(1);
  release();
  await expect.poll(async()=>(await kept(root,'plan')).shapes[0].at).toEqual([6,5]);
  await undo(page);
  await expect(shapes(page)).toHaveCount(2);
  await undo(page);
  await expect(shapes(page)).toHaveCount(1);
  await expect.poll(async()=>(await kept(root,'plan')).shapes.map(shape=>shape.at)).toEqual([[6,5]]);
  await undo(page);
  await expect.poll(async()=>(await kept(root,'plan')).shapes.map(shape=>shape.at)).toEqual([[5,5]]);
});

test('a corner is pulled, added and bent',async({fixture:{page,root}})=>{
  await seed(root,[...categories,sheet('plan','Plan',{unit:'m',grid:{step:1},sheets:[{id:'one',name:'One',kind:'plan'}],shapes:[{id:'land',type:'area',sheet:'one',points:box(0,0,20,12)}]})]);
  await mode(page);
  const points=async()=>(await kept(root,'plan')).shapes[0].points;
  await tap(page,[10,6]);
  await drag(page,[20,12],[24,14]);
  await expect.poll(points).toEqual([[0,0],[20,0],[24,14],[0,12]]);
  await drag(page,[10,0],[10,-3]);
  await expect.poll(points).toEqual([[0,0],[10,-3],[20,0],[24,14],[0,12]]);
  await page.getByRole('button',{name:'Bend',exact:true}).click();
  await drag(page,[0,6],[-3,6]);
  await expect.poll(async()=>(await points()).at(-1)[2]).toBeCloseTo(.5,1);
});

const house=sheet('house','House',{unit:'m',grid:{step:1},sheets:[{id:'low',name:'Low',kind:'plan',level:0,height:3},{id:'high',name:'High',kind:'plan',level:3,height:3}],shapes:[
  {id:'hall',type:'room',sheet:'low',points:box(0,0,10,8),name:'Hall'},{id:'shell',type:'wall',sheet:'low',points:[[0,0],[10,0],[10,8],[0,8],[0,0]]},
  {id:'loft',type:'room',sheet:'high',points:box(0,0,10,8),name:'Loft'},{id:'chest',type:'item',sheet:'low',at:[4,4],size:[2,2],high:1,name:'Chest'}]});
test('a section is built from the plan and follows it',async({fixture:{page,root}})=>{
  await seed(root,[...categories,house]);
  await mode(page);
  const part=(id:string)=>page.locator('.dw-part[data-part="'+id+'"]').first();
  await page.getByRole('button',{name:'Add a view'}).click();
  await page.getByRole('menuitem',{name:'Cut through'}).click();
  // Two clicks are a whole line, nothing else has to be pressed.
  await tap(page,[0,4]);await tap(page,[10,4]);
  // The plan stays, what the line shows opens below it.
  await expect(sheetRow(page,'Low')).toHaveAttribute('aria-current','page');
  await expect(beside(page,'Section A')).toBeVisible();
  await expect(part('chest')).toHaveAttribute('x','3');
  await expect(part('chest')).toHaveAttribute('y','-1');
  await expect(part('loft')).toHaveAttribute('y','-6');
  await expect(page.locator('.dw-level')).toHaveText(['0 m','+3 m'].map(text=>new RegExp(text.replace('+','\\+'))));
  // What was built leads to where it is drawn, and follows it.
  const box=(await beside(page,'Section A').locator('[data-part=chest]').boundingBox())!;
  await page.mouse.click(box.x+box.width*.8,box.y+box.height/2);
  await expect(shape(page,'chest')).toHaveAttribute('data-selected');
  await expect(part('chest')).toHaveAttribute('data-selected');
  // The whole plan is in sight above its view.
  const sight=(await page.locator('.dw-main').boundingBox())!,hall=(await shape(page,'hall').boundingBox())!;
  expect(hall.y).toBeGreaterThanOrEqual(sight.y);expect(hall.y+hall.height).toBeLessThanOrEqual(sight.y+sight.height);
  // The line runs over the chest, and the chest that is chosen is moved, not the line.
  await drag(page,[3.3,4],[6.3,4]);
  await expect.poll(async()=>(await kept(root,'house')).shapes.find(item=>item.id==='chest')!.at).toEqual([7,4]);
  await expect(part('chest')).toHaveAttribute('x','6');
  // A part of its own lies on top and stays on this sheet.
  await page.getByRole('button',{name:'Open it alone'}).click();
  await expect(beside(page,'Section A')).toHaveCount(0);
  await expect(sheetRow(page,'Section A')).toHaveAttribute('aria-current','page');
  await tool(page,'Area');
  await drag(page,[2,-5],[8,-4]);
  await page.getByRole('textbox',{name:'Name of the shape'}).waitFor({state:'detached'});
  await expect.poll(async()=>(await kept(root,'house')).shapes.at(-1)!.sheet).toMatch(/^sheet-/);
  await onSheet(page,'Low');
  await expect(shapes(page)).toHaveCount(3);
});

const sword=sheet('sword-drawing','Sword',{of:ref('sword'),unit:'cm',grid:{step:1},sheets:[{id:'front',name:'Front',kind:'view'},{id:'side',name:'Side',kind:'view'}],shapes:[
  {id:'blade',type:'area',look:'steel',sheet:'front',points:box(0,0,6,80)},{id:'hilt',type:'area',look:'leather',sheet:'front',points:box(1,80,4,20)},{id:'size',type:'dimension',sheet:'front',from:[0,0],to:[0,80],offset:-12}]});
test('a size and a property of the record change together',async({fixture:{page,root}})=>{
  await seed(root,[...categories,{kind:'entity',id:'sword',name:'Sword',category:'items',attributes:{length:.8,weight:2}},sword]);
  const field=async()=>(await stored(root,{kind:'entity',id:'sword',category:'items'} as never) as never as {attributes:{length:number}}).attributes.length;
  await unfold(page,'Knowledge base');
  await page.locator('.lb-row[data-entity=sword]').click();
  await mode(page);
  await page.getByRole('button',{name:'Close'}).first().click();
  await tap(page,[-12,40]);
  const panel=page.getByRole('complementary',{name:/^Shape/});
  await page.getByRole('button',{name:'Link a property'}).click();
  const list=page.getByRole('dialog',{name:'Link a property'});
  await expect(list.getByRole('option',{name:'Weight'})).toBeDisabled();
  await list.getByRole('option',{name:'Length'}).click();
  // Drawn in centimetres, kept in metres.
  const length=panel.getByRole('spinbutton',{name:'Length'});
  await page.getByRole('button',{name:'Shape settings'}).click();
  await expect(length).toHaveValue('80');
  await length.fill('90');await length.press('Enter');
  await expect.poll(field).toBe(.9);
  const drawn=async()=>(await kept(root,'sword-drawing')).shapes;
  await expect.poll(async()=>(await drawn())[0].points[2][1]).toBe(90);
  // The hilt moves along with the end of the blade.
  expect((await drawn())[1].points[0][1]).toBe(90);
  await undo(page);
  await expect.poll(field).toBe(.8);
  await expect.poll(async()=>(await drawn())[0].points[2][1]).toBe(80);
  // Changed elsewhere, the drawing says so and waits.
  await unfold(page,'Knowledge base');
  await page.locator('.lb-row[data-entity=sword]').click();
  await inspector(page).getByRole('button',{name:'Edit Length'}).click();
  const own=inspector(page).getByRole('textbox',{name:'Length'});
  await own.fill('1.2');await own.press('Enter');
  await expect.poll(field).toBe(1.2);
  await expect(shape(page,'size')).toHaveAttribute('data-trouble');
  expect((await drawn())[0].points[2][1]).toBe(80);
  await page.getByRole('button',{name:'Close'}).first().click();
  await tap(page,[-12,40]);
  await page.getByRole('button',{name:/^Fit to 120/}).click();
  await expect.poll(async()=>(await drawn())[0].points[2][1]).toBe(120);
  await expect(shape(page,'size')).not.toHaveAttribute('data-trouble');
});

test('a deleted record leaves its shape and takes its marks along',async({fixture:{page,root}})=>{
  await seed(root,[...categories,place('port','Port'),place('mine','Mine'),world,
    {kind:'sheet',id:'board',name:'Board',order:2,view:{mode:'graph',layout:'manual'},placements:[{id:'one',ref:ref('mine'),x:0,y:0},{id:'two',ref:ref('port'),x:200,y:0}]}]);
  const row=page.getByRole('treeitem',{name:'Mine',exact:true});
  await row.hover();
  await page.getByRole('button',{name:'Actions for Mine',exact:true}).click();
  await page.getByRole('menuitem',{name:/^Delete/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^Delete/}).click();
  await expect(row).toHaveCount(0);
  await expect.poll(async()=>(await kept(root,'world')).shapes.find(item=>item.id==='mine')).toEqual({id:'mine',type:'place',sheet:'map',at:[70,30]});
  expect((await stored(root,{kind:'sheet',id:'board'} as never) as never as {placements:{id:string}[]}).placements.map(item=>item.id)).toEqual(['two']);
  await undo(page);
  await expect(row).toBeVisible();
  await expect.poll(async()=>(await kept(root,'world')).shapes.find(item=>item.id==='mine')!.ref).toEqual(ref('mine'));
});

test('a record is dragged from the structure onto the map',async({fixture:{page,root}})=>{
  await seed(root,[...categories,place('port','Port'),place('mine','Mine'),place('tower','Tower'),world]);
  await mode(page);
  const surface=page.locator('.dw-canvas .lg-surface'),frame=(await surface.boundingBox())!,[x,y]=await spot(page,[45,45]);
  await (await shown(page,'Tower')).dragTo(surface,{targetPosition:{x:x-frame.x,y:y-frame.y}});
  await expect.poll(async()=>(await kept(root,'world')).shapes.at(-1)).toMatchObject({type:'place',at:[45,45],ref:ref('tower')});
});

test('the check names what is wrong and leads to it, and a file goes to a game and back',async({fixture},info)=>{
  const {page,root}=fixture;
  await seed(root,[...categories,{...house,drawing:{...house.drawing,shapes:[...(house.drawing as {shapes:object[]}).shapes,{id:'crate',type:'item',sheet:'low',at:[4.5,4],size:[2,2],name:'Crate'}]}}]);
  await mode(page);
  await page.getByRole('button',{name:'Check the plan'}).click();
  const list=page.getByRole('complementary',{name:'Check of the plan'});
  await list.getByRole('button',{name:/Crate/}).first().click();
  await expect(chosen(page)).toHaveCount(2);
  await page.getByRole('button',{name:'More for the drawing'}).click();
  const path=info.outputPath('house.json');
  expect(await savedFile(fixture,()=>page.getByRole('menuitem',{name:'Export for a game'}).click(),path)).toBe('House.json');
  await page.keyboard.press('Backspace');
  await expect(shapes(page)).toHaveCount(2);
  await page.getByLabel('Drawing file').setInputFiles(path);
  await expect(shapes(page)).toHaveCount(4);
  await page.getByRole('button',{name:'More for the drawing'}).click();
  const picture=info.outputPath('house.svg');
  expect(await savedFile(fixture,()=>page.getByRole('menuitem',{name:'Save this sheet as a picture'}).click(),picture)).toBe('House - Low.svg');
  expect(await readFile(picture,'utf8')).toMatch(/^<svg[^]*Hall[^]*80 m²[^]*<\/svg>\s*$/);
});

test('the wheel comes closer, the right button moves the sheet and opens a menu',async({fixture:{page,root}})=>{
  await seed(root,[...categories,place('port','Port'),place('mine','Mine'),world]);
  await mode(page);
  const [x,y]=await spot(page,[45,45]),far=async()=>{const [a]=await spot(page,[0,0]),[b]=await spot(page,[10,0]);return b-a},old=await far();
  await page.mouse.move(x,y);await page.mouse.wheel(0,-400);
  await expect.poll(far).toBeGreaterThan(old*1.2);
  // The point under the pointer stays under it.
  expect((await spot(page,[45,45]))[0]).toBeCloseTo(x,0);
  await page.mouse.down({button:'right'});await page.mouse.move(x+80,y+40,{steps:5});await page.mouse.up({button:'right'});
  expect((await spot(page,[45,45]))[0]).toBeCloseTo(x+80,0);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await tap(page,[45,45],{button:'right'});
  await page.getByRole('menuitem',{name:'Add a place here'}).click();
  await expect(page.getByRole('textbox',{name:'Name of the shape'})).toBeFocused();
});

test('on a phone a sheet is read, moved and changed by touch',async({fixture:{page,root}})=>{
  await page.setViewportSize({width:390,height:844});
  await seed(root,[...categories,place('port','Port'),place('mine','Mine'),world]);
  await mode(page);
  await expect(shape(page,'port')).toBeVisible();
  const frame=(await page.locator('.dw-canvas').boundingBox())!;
  for(const at of [[0,0],[100,60]] as At[]){const [x,y]=await spot(page,at);expect(x).toBeGreaterThanOrEqual(0);expect(x).toBeLessThanOrEqual(390);expect(y).toBeGreaterThan(frame.y);expect(y).toBeLessThan(844)}
  const overlap=await page.evaluate(()=>{const [a,b]=['.dw-sheets','.la-rail'].map(name=>document.querySelector(name)!.getBoundingClientRect());return a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom});
  expect(overlap).toBe(false);
  await tap(page,[20,30]);
  await expect(inspector(page)).toContainText('Port');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a way goes on over the stairs, and another unit keeps every size',async({fixture:{page,root}})=>{
  await seed(root,[...categories,house]);
  await mode(page);
  await page.getByRole('button',{name:'More tools'}).click();
  await page.getByRole('menuitem',{name:/^Way on foot/}).click();
  await tap(page,[1,1]);await tap(page,[8,1]);
  await onSheet(page,'High');
  await expect(page.locator('.dw-draft circle').first()).toBeVisible();
  // The same spot one floor higher is a step of its own.
  await tap(page,[8,1]);await tap(page,[8,6]);
  await page.keyboard.press('Enter');
  const way=async()=>(await kept(root,'house')).shapes.find(item=>item.type==='route');
  await expect.poll(async()=>{const {points,sheets,sheet}=await way()??{};return {points,sheets,sheet}}).toEqual({points:[[1,1],[8,1],[8,1],[8,6]],sheets:['low','low','high','high'],sheet:undefined});
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  await expect(page.locator('[data-type=route] .dw-stop')).toHaveCount(2);
  await expect(page.locator('[data-type=route] .dw-else')).toHaveCount(1);
  await onSheet(page,'Low');
  await expect(page.locator('[data-type=route] .dw-stop')).toHaveCount(2);
  await page.getByRole('button',{name:'Settings of the drawing'}).click();
  await page.getByRole('combobox',{name:'Unit',exact:true}).click();
  await page.getByRole('option',{name:/^Centimet/}).click();
  await expect.poll(async()=>{const next=await kept(root,'house') as {unit?:string,shapes:Record<string,any>[],sheets:Record<string,any>[]};return [next.unit,next.shapes.find(item=>item.id==='chest')!.size,next.sheets[1].level]}).toEqual(['cm',[200,200],300]);
  await undo(page);
  await expect.poll(async()=>(await kept(root,'house')).shapes.find(item=>item.id==='chest')!.size).toEqual([2,2]);
});

test('the name of a drawing leads to its settings on the right, where it is changed',async({fixture:{page,root}})=>{
  await seed(root,[...categories,place('port','Port'),place('mine','Mine'),world]);
  await openRow(page,'World');
  const bar=page.locator('.lp-head[data-floating]');
  await expect(bar.getByRole('button',{name:'Rename page'})).toHaveCount(0);
  await bar.getByRole('heading',{level:1}).getByRole('button').click();
  const panel=page.getByRole('complementary',{name:'Settings of the drawing'});
  await panel.getByRole('textbox',{name:'Drawing name'}).fill('Archipelago');
  await page.keyboard.press('Enter');
  await expect(bar.getByRole('heading',{level:1})).toHaveText('Archipelago');
  await expect(page.getByRole('treeitem',{name:'Archipelago',exact:true})).toBeVisible();
  await panel.getByRole('textbox',{name:'Sheet name'}).fill('Islands');
  await page.keyboard.press('Enter');
  await expect(sheetRow(page,'Islands')).toBeVisible();
});
test('a picture lies below the sheet, and numbered places make its legend',async({fixture:{page,root}})=>{
  const spots=['Gate','Well','Tower'].map((name,i)=>({id:'n'+i,type:'place',look:'number',sheet:'map',at:[20+i*25,20+i*10],name}));
  await seed(root,[...categories,sheet('plan','Village',{unit:'m',category:'places',grid:{step:1},sheets:[{id:'map',name:'Map',kind:'plan'}],shapes:spots})]);
  await mode(page);
  await page.getByRole('button',{name:'Settings of the drawing'}).click();
  await page.getByRole('button',{name:'Choose a picture'}).click();
  const dialog=page.getByRole('dialog',{name:'Picture below the drawing'});
  await dialog.getByLabel('Image files').setInputFiles({name:'old map.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="#7a6a48"/><path d="M0 200Q200 120 400 220" stroke="#4a6a88" stroke-width="22" fill="none"/></svg>')});
  await expect(dialog).toHaveCount(0);
  const picture=page.locator('.dw-svg image');
  await expect(picture).toHaveAttribute('width','200');
  await page.getByLabel('Picture width',{exact:true}).fill('120');await page.keyboard.press('Enter');
  await expect(picture).toHaveAttribute('width','120');
  await expect.poll(async()=>(await kept(root,'plan')).sheets[0].base).toMatchObject({at:[0,0],width:120});
  const legend=column(page).getByRole('list',{name:'Places'}).getByRole('button');
  await expect(legend).toHaveText([/^1\s*Gate/,/^2\s*Well/,/^3\s*Tower/]);
  await legend.nth(2).click();
  await expect(shape(page,'n2')).toHaveAttribute('data-selected');
  await expect(page.locator('.dw-count')).toHaveText(['1','2','3']);
});

test('a record shows its drawing beside its text, or the map it stands on',async({fixture:{page,root}})=>{
  const inside=sheet('inside','Port plan',{of:ref('port'),unit:'m',grid:{step:1},sheets:[{id:'f',name:'Floor',kind:'plan'}],shapes:[{id:'hall',type:'room',sheet:'f',points:box(0,0,8,5),name:'Hall'}]},2);
  await seed(root,[...categories,place('port','Port'),place('mine','Mine'),world,inside]);
  const row=(name:string)=>page.getByRole('treeitem',{name,exact:true});
  await openRow(page,'Port');
  const mini=page.getByRole('button',{name:'Open the drawing Port plan'});
  await expect(mini.locator('[data-type=room]')).toHaveCount(1);
  const frame=(await mini.boundingBox())!,room=(await mini.locator('[data-type=room]').boundingBox())!;
  expect(room.x>=frame.x&&room.y>=frame.y&&room.x+room.width<=frame.x+frame.width&&room.y+room.height<=frame.y+frame.height).toBe(true);
  await mini.click();
  await expect(page.getByRole('navigation',{name:'Where it lies'})).toContainText('World');
  await expect(shape(page,'hall')).toBeVisible();
  await page.getByRole('button',{name:'Graph',exact:true}).click();
  await openRow(page,'Mine');
  const marked=page.getByRole('button',{name:'Marked on World'});
  await expect(marked).toBeVisible();
  // The line has as much air below as above, and its pin keeps the vertical of the text around it.
  const air=await marked.evaluate(node=>{const at=node.getBoundingClientRect(),next=node.nextElementSibling!,over=node.previousElementSibling!.getBoundingClientRect(),under=next.getBoundingClientRect();
    return {above:at.top-over.bottom,below:under.top-at.bottom,pin:node.querySelector('svg')!.getBoundingClientRect().left-under.left}});
  expect(air.below).toBeCloseTo(air.above,0);expect(air.below).toBeGreaterThan(6);expect(Math.abs(air.pin)).toBeLessThan(1.5);
  await marked.click();
  await expect(shape(page,'mine')).toHaveAttribute('data-selected');
});

test('an opening is pulled along a wall to any length, and its ends and the thickness of the wall follow the hand',async({fixture:{page,root}})=>{
  await seed(root,[...categories,sheet('plan','Plan',{unit:'m',grid:{step:.5},sheets:[{id:'one',name:'One',kind:'plan',level:0,height:3}],shapes:[
    {id:'north',type:'wall',sheet:'one',points:[[0,0],[16,0]],width:.3},{id:'east',type:'wall',sheet:'one',points:[[16,0],[16,10]],width:.3}]})]);
  await mode(page);
  const last=async()=>(await kept(root,'plan')).shapes.at(-1)!,one=async(id:string)=>(await kept(root,'plan')).shapes.find(item=>item.id===id)!;
  await tool(page,'Door');
  await drag(page,[2,0],[7,0]);
  await expect.poll(last).toMatchObject({type:'door',at:[4.5,0],turn:0,width:5});
  await drag(page,[16,3],[16,6]);
  await expect.poll(last).toMatchObject({type:'door',at:[16,4.5],turn:90,width:3});
  // One end is pulled, the other one stays.
  await page.keyboard.press('v');
  const gate=(await kept(root,'plan')).shapes.find(item=>item.width===5)!.id;
  await tap(page,[4.5,0]);
  await expect(shape(page,gate)).toHaveAttribute('data-selected');
  await drag(page,[7,0],[10,0]);
  await expect.poll(()=>one(gate)).toMatchObject({at:[6,0],width:8});
  await undo(page);
  await expect.poll(()=>one(gate)).toMatchObject({at:[4.5,0],width:5});
  // The wall is made thicker by its edge, and the others take the same from the menu.
  await tap(page,[13,0]);
  await expect(shape(page,'north')).toHaveAttribute('data-selected');
  const grip=(await page.locator('.dw-reach[data-hold="thick:0"]').boundingBox())!,to=await spot(page,[4,.5]);
  await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down();await page.mouse.move(to[0],to[1],{steps:6});await page.mouse.up();
  await expect.poll(async()=>(await one('north')).width).toBeCloseTo(1,1);
  await page.getByRole('button',{name:'More for the shape'}).click();
  await page.getByRole('menuitem',{name:'All walls this thick'}).click();
  await expect.poll(async()=>(await one('east')).width===(await one('north')).width).toBe(true);
});

test('a rock stands up to the ceiling in a section, and lava lies below the floor',async({fixture:{page,root}})=>{
  await seed(root,[...categories,sheet('cave','Cave',{unit:'m',grid:{step:1},sheets:[{id:'one',name:'One',kind:'plan',level:0,height:4},{id:'cut',name:'Section A',kind:'section',line:[[0,5],[30,5]]}],shapes:[
    {id:'rock',type:'area',look:'rock',sheet:'one',points:box(2,2,6,6)},{id:'pool',type:'area',look:'lava',sheet:'one',points:box(12,2,8,6),high:2}]})]);
  await mode(page);
  await onSheet(page,'Section A');
  const part=(id:string)=>page.locator('.dw-part[data-part="'+id+'"]').evaluate(node=>['x','y','width','height'].map(name=>Number(node.getAttribute(name))));
  await expect.poll(()=>part('rock')).toEqual([2,-4,6,4]);
  expect(await part('pool')).toEqual([12,0,8,2]);
  // The panel speaks of a depth, not of a height.
  await onSheet(page,'One');
  await tap(page,[16,3]);
  await page.getByRole('button',{name:'Shape settings'}).click();
  const depth=page.getByRole('spinbutton',{name:'Depth'});
  await expect(depth).toHaveValue('2');
  await depth.fill('3');await depth.press('Enter');
  await expect.poll(async()=>(await kept(root,'cave')).shapes.find(item=>item.id==='pool')!.high).toBe(3);
});

test('a shape pulled or drawn faster than the screen draws is kept whole',async({fixture:{page,root}})=>{
  await seed(root,[...categories,sheet('plan','Plan',{unit:'m',grid:{step:1},sheets:[{id:'one',name:'One',kind:'plan'}],shapes:[{id:'land',type:'area',sheet:'one',points:box(0,0,20,12)},{id:'wall',type:'wall',sheet:'one',points:[[0,-4],[20,-4]]}]})]);
  await mode(page);
  const all=async()=>(await kept(root,'plan')).shapes,thrown=async(from:At,to:At)=>{const [a,b]=[await spot(page,from),await spot(page,to)];await fling(page,{x:a[0],y:a[1]},{x:b[0]-a[0],y:b[1]-a[1]})};
  await tap(page,[10,6]);
  await expect(shape(page,'land')).toHaveAttribute('data-selected');
  await thrown([20,12],[24,14]);
  await expect.poll(async()=>(await all())[0].points).toEqual([[0,0],[20,0],[24,14],[0,12]]);
  await tool(page,'Thing');
  await thrown([4,5],[7,7]);
  await expect.poll(async()=>(await all()).at(-1)).toMatchObject({type:'item',at:[5.5,6],size:[3,2]});
});

test('a step back is on the sheet at once, and its file follows',async({fixture:{page,root}})=>{
  await seed(root,[...categories,sheet('plan','Plan',{unit:'m',grid:{step:1},sheets:[{id:'one',name:'One',kind:'plan'}],shapes:[
    {id:'land',type:'area',sheet:'one',points:box(0,0,20,12)},{id:'chest',type:'item',sheet:'one',at:[4,4],size:[2,2]},{id:'bench',type:'item',sheet:'one',at:[12,6],size:[2,2]}]})]);
  await mode(page);
  const at=(id:string)=>shape(page,id).evaluate(node=>node.firstElementChild!.getAttribute('transform')),spotOf=async(id:string)=>(await kept(root,'plan')).shapes.find(item=>item.id===id)?.at;
  const [chest,bench]=[await at('chest'),await at('bench')];
  await drag(page,[4,4],[6,8]);await expect.poll(()=>spotOf('chest')).toEqual([6,8]);
  await drag(page,[12,6],[15,3]);await expect.poll(()=>spotOf('bench')).toEqual([15,3]);
  await expect(page.getByRole('button',{name:'Undo last change'})).toBeEnabled();
  // Two steps back in one go. The time is taken in the page, from the press to the picture.
  const took=await page.evaluate(({chest,bench})=>new Promise<number[]>(done=>{
    const place=(id:string)=>document.querySelector('.dw-shape[data-shape="'+id+'"]')?.firstElementChild?.getAttribute('transform'),button=document.querySelector<HTMLButtonElement>('[aria-label="Undo last change"]')!,from=performance.now(),times:number[]=[];
    button.click();
    const look=()=>{
      if(!times.length&&place('bench')===bench){times.push(performance.now()-from);button.click()}
      if(times.length&&place('chest')===chest){times.push(performance.now()-from);done(times);return}
      if(performance.now()-from>15000)done(times);else requestAnimationFrame(look);
    };look();
  }),{chest,bench});
  expect(took).toHaveLength(2);
  expect(took[1]).toBeLessThan(400);
  await expect.poll(async()=>[await spotOf('chest'),await spotOf('bench')]).toEqual([[4,4],[12,6]]);
  expect([await at('chest'),await at('bench')]).toEqual([chest,bench]);
});

const tower=sheet('tower','Tower',{unit:'m',grid:{step:1},sheets:[{id:'low',name:'Ground',kind:'plan',level:0,height:3},{id:'high',name:'Attic',kind:'plan',level:3,height:3},{id:'deep',name:'Cellar',kind:'plan',level:-3,height:3},
  {id:'cut',name:'Section A',kind:'section',line:[[-2,4],[12,4]]},{id:'front',name:'Front',kind:'facade',line:[[-2,10],[12,10]]}],shapes:[
  {id:'hall',type:'room',sheet:'low',points:box(0,0,10,8),name:'Hall'},{id:'shell',type:'wall',sheet:'low',points:[[0,0],[10,0],[10,8],[0,8],[0,0]]},{id:'stairs',type:'lift',sheet:'low',at:[2,2],to:{sheet:'high'}},
  {id:'store',type:'item',sheet:'low',at:[7,2],size:[2,2],high:1,name:'Northern shelf',ref:ref('port')},{id:'table',type:'item',sheet:'low',at:[7,6],size:[2,1],high:1,name:'Southern table'},
  {id:'loft',type:'room',sheet:'high',points:box(0,0,10,8),name:'Loft'},{id:'trunk',type:'item',sheet:'high',at:[5,5],size:[1,1],name:'Old trunk'},{id:'well',type:'place',sheet:'deep',at:[5,5],name:'Well'}]});
const harbour=sheet('harbour','Harbour',{of:ref('port'),unit:'m',grid:{step:1},sheets:[{id:'pier',name:'Pier',kind:'plan'}],shapes:[{id:'boat',type:'place',sheet:'pier',at:[3,3],name:'Boat'}]},2);
async function openTower(page:Page,root:string){await seed(root,[...categories,place('port','Port'),tower,harbour]);await openRow(page,'Tower');await expect(shape(page,'hall')).toBeVisible()}

test('floors stand in their order beside the drawing and on it, and both lead to them',async({fixture:{page,root}})=>{
  await openTower(page,root);
  await expect(column(page).getByRole('list',{name:'Floors'}).getByRole('button')).toHaveText([/^Attic\+3 m$/,/^Ground0 m$/,/^Cellar-3 m$/]);
  const floor=page.getByRole('navigation',{name:'Floor'}).getByRole('button');
  await expect(floor).toHaveText([/^Attic/,/^Ground/,/^Cellar/]);
  await floor.nth(2).click();
  await expect(shape(page,'well')).toBeVisible();await expect(shapes(page)).toHaveCount(1);
  await expect(sheetRow(page,'Cellar')).toHaveAttribute('aria-current','page');
  await onSheet(page,'Attic');
  await expect(floor.first()).toHaveAttribute('aria-current','page');
  await expect(shape(page,'trunk')).toBeVisible();
  // A name is changed where it stands.
  await sheetRow(page,'Attic').dblclick();
  await page.getByRole('textbox',{name:'Sheet name'}).fill('Under the roof');await page.keyboard.press('Enter');
  await expect.poll(async()=>(await kept(root,'tower')).sheets.find(item=>item.id==='high')!.name).toBe('Under the roof');
  await expect(floor.first()).toContainText('Under the roof');
});
test('the list names every shape, finds them on all floors and goes inside',async({fixture:{page,root}})=>{
  await openTower(page,root);
  const row=(name:string)=>column(page).locator('ul .dw-to').filter({has:page.getByText(name,{exact:true})});
  // A row points at its shape on the sheet and says nothing twice.
  await row('Southern table').hover();await expect(page.locator('.dw-over')).toHaveCount(1);await expect(page.getByRole('tooltip')).toHaveCount(0);
  await row('Southern table').click();
  await expect(shape(page,'table')).toHaveAttribute('data-selected');await expect(row('Southern table')).toHaveAttribute('aria-current','true');
  await row('Hall').click({modifiers:['Shift']});
  await expect(chosen(page)).toHaveCount(2);
  // What is chosen on the sheet is found in the list.
  await tap(page,[5,5.8]);
  await expect(row('Hall')).toHaveAttribute('aria-current','true');await expect(row('Southern table')).not.toHaveAttribute('aria-current');
  await column(page).getByRole('searchbox',{name:'Filter shapes'}).fill('trunk');
  await expect(column(page).getByRole('list',{name:'Things'}).getByRole('button')).toHaveText([/Old trunk.*Attic/]);
  await row('Old trunk').click();
  await expect(shape(page,'trunk')).toHaveAttribute('data-selected');await expect(sheetRow(page,'Attic')).toHaveAttribute('aria-current','page');
  await column(page).getByRole('searchbox',{name:'Filter shapes'}).fill('');
  await onSheet(page,'Ground');
  // Stairs lead up, a record with a drawing of its own leads inside.
  await column(page).getByRole('button',{name:'Go to Attic'}).click();
  await expect(shape(page,'loft')).toBeVisible();
  await onSheet(page,'Ground');
  await column(page).getByRole('button',{name:'Go inside Port'}).click();
  await expect(shape(page,'boat')).toBeVisible();
});
test('the pointer is told what it is over and what a click does',async({fixture:{page,root}})=>{
  await openTower(page,root);
  const tip=page.getByRole('tooltip'),over=async(at:At)=>{const [x,y]=await spot(page,at);await page.mouse.move(x-4,y-4);await page.mouse.move(x,y)};
  await over([7,5.8]);await expect(tip).toHaveText('Southern tableThing');
  await over([2,1.5]);await expect(tip).toContainText('Double-click: go to Attic');
  await over([7,1.5]);await expect(tip).toContainText('Double-click: go inside Port');
  await expect(page.locator('.dw-over')).toHaveCount(1);
  // The mark at its name is a way in by itself.
  await expect(shape(page,'store')).not.toHaveAttribute('data-selected');
  await over([-2,4]);await expect(tip).toHaveText('Section ASide view AClick to see it');
  await over([-5,-3]);await expect(tip).toHaveCount(0);
  // While something is drawn nothing else speaks.
  await tool(page,'Wall');await over([7,5.8]);await expect(tip).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('[data-enter]').click();
  await expect(shape(page,'boat')).toBeVisible();
});
test('a side view opens under its plan, is moved on it, looks the other way and can be hidden',async({fixture:{page,root}})=>{
  await openTower(page,root);
  const line=async(id:string)=>(await kept(root,'tower')).sheets.find(item=>item.id===id)!.line;
  await expect(page.locator('.dw-view circle')).toHaveCount(4);
  await tap(page,[-2,4]);
  await expect(beside(page,'Section A')).toBeVisible();await expect(shape(page,'hall')).toBeVisible();
  const seen=beside(page,'Section A').locator('[data-part]');
  await expect(seen.and(page.locator('[data-part=store]'))).toHaveCount(1);await expect(seen.and(page.locator('[data-part=table]'))).toHaveCount(0);
  // The line looks up the sheet. Turned round, it shows what lies below it.
  await column(page).locator('.dw-row').filter({hasText:'Section A'}).click({button:'right'});
  await page.getByRole('menuitem',{name:'Look from the other side'}).click();
  await expect.poll(()=>line('cut')).toEqual([[12,4],[-2,4]]);
  await expect(seen.and(page.locator('[data-part=table]'))).toHaveCount(1);await expect(seen.and(page.locator('[data-part=store]'))).toHaveCount(0);
  // Its ends and the whole line are pulled by hand while its view is open.
  await drag(page,[12,4],[12,6]);
  await expect.poll(()=>line('cut')).toEqual([[12,6],[-2,4]]);
  await undo(page);await expect.poll(()=>line('cut')).toEqual([[12,4],[-2,4]]);
  await drag(page,[11,4],[11,5]);
  await expect.poll(()=>line('cut')).toEqual([[12,5],[-2,5]]);
  // Another line takes the same place. Its button puts it away.
  await column(page).getByRole('button',{name:'Show Front beside the plan'}).click();
  await expect(beside(page,'Front')).toBeVisible();await expect(beside(page,'Section A')).toHaveCount(0);
  const border=page.getByRole('separator',{name:'Resize the side view'}),tall=async()=>(await beside(page,'Front').boundingBox())!.height,old=await tall();
  await border.focus();await page.keyboard.press('ArrowUp');await page.keyboard.press('ArrowUp');
  await expect.poll(tall).toBeGreaterThan(old+30);
  await page.getByRole('button',{name:'Close the side view'}).click();
  await expect(beside(page,'Front')).toHaveCount(0);
  await page.getByRole('button',{name:'What is shown'}).click();
  await page.getByRole('switch',{name:'Lines of side views'}).click();
  await expect(page.locator('.dw-view')).toHaveCount(0);
});
test('the column is put away and comes back, and never lies over the sheet',async({fixture:{page,root}})=>{
  await openTower(page,root);
  const place=async()=>{const [a,b]=[await column(page).boundingBox(),await page.locator('.dw-canvas').first().boundingBox()];return b!.x-(a!.x+a!.width)};
  expect(await place()).toBeGreaterThanOrEqual(0);
  await column(page).getByRole('separator').focus();await page.keyboard.press('Shift+ArrowRight');
  expect(await place()).toBeGreaterThanOrEqual(0);
  const toggle=page.getByRole('button',{name:'Parts of the drawing'});
  await toggle.click();await expect(column(page)).toHaveCount(0);
  // Without it the sheets are still one click away.
  await page.getByRole('navigation',{name:'Sheets'}).getByRole('button',{name:'Front',exact:true}).click();
  await expect(page.locator('.dw-part').first()).toBeVisible();
  await page.reload();await openRow(page,'Tower');await expect(shape(page,'hall')).toBeVisible();await expect(column(page)).toHaveCount(0);
  await toggle.click();await expect(column(page)).toBeVisible();
  // On a phone it is a sheet from below, and a line leads straight to its view.
  await page.setViewportSize({width:390,height:844});
  await expect(column(page)).toHaveCount(0);
  await toggle.click();
  await column(page).getByText('Cellar',{exact:true}).click();
  await expect(shape(page,'well')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test('open water fills the sheet, and a map still answers where its shapes were drawn',async({fixture:{page,root}})=>{
  await seed(root,[...categories,place('port','Port'),sheet('sea','Sea',{unit:'km',grid:{step:1},sheets:[{id:'map',name:'Map',kind:'plan'}],shapes:[{id:'water',type:'area',look:'water',sheet:'map',points:box(0,0,60,40)},
    {id:'isle',type:'area',look:'land',sheet:'map',name:'Isle',points:[[20,10,.3],[30,10,.3],[30,20,.3],[20,20,.3]]},{id:'wood',type:'area',look:'forest',sheet:'map',points:[[22,12,.2],[27,12,.2],[27,17,.2],[22,17,.2]]},{id:'port',type:'place',sheet:'map',at:[30,15],ref:ref('port')},{id:'name',type:'text',sheet:'map',at:[8,6],text:'Glass Sea'}]})]);
  await openRow(page,'Sea');
  const canvas=(await page.locator('.dw-canvas').boundingBox())!,base=(await page.locator('.dw-base').boundingBox())!;
  expect(base.x).toBeLessThanOrEqual(canvas.x);expect(base.y).toBeLessThanOrEqual(canvas.y);expect(base.x+base.width).toBeGreaterThanOrEqual(canvas.x+canvas.width);expect(base.y+base.height).toBeGreaterThanOrEqual(canvas.y+canvas.height);
  await expect(page.locator('.dw-texture')).toHaveCount(1);
  await expect(page.locator('.dw-name[data-look=water]')).toHaveText('Glass Sea');
  await tap(page,[21,11]);await expect(shape(page,'isle')).toHaveAttribute('data-selected');
  await tap(page,[5,30]);await expect(shape(page,'water')).toHaveAttribute('data-selected');
  await page.keyboard.press('Escape');
  const before=(await kept(root,'sea')).shapes;
  await drag(page,[30,15],[33,15]);
  await expect.poll(async()=>(await kept(root,'sea')).shapes.find(item=>item.id==='port')!.at).toEqual([33,15]);
  // Only the place has moved: how a coast looks is never written down.
  expect((await kept(root,'sea')).shapes.filter(item=>item.id!=='port')).toEqual(before.filter(item=>item.id!=='port'));
});
