import {expect,stored,test} from './session';
import type {Page} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

async function seed(root:string,docs:Record<string,unknown>[]){
  await Promise.all(docs.map(async doc=>{
    const path=join(root,pathFor(doc));
    await mkdir(join(path,'..'),{recursive:true});
    await writeFile(path,formatDoc({lore:2,body:'Article',...doc}));
  }));
}
const side=(page:Page)=>page.getByRole('navigation',{name:'Project structure'});
const node=(page:Page,name:string)=>side(page).getByRole('treeitem',{name,exact:true});
const tree=(page:Page)=>side(page).getByRole('treeitem').evaluateAll(rows=>rows.map(row=>'  '.repeat(Number(row.getAttribute('aria-level'))-1)+row.getAttribute('aria-label')));
const pages=(page:Page)=>page.getByRole('region',{name:'Pages'});
async function actions(page:Page,name:string,item:string){
  const row=node(page,name).or(pages(page).getByRole('listitem').filter({hasText:name})).first();
  await row.hover();
  await row.getByRole('button',{name:'Actions for '+name,exact:true}).click();
  await page.getByRole('menuitem',{name:item,exact:true}).click();
}
async function named(page:Page,before:string,name:string){
  const field=side(page).getByRole('textbox',{name:'Rename '+before});
  await expect(field).toBeFocused();
  await field.fill(name);await field.press('Enter');
}
async function world(root:string){
  await seed(root,[{kind:'category',id:'places',name:'Places'},{kind:'category',id:'harbours',name:'Harbours',parent:'places'},{kind:'category',id:'people',name:'People'}]);
  await seed(root,[...['Gate','Tower','Well','Yard'].map((name,order)=>({kind:'entity',id:name.toLowerCase(),name,category:'places',order})),
    {kind:'entity',id:'pier',name:'Pier',category:'harbours',order:9},{kind:'entity',id:'mara',name:'Mara',category:'people',order:10}]);
}

test('places are sorted into folders by hand, by menu and several at once',async({fixture:{page,root}})=>{
  await world(root);
  await expect(node(page,'Yard')).toBeVisible();
  await actions(page,'Places','New folder inside');
  await named(page,'New folder','Lir island');
  await expect(node(page,'Lir island')).toHaveAttribute('aria-level','2');
  await actions(page,'Lir island','New folder inside');
  await named(page,'New folder','Port');
  await expect(node(page,'Port')).toHaveAttribute('aria-level','3');
  // One record by mouse. Its fields stay: the category does not change.
  await node(page,'Gate').dragTo(node(page,'Port'));
  await expect(node(page,'Gate')).toHaveAttribute('aria-level','4');
  expect(await stored(root,{kind:'entity',id:'gate',category:'places'} as never)).toMatchObject({category:'places'});
  // A record of a narrower category keeps it.
  await actions(page,'Pier','Move to…');
  const dialog=page.getByRole('dialog',{name:'Move Pier'});
  await dialog.getByRole('option',{name:'Port',exact:true}).click();
  await expect(node(page,'Pier')).toHaveAttribute('aria-level','4');
  expect((await stored(root,{kind:'entity',id:'pier',category:'harbours'} as never)).category).toBe('harbours');
  // A run of records travels together, and one undo brings it back.
  await node(page,'Tower').click();
  await node(page,'Yard').click({modifiers:['Shift']});
  await expect(side(page).locator('[data-picked]')).toHaveCount(3);
  await node(page,'Well').dragTo(node(page,'Lir island'));
  await expect.poll(()=>tree(page)).toEqual(expect.arrayContaining(['    Tower','    Well','    Yard']));
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect.poll(()=>tree(page)).toEqual(expect.arrayContaining(['  Tower','  Well','  Yard']));
  // Without the folder its content is one level up, and nothing is lost.
  await actions(page,'Port','Delete folder');
  await page.getByRole('button',{name:'Delete folder',exact:true}).click();
  await expect(node(page,'Port')).toHaveCount(0);
  await expect.poll(()=>tree(page)).toEqual(expect.arrayContaining(['    Gate','    Pier']));
});

test('a folder at the top collects categories, survives a reload and a found record opens it',async({fixture:{page,root}})=>{
  await world(root);
  await side(page).getByRole('button',{name:'New category or folder'}).click();
  await page.getByRole('menuitem',{name:'New folder'}).click();
  await named(page,'New folder','World');
  await node(page,'Places').dragTo(node(page,'World'));
  await expect(node(page,'Places')).toHaveAttribute('aria-level','2');
  await actions(page,'People','Move to…');
  await page.getByRole('option',{name:'World',exact:true}).click();
  await expect(node(page,'People')).toHaveAttribute('aria-level','2');
  await expect(node(page,'World').locator('small')).toHaveText('6');
  // A folder of categories is no place for a record.
  await node(page,'Mara').dragTo(node(page,'World'));
  await expect(node(page,'Mara')).toHaveAttribute('aria-level','3');
  await page.reload();
  await expect(node(page,'Places')).toHaveAttribute('aria-level','2');
  await side(page).getByRole('button',{name:'Collapse folders'}).click();
  await expect(node(page,'Places')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Pier');
  await page.getByRole('option',{name:/Pier/}).first().click();
  await expect(node(page,'Pier')).toHaveAttribute('aria-selected','true');
  await expect(node(page,'Pier')).toHaveAttribute('aria-level','4');
});

test('a new record starts in the folder it was asked for',async({fixture:{page,root}})=>{
  await world(root);
  await actions(page,'Places','New folder inside');
  await named(page,'New folder','Lir');
  await node(page,'Lir').hover();
  await side(page).getByRole('button',{name:'Create inside Lir'}).click();
  await page.getByLabel('Entity name',{exact:true}).fill('Cove');
  await page.keyboard.press('Enter');
  await expect(node(page,'Cove')).toHaveAttribute('aria-level','3');
});

test('boards and plans stand in folders of their own',async({example})=>{
  const {page}=await example('emberfall');
  await pages(page).getByRole('button',{name:'New page'}).click();
  await page.getByRole('menuitem',{name:'Folder',exact:true}).click();
  await named(page,'New folder','Release');
  const folder=pages(page).getByRole('button',{name:'Release',exact:true});
  await expect(folder).toHaveAttribute('aria-expanded','true');
  await pages(page).getByRole('listitem').filter({hasText:'World map'}).dragTo(folder);
  const row=(name:string)=>pages(page).getByRole('listitem').filter({hasText:name});
  await expect(row('World map')).toHaveCSS('padding-left','26px');
  await actions(page,'Demo in spring','Move to…');
  await page.getByRole('option',{name:'Release',exact:true}).click();
  await expect(row('Demo in spring')).toHaveCSS('padding-left','26px');
  const map=pages(page).getByRole('button',{name:'World map',exact:true});
  await folder.click();
  await expect(map).toHaveCount(0);
  await folder.click();
  await map.click();
  await expect(page.locator('.la-board')).toBeVisible();
  // Typing a name nobody has yet makes the folder on the way.
  await actions(page,'World map','Move to…');
  await page.getByRole('combobox',{name:'Find a folder'}).fill('Maps');
  await page.keyboard.press('Enter');
  await expect(pages(page).getByRole('button',{name:'Maps',exact:true})).toBeVisible();
  await expect(map).toBeVisible();
  await expect(pages(page).getByRole('button',{name:'Overview',exact:true})).toBeVisible();
});

test('on a phone everything moves through the menu',async({fixture:{page,root}})=>{
  await page.setViewportSize({width:390,height:844});
  await world(root);
  await page.getByRole('button',{name:'Show structure'}).click();
  await actions(page,'Gate','Move to…');
  const dialog=page.getByRole('dialog',{name:'Move Gate'});
  await dialog.getByRole('combobox').fill('Lir');
  await dialog.getByRole('option',{name:/New folder/}).click();
  await expect(node(page,'Lir')).toHaveAttribute('aria-level','2');
  await expect(node(page,'Gate')).toHaveAttribute('aria-level','3');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
