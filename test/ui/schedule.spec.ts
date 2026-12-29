import {test,expect,stored} from './session';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import type {Page} from 'playwright/test';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function put(root:string,docs:Doc[]){for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}}
const files=async(root:string)=>Object.fromEntries(await Promise.all((await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md')).sort()
  .map(async file=>[file,await readFile(join(root,file),'utf8')])));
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
  await page.getByRole('button',{name:'Release',exact:true}).click();
  await page.getByRole('group',{name:'Plan view'}).getByRole('button',{name:'Board'}).click();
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
  const project=parseDoc('project.md',await readFile(join(root,'project.md'))).id;
  await put(root,[{...view('map','Map',{mode:'graph'}),placements:[{id:'p1',ref:{project,id:'storm'},x:0,y:0}]}]);
  await page.getByRole('button',{name:'Stages',exact:true}).click();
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

  await page.getByRole('button',{name:'Calendar',exact:true}).click();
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
  await page.getByRole('region',{name:'Without dates'}).getByRole('button',{name:'Set dates for Home'}).click();
  await expect(page.getByRole('button',{name:/^Home, /})).toBeVisible();
  await expect.poll(async()=>(await stored(root,home)).attributes?.from).toBeTruthy();
  const after=await files(root);
  expect(Object.fromEntries(Object.entries(after).filter(([file])=>file.startsWith('sheets/')))).toEqual(sheets);

  // Moving the same chapter on a map changes the map and nothing else.
  await page.getByRole('button',{name:'Map',exact:true}).click();
  const node=page.locator('.la-node[data-entity="storm"]');
  const at=(await node.boundingBox())!;
  await page.mouse.move(at.x+at.width/2,at.y+Math.min(24,at.height/2));await page.mouse.down();await page.mouse.move(at.x+at.width/2+90,at.y+80,{steps:6});await page.mouse.up();
  await expect.poll(async()=>{const now=await files(root);return Object.keys(now).filter(file=>now[file]!==after[file])}).toEqual(['sheets/map.md']);
  const spot=(await stored(root,{kind:'sheet',id:'map'} as Doc & {id:string})).placements[0];
  expect([spot.x>60,spot.y>20]).toEqual([true,true]);
});

test('an empty board asks for the records and adds the missing field',async({fixture:{page,root}})=>{
  const ideas=make('category','ideas',{name:'Ideas'});
  await put(root,[ideas,make('entity','boat',{name:'Glass boat',category:'ideas'})]);
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'New page'}).click();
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
  await page.getByRole('button',{name:'Stages',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('no longer');
  await expect(card(page,'The storm')).toHaveCount(0);
  await page.getByRole('combobox',{name:'Columns from'}).click();
  await page.getByRole('option',{name:'Stage',exact:true}).click();
  await expect(lane(page,'Outline').getByRole('button',{name:'The storm',exact:true})).toBeVisible();
});
