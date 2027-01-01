import {test,expect,openRecords} from './session';
import type {Page} from 'playwright/test';

const region=(page:Page)=>page.getByRole('region',{name:'Table',exact:true});
const cell=(page:Page,name:string)=>region(page).getByRole('gridcell',{name,exact:true});
async function open(page:Page,category?:string){
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Table',exact:true}).click();
  await expect(region(page).getByRole('heading',{name:'Knowledge base',level:1})).toBeVisible();
  if(category)await region(page).getByRole('navigation',{name:'Categories'}).getByRole('button',{name:new RegExp('^'+category)}).click();
}
const width=async(page:Page,label:string)=>{
  const head=region(page).getByRole('columnheader',{name:label}).first();
  await expect(head).toBeVisible();
  return (await head.boundingBox())!.width;
};

test('the table keeps the structure beside it, and the panel stays away once it is hidden',async({example})=>{
  const {page}=await example('ferry');
  const side=page.getByRole('navigation',{name:'Project structure'});
  await expect(side).toBeVisible();
  await open(page);
  await expect(side).toBeVisible();
  await side.getByRole('button',{name:'Hide structure'}).click();
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Graph',exact:true}).click();
  await expect(side).toHaveCount(0);
  await page.getByRole('button',{name:'Show structure'}).click();
  await expect(side).toBeVisible();
});

test('one click opens a record beside the table, a double click edits the cell where it is',async({example})=>{
  const {page}=await example('ferry');
  await open(page,'Databases');
  const host=cell(page,'Bookings DB · Host');
  const before=await host.boundingBox();
  await host.click();
  await expect(page.locator('.li-inspector').getByRole('heading',{name:'Bookings DB',level:2})).toBeVisible();
  await expect(region(page).getByRole('textbox',{name:'Host'})).toHaveCount(0);
  // The panel takes space on the right. The cell under the pointer stays.
  expect(await host.boundingBox()).toEqual(before);
  await host.dblclick();
  await region(page).getByRole('textbox',{name:'Host'}).fill('replica.internal');
  await page.keyboard.press('Enter');
  await expect(host).toHaveText('replica.internal');
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(host).not.toHaveText('replica.internal');
});

test('every category shows its own columns, inside its group and on its own tab',async({example})=>{
  const {page}=await example('ferry');
  await open(page);
  const table=page.getByRole('treegrid',{name:'Entities'});
  const group=table.getByRole('row').filter({has:page.getByRole('button',{name:/^Databases/})});
  await expect(group.getByRole('columnheader',{name:'Host'})).toBeVisible();
  const other=table.getByRole('row').filter({has:page.getByRole('button',{name:/^Screens/})});
  await expect(other.getByRole('columnheader',{name:'Host'})).toHaveCount(0);
  await open(page,'Databases');
  await expect(page.getByRole('grid',{name:'Entities'}).getByRole('columnheader',{name:'Host'})).toBeVisible();
});

test('columns hide and change width by a handle, and stay so after a reload',async({example})=>{
  const {page}=await example('ferry');
  await open(page,'Databases');
  const before=await width(page,'Host');
  const grip=region(page).getByRole('separator',{name:'Resize Host'});
  const box=(await grip.boundingBox())!;
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+90,box.y+box.height/2,{steps:5});
  await page.mouse.up();
  await expect.poll(()=>width(page,'Host')).toBeCloseTo(before+90,-1);
  await region(page).getByRole('button',{name:'Columns'}).click();
  await page.getByRole('checkbox',{name:'Engine'}).click();
  await page.keyboard.press('Escape');
  await expect(region(page).getByRole('columnheader',{name:'Engine'})).toHaveCount(0);
  await page.reload();
  await open(page,'Databases');
  await expect(region(page).getByRole('columnheader',{name:'Host'})).toBeVisible();
  await expect(region(page).getByRole('columnheader',{name:'Engine'})).toHaveCount(0);
  expect(await width(page,'Host')).toBeCloseTo(before+90,-1);
  await region(page).getByRole('separator',{name:'Resize Host'}).press('ArrowRight');
  await expect.poll(()=>width(page,'Host')).toBeCloseTo(before+106,-1);
});

test('the right button drags a wide table and opens a menu when it does not move',async({example})=>{
  const {page}=await example('ferry');
  await page.setViewportSize({width:500,height:600});
  await open(page,'Databases');
  const scroll=region(page).locator('.lk-grid-scroll');
  const host=cell(page,'Bookings DB · Host');
  await expect(host).toBeVisible();
  const box=(await scroll.boundingBox())!;
  await page.mouse.move(box.x+440,box.y+60);
  await page.mouse.down({button:'right'});
  await page.mouse.move(box.x+200,box.y+60,{steps:6});
  await page.mouse.up({button:'right'});
  expect(await scroll.evaluate(node=>node.scrollLeft)).toBeGreaterThan(100);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.li-inspector')).toHaveCount(0);
  await cell(page,'Bookings DB · Name').click({button:'right'});
  await page.getByRole('menuitem',{name:'Open in Wiki'}).click();
  await expect(page.getByRole('article').getByRole('heading',{name:'Bookings DB'}).first()).toBeVisible();
});

test('search beside the title and filters narrow the rows together',async({example})=>{
  const {page}=await example('sea-of-glass');
  await open(page);
  const names=region(page).locator('td[data-col=name]');
  await region(page).getByRole('searchbox',{name:'Find row by name'}).fill('роан');
  await expect(cell(page,'Адмирал Роан · Name')).toBeVisible();
  await expect(cell(page,'Маяк · Name')).toHaveCount(0);
  await region(page).getByRole('searchbox',{name:'Find row by name'}).fill('');
  await open(page,'Места');
  await expect(cell(page,'Маяк · Name')).toBeVisible();
  await region(page).getByRole('button',{name:'Filter'}).click();
  await page.getByRole('button',{name:'Add filter'}).click();
  await page.getByRole('combobox',{name:'Filter field'}).click();
  await page.getByRole('option',{name:'Вид места'}).click();
  await page.getByRole('checkbox',{name:'Гавань'}).click();
  await page.keyboard.press('Escape');
  await expect(cell(page,'Порт · Name')).toBeVisible();
  await expect(cell(page,'Маяк · Name')).toHaveCount(0);
  const some=await names.count();
  await region(page).getByRole('searchbox',{name:'Find row by name'}).fill('ПОРТ');
  await expect(names).toHaveCount(1);
  await region(page).getByRole('searchbox',{name:'Find row by name'}).fill('');
  await expect(names).toHaveCount(some);
  await region(page).getByRole('button',{name:'Clear filters'}).click();
  await expect(cell(page,'Маяк · Name')).toBeVisible();
});

test('categories that do not fit wait under one button, and the open one never hides',async({fixture:{page,root}})=>{
  const {mkdir,writeFile}=await import('node:fs/promises'),{dirname,join}=await import('node:path');
  const {formatDoc,pathFor}=require('../../core/v2/document.cjs');
  for(let i=1;i<=14;i++)for(const doc of [{lore:2,kind:'category',id:'group-'+i,name:'Large category '+i,order:i,body:''},{lore:2,kind:'entity',id:'thing-'+i,name:'Thing '+i,category:'group-'+i,body:''}]){
    const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc));
  }
  await openRecords(page);
  const tabs=page.getByRole('navigation',{name:'Categories'}),more=tabs.getByRole('button',{name:/more categories/});
  await expect(tabs.getByRole('button',{name:'All, 14 records'})).toBeVisible();
  await expect(more).toBeVisible();
  const inside=()=>expect.poll(()=>tabs.evaluate(line=>{const end=line.getBoundingClientRect().right;return [...line.querySelectorAll('button')].filter(tab=>getComputedStyle(tab).visibility!=='hidden'&&tab.getBoundingClientRect().right>end+.5).map(tab=>tab.textContent)})).toEqual([]);
  await inside();
  await more.click();
  await page.getByRole('menuitem',{name:/^Large category 9/}).click();
  await expect(tabs.getByRole('button',{name:'Large category 9, 1 record'})).toHaveAttribute('aria-current','page');
  await expect(tabs.getByRole('button',{name:'Large category 9, 1 record'})).toBeVisible();
  await inside();
  await page.setViewportSize({width:420,height:800});
  await expect(tabs.getByRole('button',{name:'Large category 9, 1 record'})).toBeVisible();
  await inside();
});
