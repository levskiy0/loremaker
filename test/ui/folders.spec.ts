import {expect,readSaved,stored,test,unfold} from './session';
import type {Page} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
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
async function actions(page:Page,name:string,item:string){
  const row=node(page,name).first();
  await row.hover();
  await row.getByRole('button',{name:'Actions for '+name,exact:true}).click();
  await page.getByRole('menuitem',{name:item,exact:true}).click();
}
// What a section can hold is made by its own plus.
async function create(page:Page,section:string,item:string){
  await node(page,section).hover();
  await node(page,section).getByRole('button',{name:'Create inside '+section,exact:true}).click();
  await page.getByRole('menuitem',{name:item,exact:true}).click();
}
const flip=(page:Page,name:string)=>node(page,name).locator('[data-flip]').click();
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
  await expect(node(page,'Lir island')).toHaveAttribute('aria-level','3');
  await actions(page,'Lir island','New folder inside');
  await named(page,'New folder','Port');
  await expect(node(page,'Port')).toHaveAttribute('aria-level','4');
  // One record by mouse. Its fields stay: the category does not change.
  await node(page,'Gate').dragTo(node(page,'Port'));
  await expect(node(page,'Gate')).toHaveAttribute('aria-level','5');
  expect(await stored(root,{kind:'entity',id:'gate',category:'places'} as never)).toMatchObject({category:'places'});
  // A record of a narrower category keeps it.
  await actions(page,'Pier','Move to…');
  const dialog=page.getByRole('dialog',{name:'Move Pier'});
  await dialog.getByRole('option',{name:'Port',exact:true}).click();
  await expect(node(page,'Pier')).toHaveAttribute('aria-level','5');
  expect((await stored(root,{kind:'entity',id:'pier',category:'harbours'} as never)).category).toBe('harbours');
  // A run of records travels together, and one undo brings it back.
  await node(page,'Tower').click();
  await node(page,'Yard').click({modifiers:['Shift']});
  await expect(side(page).locator('[data-picked]')).toHaveCount(3);
  await node(page,'Well').dragTo(node(page,'Lir island'));
  await expect.poll(()=>tree(page)).toEqual(expect.arrayContaining(['      Tower','      Well','      Yard']));
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect.poll(()=>tree(page)).toEqual(expect.arrayContaining(['    Tower','    Well','    Yard']));
  // Without the folder its content is one level up, and nothing is lost.
  await actions(page,'Port','Delete folder');
  await page.getByRole('button',{name:'Delete folder',exact:true}).click();
  await expect(node(page,'Port')).toHaveCount(0);
  await expect.poll(()=>tree(page)).toEqual(expect.arrayContaining(['      Gate','      Pier']));
});

test('a folder at the top collects categories, survives a reload and a found record opens it',async({fixture:{page,root}})=>{
  await world(root);
  await expect(node(page,'Mara')).toBeVisible();
  await create(page,'Knowledge base','Folder');
  await named(page,'New folder','World');
  await node(page,'Places').dragTo(node(page,'World'));
  await expect(node(page,'Places')).toHaveAttribute('aria-level','3');
  await actions(page,'People','Move to…');
  await page.getByRole('option',{name:'World',exact:true}).click();
  await expect(node(page,'People')).toHaveAttribute('aria-level','3');
  await expect(node(page,'World').locator('small')).toHaveText('6');
  // A folder of categories is no place for a record.
  await node(page,'Mara').dragTo(node(page,'World'));
  await expect(node(page,'Mara')).toHaveAttribute('aria-level','4');
  await page.reload();
  await expect(node(page,'Places')).toHaveAttribute('aria-level','3');
  await side(page).getByRole('button',{name:'Collapse folders'}).click();
  await expect(node(page,'Places')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Pier');
  await page.getByRole('option',{name:/Pier/}).first().click();
  await expect(node(page,'Pier')).toHaveAttribute('aria-selected','true');
  await expect(node(page,'Pier')).toHaveAttribute('aria-level','5');
});

test('the graph shows one folder of a category with what is linked to it',async({fixture:{page,root}})=>{
  const manifest=parseDoc('project.md',await readSaved(join(root,'project.md'))),project=manifest.id;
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
  const linked=async()=>{await page.getByRole('button',{name:'Graph settings'}).click();await page.getByRole('switch',{name:'With linked records'}).click();await page.keyboard.press('Escape')};
  await node(page,'Port').locator('.lb-name').click();
  await shown('gate','yard','cellar');
  await expect(side(page)).toContainText('Only Port on the graph');
  await actions(page,'People','Add only its linked records');
  await shown('gate','yard','cellar','mara');
  await linked();
  await shown('gate','yard','cellar','mara','iron');

  // The eye takes a folder inside away, and brings a neighbour in.
  await linked();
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
  await expect(node(page,'Cove')).toHaveAttribute('aria-level','4');
});

test('boards and plans stand in folders of their own',async({example})=>{
  const {page}=await example('emberfall');
  await unfold(page,'Boards and plans');
  await create(page,'Boards and plans','Folder');
  await named(page,'New folder','Release');
  const folder=node(page,'Release');
  await expect(folder).toHaveAttribute('aria-expanded','true');
  await node(page,'World map').dragTo(folder);
  await expect(node(page,'World map')).toHaveAttribute('aria-level','3');
  await actions(page,'Demo in spring','Move to…');
  await page.getByRole('option',{name:'Release',exact:true}).click();
  await expect(node(page,'Demo in spring')).toHaveAttribute('aria-level','3');
  await flip(page,'Release');
  await expect(node(page,'World map')).toHaveCount(0);
  await flip(page,'Release');
  await node(page,'World map').click();
  await expect(page.locator('.la-board')).toBeVisible();
  await expect(node(page,'World map')).toHaveAttribute('aria-selected','true');
  // Typing a name nobody has yet makes the folder on the way.
  await actions(page,'World map','Move to…');
  await page.getByRole('combobox',{name:'Find a folder'}).fill('Maps');
  await page.keyboard.press('Enter');
  await expect(node(page,'Maps')).toBeVisible();
  await expect(node(page,'World map')).toHaveAttribute('aria-level','3');
  await expect(node(page,'Overview')).toBeVisible();
});

test('one panel holds drawings, boards, quests, records and the data model, one of them open',async({example})=>{
  const {page}=await example('emberfall');
  await expect(side(page).getByRole('tree')).toHaveCount(1);
  await expect(node(page,'Characters')).toHaveAttribute('aria-level','2');
  const names=['Overview','Knowledge base','Drawings','Boards and plans','Quests','Upgrade trees','Data model'];
  const top=side(page).getByRole('treeitem',{level:1}),open=()=>top.evaluateAll(rows=>rows.filter(row=>row.getAttribute('aria-expanded')==='true').map(row=>row.getAttribute('aria-label')));
  expect(await top.evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label')))).toEqual(names);
  expect(await open()).toEqual(['Knowledge base']);
  await node(page,'Overview').click();
  // Every section is in sight whatever is open, and stays there when the open one scrolls.
  await page.setViewportSize({width:1280,height:640});
  for(const name of names.slice(1)){
    await unfold(page,name);
    expect(await open()).toEqual([name]);
    await side(page).locator('.lb-body').evaluate(box=>{box.scrollTop=9999});
    for(const other of names)await expect(node(page,other).and(top)).toBeInViewport({ratio:1});
  }
  // The page on screen is not disturbed by looking around.
  await expect(node(page,'Overview')).toHaveAttribute('aria-selected','true');
  // Whatever opens elsewhere is shown where it stands.
  await page.keyboard.press('ControlOrMeta+k');await page.keyboard.type('Mira Holt');
  await page.getByRole('option',{name:/Mira Holt/}).first().click();
  await expect(node(page,'Mira Holt')).toHaveAttribute('aria-selected','true');
  expect(await open()).toEqual(['Knowledge base']);
  // What was open is open again after a reload.
  await unfold(page,'Drawings');
  await node(page,'World').locator('[data-flip]').click();
  await page.reload();
  await expect(node(page,'World')).toHaveAttribute('aria-expanded','false');
  expect(await open()).toEqual(['Drawings']);
});

test('drawings are sorted into categories inside categories, and it lasts',async({example})=>{
  const {page,root}=await example('emberfall');
  const drawing=(name:string)=>side(page).locator('[data-key^="page/draw-"]').and(node(page,name));
  await unfold(page,'Drawings');
  await actions(page,'Drawings','New folder inside');
  await named(page,'New folder','Halls');
  await actions(page,'Halls','New folder inside');
  await named(page,'New folder','Inns');
  await drawing('The Last Lamp').dragTo(node(page,'Inns'));
  await expect(drawing('The Last Lamp')).toHaveAttribute('aria-level','4');
  // A new drawing starts in the folder it was asked for.
  await node(page,'Halls').hover();
  await node(page,'Halls').getByRole('button',{name:'Create inside Halls'}).click();
  await page.getByRole('menuitem',{name:'Drawing',exact:true}).click();
  await expect(node(page,'New drawing')).toHaveAttribute('aria-level','3');
  await expect(node(page,'New drawing')).toHaveAttribute('aria-selected','true');
  await page.reload();
  await expect(drawing('The Last Lamp')).toHaveAttribute('aria-level','4');
  const folders=parseDoc('project.md',await readSaved(join(root,'project.md'))).folders;
  expect(folders.find((item:{name:string})=>item.name==='Inns')).toMatchObject({kind:'drawings',parent:folders.find((item:{name:string})=>item.name==='Halls').id});
  // Without both folders the drawing is back at the top of its section.
  for(const name of ['Inns','Halls']){
    await actions(page,name,'Delete folder');
    await page.getByRole('button',{name:'Delete folder',exact:true}).click();
    await expect(node(page,name)).toHaveCount(0);
  }
  await expect(drawing('The Last Lamp')).toHaveAttribute('aria-level','2');
});

test('a drawing dropped on another one takes its place, also in another folder',async({example})=>{
  const {page}=await example('emberfall');
  const drawn=()=>side(page).locator('[data-key^="page/draw-"]').evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label')+' '+row.getAttribute('aria-level')));
  const drawing=(id:string)=>side(page).locator(`[data-key="page/${id}"]`);
  await unfold(page,'Drawings');
  await expect.poll(drawn).toEqual(['Keeper’s blade 3','Kestrel 3','Port Ember 4','The Last Lamp 4','Old lighthouse 4','The world 3']);
  await drawing('draw-tavern').dragTo(drawing('draw-port'));
  await expect.poll(drawn).toEqual(['Keeper’s blade 3','Kestrel 3','The Last Lamp 4','Port Ember 4','Old lighthouse 4','The world 3']);
  await drawing('draw-port').dragTo(drawing('draw-blade'));
  await expect.poll(drawn).toEqual(['Port Ember 3','Keeper’s blade 3','Kestrel 3','The Last Lamp 4','Old lighthouse 4','The world 3']);
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect.poll(drawn).toEqual(['Keeper’s blade 3','Kestrel 3','The Last Lamp 4','Port Ember 4','Old lighthouse 4','The world 3']);
});

test('the data model is a tree of definitions that open on the diagram',async({example})=>{
  const {page,root}=await example('emberfall');
  const model=(name:string)=>side(page).locator('[data-key^="model/"]').and(node(page,name));
  await node(page,'Data model').locator('[data-flip]').click();
  await model('Characters').locator('[data-flip]').click();
  await expect(model('Playable')).toHaveAttribute('aria-level','3');
  await expect(model('Relations')).toBeVisible();
  await flip(page,'Relations');
  await expect(model('leads to')).toHaveAttribute('aria-level','3');
  await create(page,'Data model','Folder');
  await named(page,'New folder','Travel');
  await actions(page,'leads to','Move to…');
  await page.getByRole('option',{name:'Travel',exact:true}).click();
  await expect.poll(()=>tree(page)).toEqual(expect.arrayContaining(['  Travel','    leads to']));
  await expect.poll(async()=>(await stored(root,{kind:'relation',id:'rel-road'} as never)).folder).toMatch(/^folder-/);
  // A folder of relations alone has nothing to show among the records.
  await expect(node(page,'Travel')).toHaveCount(1);
  await model('Playable').click();
  await expect(page.getByRole('region',{name:'Data model',exact:true})).toBeVisible();
  await expect(model('Playable')).toHaveAttribute('aria-selected','true');
});

test('a click opens what a row stands for, and only the arrow unfolds it',async({example})=>{
  const {page}=await example('emberfall'),view=(name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true}).click();
  const main=page.locator('.la-main'),state=()=>side(page).locator('.lb-body [role=treeitem]').evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label')+' '+row.getAttribute('aria-expanded')));
  await expect(node(page,'Mainland')).toBeVisible();
  await expect(node(page,'Kestrel')).toBeVisible();
  const at=(key:string)=>side(page).locator(`[data-key="${key}"]`);
  const opens=async(key:string,shown:()=>Promise<unknown>)=>{
    const unfolded=await at(key).getAttribute('aria-expanded'),inside=await at(key).getAttribute('aria-level')!=='1',before=inside?await state():[];
    await at(key).locator('.lb-name').click();
    await shown();
    await expect(at(key)).toHaveAttribute('aria-selected','true');
    await expect(side(page).locator('[aria-selected=true]')).toHaveCount(1);
    if(inside)expect(await state()).toEqual(before);else expect(await at(key).getAttribute('aria-expanded'),key).toBe(unfolded);
  };
  const unfolded=async(key:string)=>{if(await at(key).getAttribute('aria-expanded')==='false')await at(key).locator('[data-flip]').click()};
  const title=(name:string)=>()=>expect(main.getByRole('heading',{name,level:1})).toBeVisible();
  const rows=(...names:string[])=>async()=>{for(const name of names)await expect(main.getByRole('gridcell',{name:name+' · Name'})).toBeVisible()};
  await opens('section/drawings',async()=>{
    await title('Drawings')();
    // All of them are in sight, each under the folder it stands in.
    await expect(main.getByRole('button',{name:/^Open the drawing /})).toHaveCount(6);
    await expect(main.getByRole('heading',{level:2})).toHaveText(['Gear','World','World / Towns and houses']);
  });
  await opens('section/pages',title('Boards and plans'));
  await page.getByRole('treeitem',{name:'Overview'}).click();
  await opens('category/cat-process',title('Quests'));
  await opens('section/drawings',title('Drawings'));
  await unfolded('section/drawings');
  await opens('folder/folder-towns',title('Towns and houses'));
  // The knowledge base is a table for as long as a person wants one.
  await opens('section/lore',()=>expect(main.getByRole('region',{name:'Neighborhood'})).toBeVisible());
  await view('Table');
  await rows('Mira Holt')();
  await unfolded('section/lore');
  await opens('category/cat-character',rows('Mira Holt'));
  const first=side(page).locator('[data-key^="folder/"]').and(node(page,'Mainland'));
  await opens((await first.getAttribute('data-key'))!,async()=>{
    await rows('Port Ember')();
    await expect(main.getByRole('gridcell',{name:'The Quiet Deep · Name'})).toHaveCount(0);
  });
  // The graph and the wiki stay as well, and show that part only.
  await view('Graph');
  await opens('category/cat-character',()=>expect(main.locator('.la-node[data-entity]')).toHaveCount(4));
  await view('Wiki');
  await opens('category/cat-place',title('Places'));
  // Processes have cards of their own, and can be read in the same ways.
  await opens('category/cat-process',title('Quests'));
  await view('Cards');
  await expect(main.locator('.lo-card').first()).toBeVisible();
  await view('Table');
  await opens('section/lore',rows('Mira Holt'));
  await unfolded('section/lore');
  await opens('category/cat-character',rows('Mira Holt'));
  // The arrow unfolds and leaves the page where it is.
  await at('category/cat-character').locator('[data-flip]').click();
  await expect(node(page,'Mira Holt')).toHaveCount(0);
  await rows('Mira Holt')();
  // Keys do the same: Enter opens, an arrow unfolds.
  await at('section/drawings').focus();
  await page.keyboard.press('Enter');
  await title('Drawings')();
  await page.keyboard.press('ArrowLeft');
  await expect(at('section/drawings')).toHaveAttribute('aria-expanded','false');
});

test('the page of a folder leads further, makes things in it and has a way back up',async({example})=>{
  const {page}=await example('emberfall');
  const main=page.locator('.la-main');
  await unfold(page,'Drawings');
  await node(page,'World').locator('.lb-name').click();
  await main.getByRole('button',{name:'Towns and houses'}).click();
  await expect(main.getByRole('heading',{name:'Towns and houses',level:1})).toBeVisible();
  await expect(main.getByRole('button',{name:/^Open the drawing /})).toHaveCount(3);
  await main.getByRole('navigation',{name:'Where it lies'}).getByRole('button',{name:'World'}).click();
  await expect(main.getByRole('heading',{name:'World',level:1})).toBeVisible();
  await main.getByRole('button',{name:'New drawing'}).click();
  await expect(node(page,'New drawing')).toHaveAttribute('aria-level','3');
  // An empty folder says so and still offers the first step.
  await create(page,'Drawings','Folder');
  await named(page,'New folder','Later');
  await node(page,'Later').locator('.lb-name').click();
  await expect(main.getByText('Nothing here yet')).toBeVisible();
  await expect(main.getByRole('button',{name:'New drawing'})).toBeVisible();
});

test('two clicks rename only what was open already, and never lead away',async({example})=>{
  const {page}=await example('emberfall');
  await unfold(page,'Drawings');
  const title=()=>page.locator('.la-main h1'),field=side(page).getByRole('textbox',{name:/^Rename /});
  await node(page,'World').locator('.lb-name').dblclick();
  await expect(title()).toHaveText('World');
  await expect(field).toHaveCount(0);
  await node(page,'World').locator('.lb-name').dblclick();
  await expect(field).toBeFocused();
  await expect(title()).toHaveText('World');
});

test('the other views show whose drawing it is, and the mode returns to it',async({example})=>{
  const {page}=await example('emberfall'),mode=(name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true}).click();
  await unfold(page,'Drawings');
  await node(page,'Keeper’s blade').click();
  await expect(page.locator('.dw-page')).toBeVisible();
  await mode('Wiki');
  await expect(page.getByRole('heading',{name:'Keeper’s blade'}).first()).toBeVisible();
  await expect(side(page).locator('.lb-row[data-entity][aria-selected=true]')).toHaveAttribute('aria-label','Keeper’s blade');
  await mode('Drawing');
  await expect(page.locator('.lp-head h1')).toHaveText('Keeper’s blade');
  await expect(side(page).locator('[data-key="page/draw-blade"]')).toHaveAttribute('aria-selected','true');
  // The drawings have their own views: all of them as cards, and the open one.
  await unfold(page,'Drawings');
  await node(page,'The world').click();
  await expect(page.locator('.dw-page')).toBeVisible();
  await expect(page.getByRole('group',{name:'Project view'}).getByRole('button')).toHaveText(['Cards','Drawing']);
  await mode('Cards');
  await expect(page.locator('.lo-drawing').first()).toBeVisible();
  await mode('Drawing');
  await expect(page.locator('.dw-page')).toBeVisible();
  // The overview stands for the whole project.
  await page.getByRole('treeitem',{name:'Overview'}).click();
  await expect(page.getByRole('group',{name:'Project view'}).getByRole('button')).toHaveText(['Graph','Wiki','Table']);
});

test('a record opens in the view at hand, and a step inside its own process',async({example})=>{
  const {page}=await example('emberfall'),view=(name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true});
  await unfold(page,'Knowledge base');
  await view('Table').click();
  await node(page,'Kestrel').click();
  await expect(view('Table')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.la-main tr[aria-selected=true]').getByRole('gridcell',{name:'Kestrel · Name'})).toBeVisible();
  await expect(page.locator('.li-inspector').getByRole('heading',{name:'Kestrel',level:2})).toBeVisible();
  await view('Wiki').click();
  await node(page,'Mira Holt').click();
  await expect(view('Wiki')).toHaveAttribute('aria-pressed','true');
  await unfold(page,'Quests');
  const quest=side(page).locator('.lb-row[data-drawn=flow]').first();
  await quest.click();
  await expect(view('Diagram')).toHaveAttribute('aria-pressed','true');
  await quest.locator('[data-flip]').click();
  const step=side(page).locator('.lb-row[data-entity][aria-level="3"]').first(),name=(await step.getAttribute('aria-label'))!;
  await step.click();
  await expect(page.locator('.la-side h2')).toHaveText(name);
  await expect(view('Diagram')).toHaveAttribute('aria-pressed','true');
});

test('an empty project shows only what it can use',async({fixture:{page,root}})=>{
  await expect(node(page,'Knowledge base')).toBeVisible();
  expect(await tree(page)).toEqual(['Overview','Knowledge base','Data model']);
});

test('the arrow of a row is easy to hit on a desk and on a phone',async({example})=>{
  const {page}=await example('emberfall');
  await unfold(page,'Drawings');
  const size=async()=>(await node(page,'World').locator('[data-flip]').boundingBox())!;
  await expect(node(page,'World')).toBeVisible();
  expect((await size()).width).toBeGreaterThanOrEqual(24);
  expect((await size()).height).toBeGreaterThanOrEqual(28);
});

test('folders of records stand as tabs beside their category, and search stays inside',async({fixture:{page,root}})=>{
  const manifest=parseDoc('project.md',await readSaved(join(root,'project.md')));
  await writeFile(join(root,'project.md'),formatDoc({...manifest,folders:[{id:'port',name:'Port',kind:'records',of:'places'},{id:'docks',name:'Docks',kind:'records',of:'places',parent:'port'}]}));
  await world(root);
  await seed(root,[{kind:'entity',id:'gate',name:'Gate',category:'places',folder:'port'},{kind:'entity',id:'yard',name:'Yard',category:'places',folder:'docks'}]);
  await node(page,'Port').locator('.lb-name').click();
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Table'}).click();
  const table=page.getByRole('region',{name:'Table'}),names=()=>table.locator('tr[data-row-id]').evaluateAll(rows=>rows.map(row=>(row as HTMLElement).dataset.rowId).sort());
  await expect.poll(names).toEqual(['gate','yard']);
  await table.getByRole('searchbox',{name:'Find row by name'}).fill('a');
  await expect.poll(names).toEqual(['gate','yard']);
  await table.getByRole('searchbox',{name:'Find row by name'}).fill('tow');
  await expect(table.getByText('Nothing matches.')).toBeVisible();
  await table.getByRole('navigation',{name:'Categories'}).getByRole('button',{name:/^Docks/}).click();
  await expect.poll(names).toEqual(['yard']);
  // A row added here belongs here.
  await table.getByRole('button',{name:'Add row'}).click();
  await page.keyboard.type('Slip');await page.keyboard.press('Enter');
  await expect.poll(async()=>(await names()).length).toBe(2);
  // The tab that was opened in the table is unfolded here as well.
  await flip(page,'Docks');
  await expect(node(page,'Slip')).toHaveAttribute('aria-level','5');
});

test('one filter finds pages, definitions and records',async({example})=>{
  const {page}=await example('emberfall');
  const filter=side(page).getByRole('searchbox',{name:'Filter structure'});
  await filter.fill('port');
  await expect(side(page).locator('[data-key="page/draw-port"]')).toBeVisible();
  await expect(side(page).locator('[data-entity="loc-port"]')).toBeVisible();
  // A name that is called so comes first, and everything says where it stands.
  await expect(side(page).getByRole('treeitem').first()).toHaveAccessibleName('Port Ember');
  await expect(side(page).locator('[data-entity="loc-port"] small')).toHaveText('Places');
  await filter.press('ArrowDown');
  await expect(side(page).getByRole('treeitem').first()).toBeFocused();
  await filter.fill('mira holt');
  await expect(side(page).getByRole('treeitem').first()).toHaveAccessibleName('Mira Holt');
  await filter.press('Enter');
  await expect(page.getByRole('complementary').or(page.locator('.la-main')).getByRole('heading',{name:'Mira Holt'}).first()).toBeVisible();
  await filter.fill('charact');
  await expect(side(page).locator('[data-key="model/category/cat-character"]')).toBeVisible();
  await filter.fill('zzzz');
  await expect(side(page).getByRole('treeitem')).toHaveCount(0);
  await expect(side(page).getByRole('status')).toContainText('Nothing matches');
  await filter.press('Escape');
  await expect(node(page,'Knowledge base')).toBeVisible();
});

test('on a phone everything moves through the menu',async({fixture:{page,root}})=>{
  await page.setViewportSize({width:390,height:844});
  await world(root);
  await page.getByRole('button',{name:'Show structure'}).click();
  await actions(page,'Gate','Move to…');
  const dialog=page.getByRole('dialog',{name:'Move Gate'});
  await dialog.getByRole('combobox').fill('Lir');
  await dialog.getByRole('option',{name:/New folder/}).click();
  await expect(node(page,'Lir')).toHaveAttribute('aria-level','3');
  await expect(node(page,'Gate')).toHaveAttribute('aria-level','4');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('what is folded while a folder is being saved stays folded',async({fixture:{page,root}})=>{
  await world(root);
  await expect(node(page,'Yard')).toBeVisible();
  await expect(node(page,'Mara')).toBeVisible();
  // The desktop app has no requests to slow down. The outline is the same there.
  let slow=true;
  await page.route('**/api/v2/preview',async route=>{if(slow){slow=false;await new Promise(done=>setTimeout(done,900))}await route.continue()});
  await create(page,'Knowledge base','Folder');
  await node(page,'People').press('ArrowLeft');
  await expect(node(page,'Mara')).toHaveCount(0);
  await expect(side(page).getByRole('textbox',{name:'Rename New folder'})).toBeFocused();
  await expect(node(page,'People')).toHaveAttribute('aria-expanded','false');
});

test('the sections of the tree stand as a person puts them, for everyone who opens the project',async({example})=>{
  const {page,root}=await example('emberfall');
  const top=side(page).getByRole('treeitem',{level:1}),names=()=>top.evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label')));
  const sections=['Knowledge base','Drawings','Boards and plans','Quests','Upgrade trees','Data model'];
  await expect.poll(names).toEqual(['Overview',...sections]);
  // By hand, onto the place of another section.
  await node(page,'Quests').and(top).dragTo(node(page,'Drawings').and(top));
  const moved=['Overview','Knowledge base','Quests','Drawings','Boards and plans','Upgrade trees','Data model'];
  await expect.poll(names).toEqual(moved);
  // Without a mouse, from the menu of the section.
  await node(page,'Data model').and(top).hover();
  await side(page).getByRole('button',{name:'Actions for Data model'}).click();
  await page.getByRole('menuitem',{name:'Move up'}).click();
  const last=['Overview','Knowledge base','Quests','Drawings','Boards and plans','Data model','Upgrade trees'];
  await expect.poll(names).toEqual(last);
  await expect.poll(async()=>String(await readSaved(join(root,'project.md')))).toMatch(/section\/model[\s\S]*category\/cat-tree/);
  await page.reload();
  await expect.poll(names).toEqual(last);
  // Overview never moves.
  await node(page,'Drawings').and(top).dragTo(node(page,'Overview').and(top));
  await expect.poll(names).toEqual(last);
});
