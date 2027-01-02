import {test,expect,openRow,readSaved} from './session';
import type {Page} from 'playwright/test';
import {mkdir,readdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');
const {openSession}=require('../../core/session.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function write(root:string,...docs:Doc[]){
  for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}
}
async function read(root:string,kind:string){
  const files=(await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md'));
  return (await Promise.all(files.map(async file=>parseDoc(file,await readSaved(join(root,file)))))).filter((doc:Doc)=>doc.kind===kind) as Doc[];
}
const sidebar=(page:Page)=>page.getByRole('navigation',{name:'Project structure'});
const tasks=(page:Page)=>page.getByRole('list',{name:'Tasks'});
const task=(page:Page,name:string)=>tasks(page).getByRole('listitem').filter({has:page.getByRole('button',{name:new RegExp('^'+name)})});

test('a plan is made from a list of tasks and says what can start and why the rest waits',async({fixture:{page,root}})=>{
  await write(root,make('category','rooms',{name:'Rooms'}),make('entity','hall',{name:'Hall',category:'rooms'}));
  await sidebar(page).getByRole('button',{name:'Add to project'}).click();
  await page.getByRole('menuitem',{name:'Plan',exact:true}).click();
  await expect(page.getByRole('heading',{name:'New plan',level:1})).toBeVisible();
  await page.getByRole('button',{name:'Add task'}).click();
  const field=page.getByLabel('New task',{exact:true});
  for(const name of ['Buy paint','Paint walls','Open']){await field.fill(name);await field.press('Enter');await expect(task(page,name)).toBeVisible()}
  await field.press('Escape');
  await expect(task(page,'Buy paint')).toContainText('Nobody is responsible yet');
  await task(page,'Buy paint').getByRole('button',{name:/^Buy paint/}).click();
  const details=page.getByRole('complementary',{name:/^Task /});
  await details.getByLabel('Owner',{exact:true}).fill('Dana');
  await details.getByLabel('Owner',{exact:true}).press('Enter');
  await expect(task(page,'Buy paint')).toHaveAttribute('data-state','ready');
  await details.getByLabel('Due',{exact:true}).fill('2020-02-01');
  await expect(task(page,'Buy paint').locator('[data-late]')).toHaveText(/1/);
  await task(page,'Paint walls').getByRole('button',{name:/^Paint walls/}).click();
  await details.getByLabel('Owner',{exact:true}).fill('Lee');
  await details.getByLabel('Owner',{exact:true}).press('Enter');
  await details.getByRole('combobox',{name:'After'}).click();
  await page.getByRole('option',{name:'Buy paint'}).click();
  await page.keyboard.press('Escape');
  await expect(task(page,'Paint walls')).toContainText('Waiting for Buy paint');
  await details.getByRole('button',{name:'Add records'}).click();
  await page.getByRole('dialog').getByRole('option',{name:'Hall'}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^Add 1/}).click();
  await expect(details.getByRole('button',{name:'Hall',exact:true})).toBeVisible();
  await page.getByRole('radio',{name:'Ready'}).check({force:true});
  await expect(tasks(page).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('radio',{name:'All'}).check({force:true});
  await task(page,'Buy paint').getByRole('combobox').click();
  await page.getByRole('option',{name:'Done',exact:true}).click();
  await expect(task(page,'Paint walls')).toHaveAttribute('data-state','ready');
  const stored=async()=>(await read(root,'plan'))[0].tasks;
  await expect.poll(async()=>(await stored())[0].status).toBe('done');
  const [first,second]=await stored();
  expect(second).toMatchObject({title:'Paint walls',owner:'Lee',requires:[first.id]});
  expect(second.targets).toEqual([{project:expect.any(String),id:'hall'}]);
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(task(page,'Paint walls')).toContainText('Waiting for Buy paint');
});

test('a circle of tasks is found, and deleting a task frees the ones that waited for it',async({fixture:{page,root}})=>{
  const item=(id:string,title:string,requires:unknown[]=[])=>({id,title,owner:'Dana',status:'todo',requires});
  await write(root,make('plan','move',{name:'Move',tasks:[item('a','Pack',['b']),item('b','Order van',['a']),item('c','Unpack',['a','gone'])]}));
  await openRow(page,'Move');
  await expect(task(page,'Pack')).toContainText('Waits for itself');
  await expect(task(page,'Unpack')).toContainText('A task it needs was deleted');
  await page.getByRole('button',{name:'Order of work'}).click();
  await expect(page.getByRole('button',{name:/^Order van/})).toBeVisible();
  await page.getByRole('button',{name:/^Order van/}).click();
  await page.getByRole('button',{name:'Delete task'}).click();
  await expect(page.getByRole('button',{name:/^Order van/})).toHaveCount(0);
  await page.getByRole('button',{name:'List',exact:true}).click();
  await expect(task(page,'Pack')).toHaveAttribute('data-state','ready');
  expect((await read(root,'plan'))[0].tasks.map((item:Doc)=>[item.id,item.requires])).toEqual([['a',[]],['c',['a','gone']]]);
});

const rule=(limit:number)=>make('entity','rule',{name:'Approval rule',category:'rules',attributes:{limit},body:'Directors approve above the limit.'});
async function suggest(root:string,cacheDir:string,limit:number){
  const project=(await read(root,'project'))[0].id;
  const session=await openSession(root,{principal:'profile:planner',roots:{[project]:root},operations:['read','plan','propose'],allowedCategories:'*',allowedFields:'*',audiences:'*',epoch:1},{cacheDir});
  try{
    await session.ready();
    return await session.propose({base:(await session.query({type:'manifest'})).revision,project,ops:[{op:'put',doc:rule(limit)}],rationale:'Raise the approval limit.',
      assumptions:['Amounts stay in one currency.'],evidence:[{ref:{project,id:'rule'},quote:'Directors approve'}]});
  }finally{await session.close()}
}
test('a suggestion changes nothing until it is approved, and an edit made meanwhile needs a new look',async({fixture:{page,root,cacheDir}})=>{
  await write(root,make('category','rules',{name:'Rules',attributes:[{key:'limit',name:'Limit',type:'integer'}]}),rule(50000));
  await expect(page.getByRole('treeitem',{name:/Rules/})).toBeVisible();
  await suggest(root,cacheDir,70000);
  await sidebar(page).getByRole('treeitem',{name:/Suggestions/}).click();
  await page.getByRole('button',{name:/Raise the approval limit/}).click();
  const review=page.getByRole('article',{name:'Raise the approval limit.'});
  const change=review.getByRole('region',{name:'Changed Approval rule'});
  await expect(change).toContainText('Limit');
  await expect(change.locator('del')).toHaveText('50000');
  await expect(change.locator('ins')).toHaveText('70000');
  expect((await read(root,'entity'))[0].attributes.limit).toBe(50000);
  // Somebody edits the same value while the owner is reading.
  await write(root,rule(60000));
  await expect(review.getByRole('alert')).toContainText('project changed');
  await expect(change.locator('del')).toHaveText('60000');
  await expect(change).toContainText('was 50000 when suggested');
  await review.getByRole('button',{name:'Approve and publish'}).click();
  await expect(review).toContainText('Published');
  expect((await read(root,'entity'))[0].attributes.limit).toBe(70000);
  // Taking it back is a suggestion of its own and restores what approval replaced.
  await review.getByRole('button',{name:'Suggest the opposite'}).click();
  const back=page.getByRole('article',{name:/^Revert/});
  await expect(back.locator('ins')).toHaveText('60000');
  await back.getByRole('button',{name:'Decline'}).click();
  await expect(back).toContainText('Declined');
  expect((await read(root,'entity'))[0].attributes.limit).toBe(70000);
});
test('plans and suggestions fit a phone',async({fixture:{page,root,cacheDir}})=>{
  await write(root,make('category','rules',{name:'Rules',attributes:[{key:'limit',name:'Limit',type:'integer'}]}),rule(50000),
    make('plan','move',{name:'Move',tasks:[{id:'a',title:'A rather long title of a task that has to wrap',owner:'Dana',status:'todo',due:'2030-01-01'}]}));
  await expect(page.getByRole('treeitem',{name:/Rules/})).toBeVisible();
  await suggest(root,cacheDir,70000);
  await openRow(page,'Move');
  await page.setViewportSize({width:390,height:844});
  const wide=()=>page.evaluate(()=>[...document.querySelectorAll('.lp-page *')].filter(node=>node.getBoundingClientRect().right>391&&!node.closest('.lk-segmented,[role=radiogroup]')).map(node=>node.className).slice(0,3));
  await expect(task(page,'A rather')).toBeVisible();
  expect(await wide()).toEqual([]);
  await task(page,'A rather').getByRole('button',{name:/^A rather/}).click();
  await expect(page.getByRole('complementary',{name:/^Task /})).toBeInViewport();
});
test('the board of a long plan holds every task, not the first hundred',async({fixture:{page,root}})=>{
  const tasks=Array.from({length:130},(_,i)=>({id:'t'+i,title:'Task '+i,status:i%2?'todo':'done'}));
  await write(root,make('plan','long',{name:'Long plan',tasks}));
  await openRow(page,'Long plan');
  await expect(page.getByRole('img',{name:'65 of 130 done'})).toBeVisible();
  await page.getByRole('button',{name:'Kanban',exact:true}).click();
  await expect(page.getByRole('button',{name:/^Task 129\b/})).toHaveCount(1);
  await expect(page.getByRole('button',{name:/^Task \d+/})).toHaveCount(130);
  // The plan opens the way it was left.
  await openRow(page,'Overview');
  await openRow(page,'Long plan');
  await expect(page.getByRole('button',{name:'Kanban',exact:true})).toHaveAttribute('aria-pressed','true');
});
