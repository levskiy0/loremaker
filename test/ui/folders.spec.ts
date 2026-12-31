import {expect,stored,test} from './session';
import type {Page} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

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
  await expect(node(page,'Mara')).toBeVisible();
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

test('the graph shows one folder of a category with what is linked to it',async({fixture:{page,root}})=>{
  const manifest=parseDoc('project.md',await readFile(join(root,'project.md'))),project=manifest.id;
  await writeFile(join(root,'project.md'),formatDoc({...manifest,folders:[{id:'port',name:'Port',kind:'records',of:'places'},
    {id:'docks',name:'Docks',kind:'records',of:'places',parent:'port'},{id:'hills',name:'Hills',kind:'records',of:'places'}]}));
  await world(root);
  await seed(root,[{kind:'relation',id:'lives',name:'Lives in'},{kind:'category',id:'ores',name:'Ores'},
    {kind:'entity',id:'gate',name:'Gate',category:'places',folder:'port'},{kind:'entity',id:'yard',name:'Yard',category:'places',folder:'docks'},
    {kind:'entity',id:'well',name:'Well',category:'places',folder:'hills'},{kind:'entity',id:'cellar',name:'Cellar',category:'places',parent:'gate'},
    {kind:'entity',id:'mara',name:'Mara',category:'people',relations:[{id:'r',type:'lives',weight:5,target:{project,id:'yard'}}]},
    {kind:'entity',id:'ivar',name:'Ivar',category:'people',relations:[{id:'r',type:'lives',weight:5,target:{project,id:'well'}}]},
    {kind:'entity',id:'iron',name:'Iron',category:'ores',relations:[{id:'r',type:'lives',weight:5,target:{project,id:'gate'}}]}]);
  await expect(node(page,'Port')).toBeVisible();
  const shown=(...names:string[])=>expect.poll(()=>page.locator('.la-node[data-entity]').evaluateAll(nodes=>nodes.map(item=>(item as HTMLElement).dataset.entity).sort())).toEqual(names.sort());
  await actions(page,'Port','Show only this on the graph');
  await shown('gate','yard','cellar');
  await expect(side(page)).toContainText('Only Port on the graph');
  await actions(page,'People','Add only its linked records');
  await shown('gate','yard','cellar','mara');
  await side(page).getByRole('switch',{name:'With linked records'}).click();
  await shown('gate','yard','cellar','mara','iron');

  // The eye takes a folder inside away, and brings a neighbour in.
  await side(page).getByRole('switch',{name:'With linked records'}).click();
  await node(page,'Port').locator('[data-flip]').click();
  await node(page,'Docks').hover();
  await side(page).getByRole('button',{name:'Hide Docks on the graph'}).click();
  await shown('gate','cellar');
  await node(page,'Hills').hover();
  await side(page).getByRole('button',{name:'Show Hills on the graph'}).click();
  await shown('gate','cellar','well','ivar');
  await expect(side(page)).toContainText('Only Port and Hills on the graph');

  // Without the panel, as on a phone, the filter of the board knows folders too.
  await side(page).getByRole('button',{name:'Hide structure'}).click();
  await page.getByRole('button',{name:'Graph scope'}).click();
  const list=page.getByRole('list',{name:'Categories on the board'});
  await list.getByRole('button',{name:'Expand Places'}).click();
  await list.getByRole('button',{name:'Expand Port'}).click();
  await expect(list.getByRole('checkbox',{name:'Docks'})).not.toBeChecked();
  await list.getByRole('button',{name:'Show only Docks'}).click();
  await shown('yard');
  await page.getByRole('button',{name:'Show all'}).click();
  await shown('gate','tower','yard','well','cellar','pier','mara','ivar','iron');
  // Hiding one folder leaves everything else where it was.
  await list.getByRole('checkbox',{name:'Port'}).click();
  await shown('tower','well','pier','mara','ivar','iron');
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

test('what is folded while a folder is being saved stays folded',async({fixture:{page,root}})=>{
  await world(root);
  await expect(node(page,'Yard')).toBeVisible();
  await expect(node(page,'Mara')).toBeVisible();
  // The desktop app has no requests to slow down. The outline is the same there.
  let slow=true;
  await page.route('**/api/v2/preview',async route=>{if(slow){slow=false;await new Promise(done=>setTimeout(done,900))}await route.continue()});
  await side(page).getByRole('button',{name:'New category or folder'}).click();
  await page.getByRole('menuitem',{name:'New folder'}).click();
  await node(page,'People').press('ArrowLeft');
  await expect(node(page,'Mara')).toHaveCount(0);
  await expect(side(page).getByRole('textbox',{name:'Rename New folder'})).toBeFocused();
  await expect(node(page,'People')).toHaveAttribute('aria-expanded','false');
});
