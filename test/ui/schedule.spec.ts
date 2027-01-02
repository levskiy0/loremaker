import {test,expect,fling,stored,openRow,readSaved} from './session';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import type {Page} from 'playwright/test';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function put(root:string,docs:Doc[]){for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}}
const files=async(root:string)=>Object.fromEntries(await Promise.all((await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md')).sort()
  .map(async file=>[file,String(await readSaved(join(root,file)))])));
const lane=(page:Page,name:string)=>page.getByRole('region',{name:'Column '+name});
const card=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function drag(page:Page,name:string,to:string,drop=true){
  const from=(await card(page,name).boundingBox())!,target=(await lane(page,to).boundingBox())!;
  await page.mouse.move(from.x+30,from.y+12);await page.mouse.down();
  await page.mouse.move(from.x+60,from.y+30,{steps:3});await page.mouse.move(target.x+target.width/2,target.y+70,{steps:6});
  await expect(lane(page,to)).toHaveAttribute('data-over','');
  if(!drop)await page.keyboard.press('Escape');
  await page.mouse.up();
}
const chapters=make('category','chapters',{name:'Chapters',attributes:[{key:'stage',name:'Stage',type:'enum',options:['Outline','Draft','Ready']},
  {key:'from',name:'Starts',type:'date'},{key:'to',name:'Ends',type:'date'}]});
const storm=make('entity','storm',{name:'The storm',category:'chapters',attributes:{stage:'Outline',from:'2026-03-02',to:'2026-03-06'}});
const home=make('entity','home',{name:'Home',category:'chapters'});
const view=(id:string,name:string,rest:Doc)=>make('sheet',id,{name,order:1,view:{layout:'manual',...rest},placements:[],links:[]});

test('a blocked task says what it waits for, and a cancelled move writes nothing',async({fixture:{page,root}})=>{
  const plan=make('plan','release',{name:'Release',tasks:[{id:'tests',title:'Tests',owner:'Ana',status:'doing'},{id:'deploy',title:'Deploy',owner:'Ben',status:'todo',requires:['tests']}]});
  await put(root,[plan]);
  await openRow(page,'Release');
  await page.getByRole('group',{name:'Plan view'}).getByRole('button',{name:'Kanban'}).click();
  await expect(card(page,'Deploy')).toContainText('Waiting for Tests');
  const before=await files(root);
  await drag(page,'Deploy','In progress');
  const ask=page.getByRole('dialog');
  await expect(ask).toContainText('Waiting for Tests');
  await ask.getByRole('button',{name:'Cancel'}).click();
  await expect(lane(page,'To do').getByRole('button',{name:'Deploy',exact:true})).toBeVisible();
  expect(await files(root)).toEqual(before);
  await drag(page,'Deploy','In progress');
  await page.getByRole('dialog').getByRole('button',{name:'Move anyway'}).click();
  await expect.poll(async()=>(await stored(root,plan)).tasks[1].status).toBe('doing');
});

test('a board and a timeline are two views of the same records',async({fixture:{page,root}})=>{
  await put(root,[chapters,storm,home,view('stages','Stages',{mode:'board',category:'chapters',lanes:'stage'}),
    view('calendar','Calendar',{mode:'timeline',category:'chapters',start:'from',end:'to'})]);
  const project=parseDoc('project.md',await readSaved(join(root,'project.md'))).id;
  await put(root,[{...view('map','Map',{mode:'graph'}),placements:[{id:'p1',ref:{project,id:'storm'},x:0,y:0}]}]);
  await openRow(page,'Stages');
  // Escape puts the card back while it is still in the hand.
  const before=await files(root);
  await drag(page,'The storm','Ready',false);
  await expect(lane(page,'Outline').getByRole('button',{name:'The storm',exact:true})).toBeVisible();
  expect(await files(root)).toEqual(before);
  await drag(page,'The storm','Draft');
  await expect.poll(async()=>(await stored(root,storm)).attributes.stage).toBe('Draft');
  // The keyboard does the same, and the card keeps the focus.
  await card(page,'The storm').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async()=>(await stored(root,storm)).attributes.stage).toBe('Ready');
  await expect(card(page,'The storm')).toBeFocused();
  // A new card is a real record with the value of its column.
  await lane(page,'Outline').getByRole('button',{name:'Add'}).click();
  await page.getByRole('textbox',{name:'New record in Outline'}).fill('Epilogue');
  await page.keyboard.press('Enter');
  await expect(lane(page,'Outline').getByRole('button',{name:'Epilogue',exact:true})).toBeVisible();

  await openRow(page,'Calendar');
  const bar=page.getByRole('button',{name:/^The storm, /});
  await expect(bar).toBeVisible();
  const sheets=Object.fromEntries(Object.entries(await files(root)).filter(([file])=>file.startsWith('sheets/')));
  await bar.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async()=>{const {from,to}=(await stored(root,storm)).attributes;return [from,to]}).toEqual(['2026-03-03','2026-03-07']);
  await expect(bar).toBeFocused();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async()=>(await stored(root,storm)).attributes.to).toBe('2026-03-08');
  const box=(await bar.boundingBox())!;
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+100,box.y+box.height/2,{steps:5});await page.mouse.up();
  await expect.poll(async()=>(await stored(root,storm)).attributes.from).not.toBe('2026-03-03');
  const {from,to}=(await stored(root,storm)).attributes;
  expect((Date.parse(to)-Date.parse(from))/864e5).toBe(5);
  // A record without dates waits below and is put on the line from there.
  // A bar thrown faster than the screen draws lands where it was let go.
  const held=(await stored(root,storm)).attributes.from,now=(await bar.boundingBox())!;
  await fling(page,{x:now.x+now.width/2,y:now.y+now.height/2},{x:120,y:0});
  await expect.poll(async()=>(await stored(root,storm)).attributes.from>held).toBe(true);
  await page.getByRole('region',{name:'Without dates'}).getByRole('button',{name:'Set dates for Home'}).click();
  await expect(page.getByRole('button',{name:/^Home, /})).toBeVisible();
  await expect.poll(async()=>(await stored(root,home)).attributes?.from).toBeTruthy();
  const after=await files(root);
  expect(Object.fromEntries(Object.entries(after).filter(([file])=>file.startsWith('sheets/')))).toEqual(sheets);

  // Moving the same chapter on a map changes the map and nothing else.
  await openRow(page,'Map');
  const node=page.locator('.la-node[data-entity="storm"]');
  // The map fits itself once its boxes are there. A hand waits for that too.
  let at=(await node.boundingBox())!;
  await expect.poll(async()=>{const last=at;await page.waitForTimeout(150);at=(await node.boundingBox())!;return at.x===last.x&&at.y===last.y}).toBe(true);
  await page.mouse.move(at.x+at.width/2,at.y+Math.min(24,at.height/2));await page.mouse.down();await page.mouse.move(at.x+at.width/2+90,at.y+80,{steps:6});await page.mouse.up();
  await expect.poll(async()=>{const now=await files(root);return Object.keys(now).filter(file=>now[file]!==after[file])}).toEqual(['sheets/map.md']);
  const spot=(await stored(root,{kind:'sheet',id:'map'} as Doc & {id:string})).placements[0];
  expect([spot.x>60,spot.y>20]).toEqual([true,true]);
});

test('an empty board asks for the records and adds the missing field',async({fixture:{page,root}})=>{
  const ideas=make('category','ideas',{name:'Ideas'});
  await put(root,[ideas,make('entity','boat',{name:'Glass boat',category:'ideas'})]);
  await page.getByRole('button',{name:'Add to project'}).click();
  await page.getByRole('menuitem',{name:'Kanban'}).click();
  await page.getByRole('combobox',{name:'Records'}).click();
  await page.getByRole('option',{name:'Ideas'}).click();
  await page.getByRole('button',{name:'Add a Status field'}).click();
  await expect.poll(async()=>(await stored(root,ideas)).attributes?.[0]).toMatchObject({name:'Status',type:'enum',options:['To do','In progress','Done']});
  await expect(lane(page,'Not set').getByRole('button',{name:'Glass boat',exact:true})).toBeVisible();
  await card(page,'Glass boat').click();
  await expect(page.locator('.li-inspector').getByRole('heading',{name:'Glass boat'})).toBeVisible();
  await expect(lane(page,'To do')).toBeVisible();
});

test('a board whose field was deleted explains itself and does not accept moves',async({fixture:{page,root}})=>{
  await put(root,[chapters,storm,view('stages','Stages',{mode:'board',category:'chapters',lanes:'gone'})]);
  await openRow(page,'Stages');
  await expect(page.getByRole('status')).toContainText('no longer');
  await expect(card(page,'The storm')).toHaveCount(0);
  await page.getByRole('combobox',{name:'Columns from'}).click();
  await page.getByRole('option',{name:'Stage',exact:true}).click();
  await expect(lane(page,'Outline').getByRole('button',{name:'The storm',exact:true})).toBeVisible();
});

test('the right button moves a kanban and a timeline, and a plain click still opens the menu',async({fixture:{page,root}})=>{
  const tasks=Array.from({length:40},(_,i)=>({id:'t'+i,title:'Task '+i,status:'todo',due:'2026-0'+(1+i%9)+'-10'}));
  await put(root,[make('plan','release',{name:'Release',tasks})]);
  await openRow(page,'Release');
  await page.setViewportSize({width:780,height:700});
  const mode=(name:string)=>page.getByRole('group',{name:'Plan view'}).getByRole('button',{name}).click();
  await mode('Kanban');
  const board=page.locator('.ly-board'),list=lane(page,'To do').getByRole('list'),menu=page.getByRole('menu');
  const pull=async(x:number,y:number,dx:number,dy:number)=>{await page.mouse.move(x,y);await page.mouse.down({button:'right'});await page.mouse.move(x+dx,y+dy,{steps:6});await page.mouse.up({button:'right'})};
  const first=(await card(page,'Task 1').boundingBox())!;
  // Held on a card, it moves the columns across and the column under it down.
  await pull(first.x+190,first.y+20,-150,-90);
  await expect.poll(()=>board.evaluate(node=>node.scrollLeft)).toBe(150);
  expect(await list.evaluate(node=>node.scrollTop)).toBe(90);
  await expect(menu).toHaveCount(0);
  await pull(600,400,150,0);
  await expect.poll(()=>board.evaluate(node=>node.scrollLeft)).toBe(0);
  await card(page,'Task 3').click({button:'right'});
  await expect(menu.getByRole('menuitem',{name:'In progress'})).toBeVisible();
  await page.keyboard.press('Escape');
  await mode('Dates');
  const area=page.locator('.lz-area'),box=(await area.boundingBox())!,left=await area.evaluate(node=>node.scrollLeft);
  await pull(box.x+box.width/2,box.y+box.height/2,-120,0);
  await expect.poll(()=>area.evaluate(node=>node.scrollLeft)).toBe(left+120);
  await expect(menu).toHaveCount(0);
});

test('the name of a plan and its switch stay where they are in every view',async({fixture:{page,root}})=>{
  const tasks=Array.from({length:40},(_,i)=>({id:'t'+i,title:'Task '+i,status:'todo',due:'2026-03-10'}));
  await put(root,[make('plan','release',{name:'Release',tasks})]);
  await openRow(page,'Release');
  const view=page.getByRole('group',{name:'Plan view'}),title=page.getByRole('heading',{name:'Release',level:1});
  for(const width of [1700,1440,1150]){
    await page.setViewportSize({width,height:800});
    await view.getByRole('button',{name:'List'}).click();
    const places=async()=>[await title.boundingBox(),await view.boundingBox()];
    const first=await places();
    for(const name of ['Order of work','Kanban','Dates','List']){
      await view.getByRole('button',{name}).click();
      await expect(view.getByRole('button',{name})).toHaveAttribute('aria-pressed','true');
      expect(await places(),name+' at '+width).toEqual(first);
    }
  }
});

test('a record opened from a task takes its place and leads back, and the page stays wide enough',async({fixture:{page,root}})=>{
  const project=/^id: ['"]?(.+?)['"]?$/m.exec(await readFile(join(root,'project.md'),'utf8'))![1];
  await put(root,[make('category','rooms',{name:'Rooms'}),make('entity','hall',{name:'Hall',category:'rooms'}),
    make('plan','release',{name:'Release',tasks:[{id:'paint',title:'Paint walls',status:'todo',targets:[{project,id:'hall'}]},{id:'open',title:'Open',status:'todo'}]})]);
  await openRow(page,'Release');
  const panels=page.locator('.la-inspector:visible'),task=page.getByRole('complementary',{name:'Task Paint walls'}),main=page.locator('.la-main');
  await page.getByRole('list',{name:'Tasks'}).getByRole('button',{name:/^Paint walls/}).click();
  await expect(panels).toHaveCount(1);
  const wide=(await main.boundingBox())!,place=(await panels.boundingBox())!;
  await task.getByRole('button',{name:'Hall',exact:true}).click();
  await expect(page.getByRole('complementary',{name:'Inspector'})).toContainText('Hall');
  // One panel in the same place. Nothing on the page moved.
  await expect(panels).toHaveCount(1);
  expect(await panels.boundingBox()).toEqual(place);
  expect(await main.boundingBox()).toEqual(wide);
  await page.getByRole('button',{name:'Task: Paint walls'}).click();
  await expect(task).toBeVisible();
  // Escape makes the same step, closing leaves nothing behind.
  await task.getByRole('button',{name:'Hall',exact:true}).click();
  await expect(task).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(task).toBeVisible();
  await task.getByRole('button',{name:'Hall',exact:true}).click();
  await page.getByRole('button',{name:'Close inspector'}).click();
  await expect(panels).toHaveCount(0);
  // Something else on the page starts anew.
  await page.getByRole('list',{name:'Tasks'}).getByRole('button',{name:/^Paint walls/}).click();
  await task.getByRole('button',{name:'Hall',exact:true}).click();
  await page.getByRole('list',{name:'Tasks'}).getByRole('button',{name:/^Open/}).click();
  await expect(page.getByRole('complementary',{name:'Task Open'})).toBeVisible();
  await expect(panels).toHaveCount(1);
  await expect(page.locator('.la-back')).toHaveCount(0);
  // The panel never covers the page: it gives way to it as far as it can, and the head keeps one line.
  const view=page.getByRole('group',{name:'Plan view'}),title=page.getByRole('heading',{name:'Release',level:1});
  for(const width of [1440,1280,1100,960,800]){
    await page.setViewportSize({width,height:800});
    const left=width>900?(await page.getByRole('navigation',{name:'Project structure'}).boundingBox())!.width:0;
    await expect.poll(async()=>(await main.boundingBox())!.width).toBeGreaterThanOrEqual(Math.min(520,width-left-341));
    const edge=(await main.boundingBox())!;
    expect(Math.abs(edge.x+edge.width-(await panels.boundingBox())!.x),'the panel stands beside the page at '+width).toBeLessThan(1);
    const [a,b]=[(await title.boundingBox())!,(await view.boundingBox())!];
    expect(Math.abs(a.y+a.height/2-b.y-b.height/2),'one line at '+width).toBeLessThan(6);
    const box=(await main.boundingBox())!;
    expect(b.x+b.width).toBeLessThanOrEqual(box.x+box.width);
    const [dock,tools]=[(await page.locator('.ls-toolbar>.ls-dock').boundingBox())!,(await page.locator('.ls-tools').boundingBox())!];
    expect(dock.x+dock.width,'the top bar at '+width).toBeLessThan(tools.x);
  }
});
