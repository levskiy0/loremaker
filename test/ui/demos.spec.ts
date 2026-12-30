import {test,expect,find,openRecords,readSaved} from './session';
import type {Page} from 'playwright/test';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {parseDoc} from '../../core/v2/document.cjs';

// The bundled demos are the first thing a person sees. Every page of them has
// to open, read well and work, on a computer and on a phone.
const demos={
  emberfall:['World map','Demo in spring','The dark lighthouse','Into the Quiet Deep','Ash’s skills','Kestrel upgrades','Lantern constellation'],
  market:['Schema','Migrations','Stock reservations'],
  northlight:['Money','Team','Work this month','Calendar','Pay a supplier'],
  ferry:['Data model']
};
const pages=(page:Page)=>page.getByRole('region',{name:'Pages'});
// Shared pages stand above, processes and skill trees among the records.
const open=(page:Page,name:string)=>pages(page).getByRole('button',{name,exact:true}).or(page.getByRole('treeitem',{name,exact:true})).first().click();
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

const apart=(a:Box,b:Box)=>a.x+a.width<=b.x+1||b.x+b.width<=a.x+1||a.y+a.height<=b.y+1||b.y+b.height<=a.y+1;
type Box={x:number,y:number,width:number,height:number};
for(const [demo,name,phone] of [['emberfall','The dark lighthouse',false],['emberfall','Into the Quiet Deep',false],['northlight','Pay a supplier',false],['emberfall','The dark lighthouse',true],['northlight','Pay a supplier',true]] as const)
  test('the process “'+name+'” is seen whole and every answer stays readable'+(phone?' on a phone':''),async({example})=>{
    const {page}=await example(demo);
    await open(page,name);
    if(phone)await page.setViewportSize({width:390,height:844});
    await expect(page.locator('.lg-box').first()).toBeVisible();
    await page.waitForTimeout(150);
    const window=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
    const bar=await boxOf(page.locator('.lp-head[data-floating]'));
    const boxes=await Promise.all((await page.locator('.lg-box').all()).map(boxOf)),labels=await Promise.all((await page.locator('.lg-label').all()).map(boxOf));
    for(const box of boxes){
      expect(box.y).toBeGreaterThan(bar.y+bar.height);
      expect(box.y+box.height).toBeLessThan(window.height);
      expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThan(window.width);
    }
    expect(labels.length).toBeGreaterThan(1);
    for(const [i,a] of labels.entries()){
      for(const b of labels.slice(i+1))expect(apart(a,b),JSON.stringify([a,b])).toBe(true);
      for(const box of boxes)expect(apart(a,box),'a box covers a label '+JSON.stringify([a,box])).toBe(true);
    }
  });

test('names stay readable: whole words in a phone table, dots instead of a sideways scroll in the tree',async({example})=>{
  const {page}=await example('northlight');
  await openRecords(page);
  await page.setViewportSize({width:390,height:844});
  for(const name of ['Supplier debts','Owner capital']){
    const text=page.getByRole('gridcell',{name:name+' · Name'}).locator('.lr-value');
    await expect(text).toBeVisible();
    // A cell that is too narrow swaps the whole name for three dots.
    const {cell,value}=await text.evaluate(node=>({cell:node.closest('td')!.getBoundingClientRect().right,value:node.getBoundingClientRect().right}));
    expect(value).toBeLessThan(cell);
    expect(await text.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  }
  await page.setViewportSize({width:1440,height:900});
  const market=(await example('market')).page;
  const long=market.getByRole('treeitem',{name:'The price is copied at checkout'});
  await expect(long).toBeVisible();
  expect(await long.evaluate(node=>{const tree=node.closest('.lb-tree')!;return tree.scrollWidth-tree.clientWidth})).toBe(0);
});

test('dates of a plan stand in one column, with or without linked records',async({example})=>{
  const {page}=await example('emberfall');
  await open(page,'Demo in spring');
  const right=await page.locator('.lt-due').evaluateAll(all=>all.map(node=>Math.round(node.getBoundingClientRect().right)));
  expect(right.length).toBeGreaterThan(3);
  expect(new Set(right).size).toBe(1);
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
  await expect.poll(async()=>JSON.stringify(parseDoc(file,await readSaved(join(root,file))))).toContain('june');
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
