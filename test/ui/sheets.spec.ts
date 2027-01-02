import {test,expect,find,openRow,shown,readSaved} from './session';
import type {Page} from 'playwright/test';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
const {parseDoc}=require('../../core/v2/document.cjs');

async function documents(root:string,kind:string){
  const read=async()=>{
    const files=(await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md'));
    return (await Promise.all(files.map(async file=>parseDoc(file,await readSaved(join(root,file)))))).filter(doc=>doc.kind===kind);
  };
  // A save swaps files. Two equal answers in a row are the saved state.
  for(let last=await read().catch(()=>undefined),left=40;;left--){
    await new Promise(done=>setTimeout(done,30));
    const next=await read().catch(()=>undefined);
    if(next&&last?.length===next.length||!left)return next??[];
    last=next;
  }
}
const pages=(page:Page)=>page.getByRole('navigation',{name:'Project structure'});
async function addPage(page:Page,kind:string){
  await pages(page).getByRole('button',{name:'Add to project'}).click();
  await page.getByRole('menuitem',{name:kind,exact:true}).click();
}
async function add(page:Page,...names:string[]){
  await page.getByRole('button',{name:'Add records'}).first().click();
  const dialog=page.getByRole('dialog',{name:'Add records'});
  for(const name of names){
    await dialog.getByRole('searchbox').fill(name);
    await dialog.getByRole('option',{name}).first().click();
    await expect(dialog.getByRole('option',{name}).first()).toHaveAttribute('aria-selected','true');
  }
  await dialog.getByRole('button',{name:'Add '+names.length}).click();
}
async function actions(page:Page,name:string){
  await (await shown(page,name)).hover();
  await pages(page).getByRole('button',{name:'Actions for '+name,exact:true}).click();
}
const node=(page:Page,name:string)=>page.locator('.la-board').getByRole('button',{name:new RegExp('^'+name)}).first();

test('a board keeps its own records and positions, and never changes the records',async({example})=>{
  const {page,root}=await example('sea-of-glass');
  const before=await documents(root,'entity');
  await addPage(page,'Board');
  await expect(page.getByRole('heading',{name:'New board',level:1})).toBeVisible();
  await add(page,'Остров Лир','Маяк');
  await expect(page.locator('.la-board')).toHaveAttribute('data-nodes','2');
  await expect.poll(async()=>(await documents(root,'sheet'))[0].placements.length).toBe(2);
  const stored=()=>documents(root,'sheet').then(([sheet])=>sheet.placements.map((item:any)=>[item.x,item.y]));
  const placed=await stored();
  const target=node(page,'Маяк');
  const start=(await target.boundingBox())!;
  await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
  await page.mouse.down();
  await page.mouse.move(start.x+start.width/2+160,start.y+start.height/2+90,{steps:8});
  await page.mouse.up();
  // The picture is ahead of the files, and undo is there before they are written.
  await expect.poll(async()=>JSON.stringify(await stored())).not.toBe(JSON.stringify(placed));
  const saved=await stored();
  expect(saved.flat().every(Number.isFinite)).toBe(true);
  await page.reload();
  await openRow(page,'New board');
  await expect(page.locator('.la-board')).toHaveAttribute('data-nodes','2');
  expect(await stored()).toEqual(saved);
  await node(page,'Маяк').click({button:'right'});
  await page.getByRole('menuitem',{name:'Remove from this page'}).click();
  await expect(page.locator('.la-board')).toHaveAttribute('data-nodes','1');
  expect(await documents(root,'entity')).toEqual(before);
});

test('linked pages follow one hop, come back to the same view and report a deleted target',async({example})=>{
  const {page,root}=await example('sea-of-glass');
  await addPage(page,'Board');
  await page.getByRole('heading',{name:'New board',level:1}).getByRole('button').click();
  await page.getByLabel('Page name').fill('Harbour');
  await page.keyboard.press('Enter');
  await shown(page,'Harbour');
  await add(page,'Остров Лир');
  await expect(page.locator('.la-board')).toHaveAttribute('data-nodes','1');
  await actions(page,'Harbour');
  await page.getByRole('menuitem',{name:'Duplicate'}).click();
  await expect(page.getByRole('heading',{name:'Harbour copy',level:1})).toBeVisible();
  const [first,second]=(await documents(root,'sheet')).sort((a:any,b:any)=>a.name.length-b.name.length);
  expect(second.placements[0].id).not.toBe(first.placements[0].id);
  expect(second.placements[0].ref).toEqual(first.placements[0].ref);
  await openRow(page,'Harbour');
  await node(page,'Остров Лир').click({button:'right'});
  await page.getByRole('menuitem',{name:'Link to a page'}).click();
  await page.getByRole('dialog',{name:'Link to a page'}).getByRole('option',{name:'Harbour copy'}).click();
  const links=page.getByRole('navigation',{name:'Linked pages'});
  await expect(links.getByRole('button',{name:'Harbour copy',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Zoom in'}).click();
  const scale=await page.locator('.la-zoom').innerText();
  await links.getByRole('button',{name:'Harbour copy',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Harbour copy',level:1})).toBeVisible();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Harbour',exact:true,level:1})).toBeVisible();
  await expect.poll(()=>page.locator('.la-zoom').innerText()).toBe(scale);
  // The link is navigation. It must never count as a relation.
  await expect(page.locator('.la-board')).toHaveAttribute('data-edges','0');
  await actions(page,'Harbour copy');
  await page.getByRole('menuitem',{name:'Delete'}).click();
  await page.getByRole('button',{name:'Delete page'}).click();
  await expect(links.getByText('Page deleted')).toBeVisible();
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(links.getByRole('button',{name:'Harbour copy',exact:true})).toBeVisible();
});

test('a shared record renamed once has its new name on every page',async({example})=>{
  const {page}=await example('sea-of-glass');
  await addPage(page,'Board');
  await add(page,'Маяк');
  await node(page,'Маяк').click();
  await page.locator('.li-inspector h2 .ld-text').click();
  await page.getByLabel('Entity name',{exact:true}).fill('Старый маяк');
  await page.keyboard.press('Enter');
  await expect(node(page,'Старый маяк')).toBeVisible();
  await find(page,'Старый маяк');
  await expect(page.locator('.li-inspector').getByRole('heading',{name:'Старый маяк',level:2})).toBeVisible();
});
