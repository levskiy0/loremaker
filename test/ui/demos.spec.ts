import {test,expect,find} from './session';
import type {Page} from 'playwright/test';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {parseDoc} from '../../core/v2/document.cjs';

// The bundled demos are the first thing a person sees. Every page of them has
// to open, read well and work, on a computer and on a phone.
const demos={
  emberfall:['World map','Demo in spring','The dark lighthouse','Into the Quiet Deep','Ash’s skills','Kestrel upgrades'],
  market:['Schema','Migrations','Stock reservations'],
  northlight:['Money','Team','Work this month','Calendar','Pay a supplier'],
  ferry:['Data model']
};
const pages=(page:Page)=>page.getByRole('region',{name:'Pages'});
const open=(page:Page,name:string)=>pages(page).getByRole('button',{name,exact:true}).click();
const boxOf=async(target:ReturnType<Page['locator']>)=>(await target.boundingBox())!;

for(const [demo,names] of Object.entries(demos))test(demo+' opens page by page without a raw value or a page wider than the window',async({example})=>{
  const {page}=await example(demo);
  for(const name of names){
    await open(page,name);
    await expect(page.getByRole('heading',{name:name,exact:true}).first()).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/\[object|undefined|NaN|was not found/);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('the database board draws a line for every foreign key',async({example})=>{
  const {page}=await example('market');
  await open(page,'Schema');
  const board=page.locator('.la-board');
  await expect(board).toHaveAttribute('data-nodes','8');
  await expect(page.getByText('8 nodes · 9 links')).toBeVisible();
});

test('a long process fits the window and its answers stay apart',async({example})=>{
  const {page}=await example('emberfall');
  await open(page,'The dark lighthouse');
  const last=page.getByRole('button',{name:/^The light stays dark/}).last();
  await expect(last).toBeVisible();
  const window=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
  for(const step of await page.locator('.lg-box').all()){
    const box=await boxOf(step);
    expect(box.y).toBeGreaterThan(60);
    expect(box.y+box.height).toBeLessThan(window.height);
    expect(box.x+box.width).toBeLessThan(window.width);
  }
  const labels=await Promise.all((await page.locator('.lg-label').all()).map(boxOf));
  expect(labels.length).toBeGreaterThan(3);
  for(const [i,a] of labels.entries())for(const b of labels.slice(i+1)){
    const apart=a.x+a.width<=b.x+1||b.x+b.width<=a.x+1||a.y+a.height<=b.y+1||b.y+b.height<=a.y+1;
    expect(apart,JSON.stringify([a,b])).toBe(true);
  }
});

test('the title of a kanban and of a calendar stands on one line with its tools',async({example})=>{
  const {page}=await example('northlight');
  for(const name of ['Work this month','Calendar']){
    await open(page,name);
    const title=await boxOf(page.getByRole('heading',{name,exact:true}));
    const setup=await boxOf(page.getByRole('button',{name:'Set up'}));
    expect(Math.abs(title.y+title.height/2-setup.y-setup.height/2)).toBeLessThan(6);
    expect(setup.x).toBeGreaterThan(title.x+title.width);
  }
});

test('a linked record reads as its name, is changed in place and opens with a click',async({example})=>{
  const {page,root}=await example('northlight');
  await find(page,'Omar Reyes');
  await page.getByRole('button',{name:'Wiki',exact:true}).first().click();
  const facts=page.locator('.lp-facts');
  await expect(facts).toContainText('Vera Lind');
  await expect(page.locator('body')).not.toContainText('[object');
  await facts.getByRole('combobox',{name:'Reports to'}).click();
  await page.getByRole('option',{name:/June Park/}).click();
  await expect(facts).toContainText('June Park');
  const file=(await readdir(root,{recursive:true})).find((name:string)=>/omar/i.test(name))!;
  await expect.poll(async()=>JSON.stringify(parseDoc(file,await readFile(join(root,file))))).toContain('june');
  await facts.getByRole('button',{name:'Open June Park'}).click();
  await expect(page.getByRole('heading',{name:'June Park',exact:true,level:2})).toBeVisible();
});

for(const [demo,name] of [['northlight','Money'],['emberfall','The dark lighthouse'],['market','Schema']])test(demo+' stays usable on a phone',async({example})=>{
  const {page}=await example(demo);
  await page.setViewportSize({width:375,height:812});
  await find(page,name);
  await expect(page.getByRole('heading',{name,exact:true}).first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('search opens a page by its name and shows a process only once',async({example})=>{
  const {page}=await example('northlight');
  await page.keyboard.press('ControlOrMeta+k');
  const field=page.getByRole('combobox',{name:'Search records and commands'});
  await expect(page.getByRole('option',{name:/Money.*Dashboard/})).toBeVisible();
  await field.fill('Pay a supp');
  await expect(page.getByRole('option',{name:/Pay a supplier/})).toHaveCount(1);
  await field.fill('mone');
  await expect(page.getByRole('option').first()).toContainText('Money');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{name:'Money',exact:true})).toBeVisible();
});
