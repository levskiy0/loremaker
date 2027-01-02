import {test,expect,find,openRecords,rename,visit,readSaved} from './session';
import type {Locator,Page} from 'playwright/test';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
const {parseDoc}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
async function records(root:string):Promise<Doc[]>{
  const files=(await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md')&&!/(^|\/)\./.test(file));
  return Promise.all(files.map(async file=>parseDoc(file,await readSaved(join(root,file)))));
}

const side=(page:Page)=>page.getByRole('navigation',{name:'Project structure'});
const node=(page:Page,name:string)=>side(page).getByRole('treeitem',{name,exact:true});
const views=(page:Page,name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true}).click();
const box=async(item:Locator)=>(await item.boundingBox())!;

test('the structure panel follows the open record and only offers arrows that lead somewhere',async({example})=>{
  const {page}=await example('ferry');
  await visit(page,'bookings','Wiki');
  await expect(node(page,'bookings')).toHaveAttribute('aria-selected','true');
  await expect(node(page,'Bookings DB')).toHaveAttribute('aria-expanded','true');
  // A leaf has nothing inside, so it has no arrow.
  await expect(node(page,'Checkout')).not.toHaveAttribute('aria-expanded');
  await node(page,'bookings').press('ArrowLeft');
  await expect(node(page,'Bookings DB')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(node(page,'bookings')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(node(page,'passengers')).toBeVisible();
  await node(page,'passengers').press('Enter');
  await expect(page.getByRole('heading',{name:'passengers',level:2})).toBeVisible();
  await expect(page.getByRole('button',{name:'Wiki',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('filtering the structure finds a record at any depth',async({example})=>{
  const {page}=await example('ferry');
  const filter=side(page).getByRole('searchbox',{name:'Filter structure'});
  await filter.fill('passenger');
  await expect(node(page,'passengers')).toBeVisible();
  await expect(node(page,'Databases')).toHaveCount(0);
  await filter.press('Escape');
  await expect(filter).toHaveValue('');
  await expect(node(page,'Databases')).toBeVisible();
});

test('hiding a folder takes its records off the graph and one click brings them back',async({example})=>{
  const {page}=await example('sea-of-glass');
  const board=page.getByRole('region',{name:'Neighborhood'});
  await visit(page,'Остров Лир');
  const place=board.getByRole('button',{name:'Маяк',exact:true});
  await expect(place).toBeVisible();
  await node(page,'Места').hover();
  await side(page).getByRole('button',{name:'Hide Места on the graph'}).click();
  await expect(place).toHaveCount(0);
  // The record being read never disappears.
  await expect(board.getByRole('button',{name:'Остров Лир',exact:true})).toBeVisible();
  await expect(side(page)).toContainText('1 category hidden on the graph');
  await side(page).getByRole('button',{name:'Show all'}).click();
  await expect(place).toBeVisible();
});

test('steps and skills stay off the graph until asked for, and go with their owner',async({example})=>{
  const {page,root}=await example('sea-of-glass');
  const docs=await records(root),role=(name:string)=>docs.filter(doc=>doc.kind==='category'&&doc.role===name).map(doc=>doc.id);
  const all=docs.filter(doc=>doc.kind==='entity'),of=(...roles:string[])=>all.filter(doc=>roles.flatMap(role).includes(doc.category)).length;
  expect(of('step')).toBeGreaterThan(5);expect(of('rank')).toBeGreaterThan(5);
  const board=page.getByRole('region',{name:'Neighborhood'}),count=(n:number)=>expect(board).toHaveAttribute('data-nodes',String(n));
  await count(all.length-of('step','rank'));
  const ask=async()=>{await page.getByRole('button',{name:'Graph settings'}).click();await page.getByRole('switch',{name:'Show steps and skills'}).click();await page.keyboard.press('Escape')};
  await ask();
  await count(all.length);
  // The eye of a section takes its steps along.
  const flows=docs.find(doc=>doc.id===role('scenario')[0])!.name;
  await node(page,flows).hover();
  await side(page).getByRole('button',{name:'Hide '+flows+' on the graph'}).click();
  await count(all.length-of('scenario','step'));
  await ask();
  await count(all.length-of('scenario','step','rank'));
});
test('no record of a grouped graph lies over another one',async({example})=>{
  for(const project of ['emberfall','sea-of-glass']){
    const {page}=await example(project);
    const board=page.getByRole('region',{name:'Neighborhood'});
    await expect(board).toHaveAttribute('data-layout','settled',{timeout:30000});
    await page.waitForTimeout(600);
    const over=await board.evaluate(box=>{
      const spots=[...box.querySelectorAll('.la-node[data-entity] .la-frame')].map(node=>{const {x,y,width}=node.getBoundingClientRect();return {name:node.closest('[data-entity]')!.getAttribute('aria-label'),x:x+width/2,y:y+width/2,r:width/2}});
      return {count:spots.length,pairs:spots.flatMap((a,i)=>spots.slice(i+1).filter(b=>Math.hypot(a.x-b.x,a.y-b.y)<a.r+b.r).map(b=>a.name+' / '+b.name))};
    });
    expect(over.count).toBeGreaterThan(20);
    expect(over.pairs,project).toEqual([]);
  }
});

test('the graph shows one category with the records linked to it',async({example})=>{
  const {page,root}=await example('sea-of-glass');
  // What the files say is the measure, also for records past the first page.
  const docs=await records(root),by=(name:string)=>docs.filter(doc=>doc.category===docs.find(item=>item.kind==='category'&&item.name===name)!.id);
  const touching=(one:Doc[],other:Doc[])=>one.filter(a=>other.some(b=>[[a,b],[b,a]].some(([from,to])=>
    from.parent===to.id||(from.relations??[]).some((edge:Doc)=>edge.target.id===to.id))));
  // Steps and skills are not on the graph unless asked for.
  const inner=docs.filter(doc=>doc.kind==='category'&&['step','rank'].includes(doc.role)).map(doc=>doc.id);
  const places=by('Места'),guilds=by('Фракции'),tied=touching(guilds,places);
  expect(tied.length).toBeGreaterThan(0);expect(tied.length).toBeLessThan(guilds.length);
  const board=page.getByRole('region',{name:'Neighborhood'}),count=(n:number)=>expect(board).toHaveAttribute('data-nodes',String(n));
  const run=async(row:string,command:string)=>{
    // The tree can still be filling in and slide away from the pointer.
    await expect(async()=>{
      await node(page,row).hover();
      await side(page).getByRole('button',{name:'Actions for '+row,exact:true}).click({timeout:800});
    }).toPass();
    await page.getByRole('menuitem',{name:command}).click();
  };
  // A click on a category narrows the graph to it.
  await node(page,'Места').locator('.lb-name').click();
  await count(places.length);
  await expect(side(page)).toContainText('Only Места on the graph');
  await expect(page.getByRole('button',{name:'Next page'})).toHaveCount(0);

  await run('Фракции','Add only its linked records');
  await count(places.length+tied.length);
  // A record of the added category without a link stays away.
  const stray=guilds.find(doc=>!tied.includes(doc))!;
  await expect(board.locator('[data-entity="'+tied[0].id+'"]')).toHaveCount(1);
  await expect(board.locator('[data-entity="'+stray.id+'"]')).toHaveCount(0);

  const rest=touching(docs.filter(doc=>doc.kind==='entity'&&!places.includes(doc)&&!inner.includes(doc.category)),places);
  // Whether linked records come along is a setting of the graph, beside its other ones.
  await expect(side(page).getByRole('switch')).toHaveCount(0);
  await page.getByRole('button',{name:'Graph settings'}).click();
  const links=page.getByRole('switch',{name:'With linked records'});
  await expect(links).not.toBeChecked();
  await links.click();
  await page.keyboard.press('Escape');
  await count(places.length+rest.length);
  await run('Фракции','Hide on the graph');
  await count(places.length+rest.length-tied.length);

  // Without the panel the board has the same choice in its own filter.
  await side(page).getByRole('button',{name:'Hide structure'}).click();
  await page.getByRole('button',{name:'Graph scope'}).click();
  const link=page.getByRole('list',{name:'Categories on the board'}).getByRole('button',{name:'Only linked records of Фракции'});
  await expect(link).toHaveAttribute('aria-pressed','false');
  await link.click();
  await expect(link).toHaveAttribute('aria-pressed','true');
  await count(places.length+rest.length);
  await page.getByRole('button',{name:'Show all'}).click();
  // Everything together is there at once.
  await count(docs.filter(doc=>doc.kind==='entity'&&!inner.includes(doc.category)).length);
  await expect(page.getByRole('button',{name:'Next page'})).toHaveCount(0);
});

test('one dialog finds records, browses a category and runs commands from the keyboard',async({example})=>{
  const {page}=await example('ferry');
  const input=page.getByRole('combobox',{name:'Search records and commands'});
  await page.keyboard.press('ControlOrMeta+k');
  await expect(input).toBeFocused();
  await input.fill('sailings');
  await expect(page.getByRole('option',{selected:true})).toContainText('sailings');
  await input.press('ControlOrMeta+Enter');
  await expect(page.getByRole('heading',{name:'sailings',level:2})).toBeVisible();
  await expect(page.getByRole('region',{name:'Wiki'})).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  // What was just open comes first.
  await expect(page.getByRole('option').first()).toContainText('sailings');
  await page.getByRole('option',{name:'Services'}).click();
  await expect(input).toBeFocused();
  await expect(page.getByRole('option',{name:/Booking API/})).toBeVisible();
  await expect(page.getByRole('option',{name:/Checkout/})).toHaveCount(0);
  await input.press('Backspace');
  await input.fill('knowledge base');
  await input.press('Enter');
  await expect(page.getByRole('treegrid',{name:'Entities'})).toBeVisible();
});

test('the table is a tree of folders with cells that edit in place',async({example})=>{
  const {page}=await example('ferry');
  await openRecords(page);
  const table=page.getByRole('treegrid',{name:'Entities'});
  await table.getByRole('button',{name:'Expand Bookings DB'}).click();
  const row=table.getByRole('row').filter({has:page.getByRole('gridcell',{name:'seats · Name'})});
  await expect(row).toHaveAttribute('aria-level','3');
  const host=table.getByRole('gridcell',{name:'Bookings DB · Host'});
  await host.focus();
  await page.keyboard.type('replica.internal');
  await page.keyboard.press('Enter');
  await expect(table.getByRole('gridcell',{name:'Bookings DB · Host'})).toHaveText('replica.internal');
  // Saving never folds the tree back.
  await expect(row).toBeVisible();
  await table.getByRole('button',{name:/^Databases/}).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button',{name:'Group: Category'}).click();
  await page.getByRole('menuitem',{name:'None'}).click();
  await expect(page.getByRole('grid',{name:'Entities'})).toBeVisible();
  await expect(page.getByRole('grid',{name:'Entities'}).getByRole('gridcell',{name:'seats · Name'})).toBeVisible();
});

test('a new row starts inside the folder or the record it was added to',async({example})=>{
  const {page}=await example('ferry');
  await openRecords(page);
  const table=page.getByRole('treegrid',{name:'Entities'});
  await table.getByRole('button',{name:'Add row to Screens'}).click();
  await page.keyboard.type('Refunds');
  await page.keyboard.press('Enter');
  await expect(table.getByRole('gridcell',{name:'Refunds · Name'})).toBeVisible();
  await expect(table.getByRole('button',{name:'Screens, 3 rows'})).toBeVisible();
  await expect(node(page,'Refunds')).toBeVisible();
});

test('properties edit like a table, filter by type and remember their fold',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Адмирал Роан','Wiki');
  const table=page.getByRole('table',{name:'Properties'});
  await table.getByRole('button',{name:'Edit Сила'}).click();
  await page.keyboard.type('много');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(/number/);
  await page.getByRole('textbox',{name:'Сила'}).fill('7');
  await page.keyboard.press('Enter');
  await expect(table.getByRole('button',{name:'Edit Сила'})).toHaveText('7');
  // Enter moves down the column, as in a spreadsheet.
  await expect(table.getByRole('button',{name:'Edit Интеллект'})).toBeFocused();
  const filter=page.getByRole('group',{name:'Filter properties'});
  await filter.getByRole('button',{name:/Set here/}).click();
  await expect(table.getByRole('row')).toHaveCount(2);
  await table.getByRole('button',{name:'Reset Сила'}).click();
  await expect(table.getByRole('button',{name:'Edit Сила'})).toHaveText('0');
  await filter.getByRole('button',{name:/^Text/}).click();
  await expect(table.getByRole('button',{name:'Edit Сила'})).toHaveCount(0);
  await expect(table.getByRole('button',{name:'Edit Профессия'})).toBeVisible();
  const texts=await box(page.locator('.la-texts').getByRole('button',{name:'Article',exact:true}));
  expect(texts.y).toBeLessThan((await box(page.getByRole('heading',{name:'Properties'}))).y);
  await page.getByRole('button',{name:'Properties',exact:true}).click();
  await expect(table).toHaveCount(0);
  await find(page,'Нэра');
  await expect(page.getByRole('heading',{name:'Нэра',level:2})).toBeVisible();
  await expect(page.getByRole('button',{name:'Properties',exact:true})).toHaveAttribute('aria-expanded','false');
});

test('both panels resize by dragging or keyboard and keep their width',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Маяк');
  for(const [name,panel,by] of [['Resize structure',side(page),70],['Resize inspector',page.getByRole('complementary',{name:'Inspector'}),-90]] as const){
    const before=(await box(panel)).width,handle=page.getByRole('separator',{name}),at=await box(handle);
    await page.mouse.move(at.x+at.width/2,300);
    await page.mouse.down();
    await page.mouse.move(at.x+at.width/2+by,300,{steps:4});
    await page.mouse.up();
    expect(Math.abs((await box(panel)).width-before-Math.abs(by))).toBeLessThanOrEqual(2);
    await handle.press('Enter');
    expect(Math.abs((await box(panel)).width-before)).toBeLessThanOrEqual(1);
  }
  await page.getByRole('separator',{name:'Resize structure'}).press('Home');
  await views(page,'Wiki');
  expect((await box(side(page))).width).toBe(200);
});

const edgesOf=(body:Locator)=>body.evaluate(root=>[...root.querySelectorAll('.lk-field>.lk-control')]
  .filter(control=>!control.closest('.le-relation,.lj-editor,.ld-value')&&control.getBoundingClientRect().width)
  .map(control=>{const inner=(control.querySelector('.lk-number,.lk-tags,.lk-combo,.lk-input')??control).getBoundingClientRect();return [Math.round(inner.left),Math.round(inner.right)]}));
test('every control shares its left and right edge in the form of a new record',async({example})=>{
  const {page}=await example('sea-of-glass');
  for(const view of ['Graph','Wiki'] as const){
    await visit(page,'Адмирал Роан',view);
    const card=page.locator('.li-inspector');
    await expect(card.getByLabel('Order',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Create',exact:true}).click();
    const form=page.locator('.la-editor');
    await form.getByRole('combobox',{name:'Category',exact:true}).click();
    await page.getByRole('option',{name:'Персонажи',exact:true}).click();
    await page.getByLabel('Entity name',{exact:true}).fill('Новый');
    await expect(form.getByLabel('Сила',{exact:true})).toBeVisible();
    const edges=await edgesOf(form);
    expect(edges.length).toBeGreaterThan(8);
    expect(new Set(edges.map(String)).size).toBe(1);
    await form.getByRole('button',{name:'Cancel'}).click();
    await page.getByRole('button',{name:'Discard',exact:true}).click();
  }
});

test('details are a table on the same two columns as properties, and editing moves nothing',async({example})=>{
  const {page}=await example('sea-of-glass');
  for(const view of ['Graph','Wiki'] as const){
    await visit(page,'Адмирал Роан',view);
    const details=page.getByRole('table',{name:'Details'}),properties=page.getByRole('table',{name:'Properties'});
    await expect(details.getByRole('rowheader')).toHaveText(['Category','Parent','Tags','Order']);
    await expect(properties).toBeVisible();
    // Text of every value starts on one vertical line, whatever holds it.
    const starts=await page.locator('.lp-props:is([aria-label=Details],[aria-label=Properties]) tbody td:nth-child(2) :is(.lk-current,.li-value,input:not([type=checkbox]))').evaluateAll(nodes=>
      nodes.filter(node=>!node.closest('.lk-tags')).map(node=>Math.round(node.getBoundingClientRect().left+parseFloat(getComputedStyle(node).paddingLeft))));
    expect(starts.length).toBeGreaterThan(5);
    expect(new Set(starts).size,view+' '+starts).toBe(1);
    const rows=await page.locator('.lp-props:is([aria-label=Details],[aria-label=Properties]) tbody tr').evaluateAll(list=>list.map(row=>Math.round(row.getBoundingClientRect().height)));
    expect(Math.max(...rows)-Math.min(...rows),view+' rows '+rows).toBeLessThanOrEqual(1);
    expect(await page.getByLabel('Order',{exact:true}).evaluate(node=>getComputedStyle(node).boxShadow+getComputedStyle(node).borderTopWidth)).toBe('none0px');
    const order=page.getByLabel('Order',{exact:true}),place=()=>properties.evaluate(node=>node.getBoundingClientRect().top);
    const before=[await box(order),await place()];
    await order.fill('12');
    expect([await box(order),await place()]).toEqual(before);
    await order.press('Enter');
    await expect(page.getByRole('button',{name:'Undo last change'})).toBeEnabled();
    await page.getByLabel('Tags',{exact:true}).fill('флот');
    await page.getByLabel('Tags',{exact:true}).press('Enter');
    await expect(page.getByRole('button',{name:'Remove tag флот'})).toBeVisible();
    await page.getByRole('button',{name:'Remove tag флот'}).click();
  }
});

test('blocks of the card keep the same space above and below',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Адмирал Роан');
  await expect(page.getByRole('table',{name:'Properties'})).toBeVisible();
  // What is known of a record stands there only until the rest has come.
  await expect(page.locator('.la-inspector .lk-body')).toHaveCount(1);
  const gaps=await page.locator('.la-inspector .lk-body').evaluate(body=>[...body.children].filter(block=>block.getBoundingClientRect().height>0).map(block=>{
    const own=block.getBoundingClientRect(),first=block.firstElementChild!.getBoundingClientRect(),last=[...block.children].filter(item=>item.getBoundingClientRect().height).at(-1)!.getBoundingClientRect();
    return {name:block.className,top:Math.round(first.top-own.top),bottom:Math.round(own.bottom-last.bottom)};
  }));
  for(const gap of gaps)expect(Math.abs(gap.top-gap.bottom),JSON.stringify(gap)).toBeLessThanOrEqual(2);
});

test('a hint is never covered by a panel',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Маяк');
  for(const name of ['Pointer','Connect','Copy link','Locate in graph']){
    const button=page.getByRole('button',{name,exact:true}).first();
    await page.waitForTimeout(100);
    await button.hover();
    const tip=page.locator('.lk-tooltip').filter({hasText:name});
    await expect(tip).toBeVisible();
    expect(await tip.evaluate(item=>{
      (item as HTMLElement).style.pointerEvents='auto';
      const {left,right,top,bottom}=item.getBoundingClientRect();
      return [[left+3,top+3],[right-3,bottom-3],[(left+right)/2,(top+bottom)/2]].every(([x,y])=>item.contains(document.elementFromPoint(x,y)));
    }),name).toBe(true);
    await page.mouse.move(700,40);
  }
});

test('the graph keeps groups apart and remembers how it is arranged',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Остров Лир');
  const zones=page.locator('[data-zone]');
  await expect.poll(()=>zones.count()).toBeGreaterThan(3);
  await page.getByRole('button',{name:'Graph settings'}).click();
  await page.getByRole('radiogroup',{name:'Group nodes by'}).getByText('None').click();
  await expect(zones).toHaveCount(0);
  await page.getByRole('switch',{name:'Show relation names'}).uncheck();
  await page.keyboard.press('Escape');
  await views(page,'Wiki');
  await views(page,'Graph');
  await expect(zones).toHaveCount(0);
  await page.getByRole('button',{name:'Graph settings'}).click();
  await expect(page.getByRole('switch',{name:'Show relation names'})).not.toBeChecked();
  await page.getByRole('button',{name:'Reset view'}).click();
  await expect.poll(()=>zones.count()).toBeGreaterThan(3);
});

test('the header keeps the view on the left and search on the right at every width',async({example})=>{
  const {page}=await example('ferry');
  for(const width of [1440,1024,768,390]){
    await page.setViewportSize({width,height:844});
    const modes=page.getByRole('group',{name:'Project view'}),search=page.getByRole('button',{name:'Search and commands'});
    await expect(search).toBeVisible();
    const left=await box(modes),right=await box(search),create=await box(page.getByRole('button',{name:'Create',exact:true}));
    expect(left.x+left.width).toBeLessThanOrEqual(width===390?create.x:right.x);
    expect(right.x+right.width).toBeLessThanOrEqual(width);
    await expect(modes.getByRole('button')).toHaveText(['Graph','Wiki','Table']);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('the views stay in the header beside an open inspector',async({example})=>{
  const {page}=await example('ferry');
  await page.setViewportSize({width:1200,height:900});
  await visit(page,'Notifier');
  for(const width of [1200,1190,1240]){
    await page.setViewportSize({width,height:900});
    const [modes,search,create]=await Promise.all([page.getByRole('group',{name:'Project view'}),page.getByRole('button',{name:'Search and commands'}),page.getByRole('button',{name:'Create',exact:true})].map(box));
    const middle=(at:{y:number,height:number})=>at.y+at.height/2;
    expect(Math.abs(middle(modes)-middle(search))).toBeLessThan(2);
    expect(Math.abs(middle(create)-middle(search))).toBeLessThan(2);
    expect(modes.x+modes.width).toBeLessThanOrEqual(search.x);
    // The icon has the same air on both sides of its island.
    const air=await page.locator('.ls-tools').evaluate(node=>{
      const island=node.getBoundingClientRect(),first=node.querySelector('button')!.getBoundingClientRect(),last=[...node.querySelectorAll('button')].at(-1)!.getBoundingClientRect();
      return [first.left-island.left,island.right-last.right];
    });
    expect(Math.abs(air[0]-air[1])).toBeLessThan(1);
  }
});

test('a panel that opens beside the table moves no row',async({example},info)=>{
  const {page}=await example('ferry');
  for(const width of info.project.name==='browser'?[1680,1440,1280]:[0]){
    if(width)await page.setViewportSize({width,height:900});
    await openRecords(page);
    const host=page.getByRole('gridcell',{name:'Bookings DB · Host'}),panel=page.locator('.li-inspector');
    await expect(host).toBeVisible();
    await expect(panel).toHaveCount(0);
    const before=(await host.boundingBox())!.y;
    await host.click();
    await expect(panel).toBeVisible();
    await page.waitForTimeout(400);
    expect((await host.boundingBox())!.y).toBe(before);
    const top=(await page.locator('.lr-top').boundingBox())!;
    // The search gives way first, so the title stays whole.
    // Letters end between two pixels, which counts as one.
    expect(await page.locator('.lr-top h1').evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    for(const item of await page.locator('.lr-top button,.lr-top h1').all()){
      const box=(await item.boundingBox())!;
      expect(box.x+box.width).toBeLessThanOrEqual(top.x+top.width);
    }
    const search=page.getByRole('searchbox',{name:'Find row by name'});
    await page.locator('.lr-search').click();
    await expect(search).toBeFocused();
    expect((await search.boundingBox())!.width).toBeGreaterThan(100);
    expect((await host.boundingBox())!.y).toBe(before);
    await page.getByRole('button',{name:'Close inspector'}).click();
  }
});

test('a cell being edited keeps its exact size, text position and neighbours',async({example})=>{
  const {page}=await example('ferry');
  const steady=async(cell:Locator,start:()=>Promise<void>)=>{
    await expect(cell).toBeVisible();
    await cell.click();
    await page.waitForTimeout(150);
    const read=()=>cell.evaluate(node=>{
      const {x,y,width,height}=node.getBoundingClientRect(),input=node.querySelector('input,.tiptap'),table=node.closest('table')!.getBoundingClientRect();
      const text=(input??node).getBoundingClientRect(),style=getComputedStyle(input??node);
      return {cell:[x,y,width,height],table:[table.width,table.height],text:input?text.x+parseFloat(style.paddingLeft):undefined,
        outline:input?[style.outlineStyle,style.borderTopWidth,style.boxShadow]:undefined};
    });
    const glyphs=await cell.evaluate(node=>{const range=document.createRange();range.selectNodeContents(node);return range.getBoundingClientRect().x});
    const before=await read();
    await start();
    const during=await read();
    expect(during.cell).toEqual(before.cell);
    expect(during.table).toEqual(before.table);
    expect(Math.abs(during.text!-glyphs)).toBeLessThanOrEqual(1);
    expect(during.outline).toEqual(['none','0px','none']);
    await page.keyboard.press('Escape');
    expect((await read()).cell).toEqual(before.cell);
  };
  await visit(page,'bookings','Wiki');
  const column=page.getByRole('gridcell',{name:'status · Name'});
  await steady(column,()=>column.dblclick());
  await openRecords(page);
  const host=page.getByRole('gridcell',{name:'Bookings DB · Host'});
  await steady(host,()=>host.dblclick());
});

test('a record is renamed, moved and deleted from the structure panel, and each step can be undone',async({example})=>{
  const {page}=await example('ferry');
  const undo=page.getByRole('button',{name:'Undo last change'});
  await node(page,'Checkout').press('F2');
  await side(page).getByRole('textbox',{name:'Rename Checkout'}).fill('Payment');
  await page.keyboard.press('Enter');
  await expect(node(page,'Payment')).toBeVisible();
  await undo.click();
  await expect(node(page,'Checkout')).toBeVisible();
  // Dropping one record on another nests it.
  await node(page,'Checkout').dragTo(node(page,'My trips'));
  await expect(node(page,'Checkout')).toHaveAttribute('aria-level','4');
  await undo.click();
  await expect(node(page,'Checkout')).toHaveAttribute('aria-level','3');
  await node(page,'Checkout').hover();
  await side(page).getByRole('button',{name:'Actions for Checkout'}).click();
  await page.getByRole('menuitem',{name:'Delete'}).click();
  await page.getByRole('button',{name:'Delete entity'}).click();
  await expect(node(page,'Checkout')).toHaveCount(0);
  await undo.click();
  await expect(node(page,'Checkout')).toBeVisible();
});

test('a folder opens its own tab of the table beside the structure, also from the graph',async({example})=>{
  const {page}=await example('ferry');
  // The wiki stays a wiki, and the table then shows the same folder.
  await views(page,'Wiki');
  await node(page,'Services').locator('.lb-name').click();
  await expect(page.getByRole('region',{name:'Wiki'}).getByRole('heading',{name:'Services',level:1})).toBeVisible();
  await views(page,'Table');
  await expect(page.getByRole('navigation',{name:'Categories'}).getByRole('button',{name:/^Services/})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('gridcell',{name:'Booking API · Name'})).toBeVisible();
  await expect(page.getByRole('gridcell',{name:'Checkout · Name'})).toHaveCount(0);
  await expect(page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Table'})).toHaveAttribute('aria-pressed','true');
  // The graph shows the same folder and narrows to the next one without leaving.
  const shown=()=>page.locator('.la-node[data-entity]');
  await views(page,'Graph');
  await expect(shown()).toHaveCount(3);
  await expect(node(page,'Services')).toHaveAttribute('aria-selected','true');
  const open=await node(page,'Services').getAttribute('aria-expanded');
  await node(page,'Screens').locator('.lb-name').click();
  await expect(shown()).toHaveCount(2);
  await expect(page.getByRole('region',{name:'Neighborhood'})).toBeVisible();
  // The way back leads to the folder before, and "Show all" to everything.
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(shown()).toHaveCount(3);
  await expect(node(page,'Services')).toHaveAttribute('aria-expanded',open!);
  await views(page,'Table');
  await expect(page.getByRole('heading',{name:'Services',level:1})).toBeVisible();
  await expect(side(page)).toBeVisible();
  await views(page,'Graph');
  await side(page).getByRole('button',{name:'Show all'}).click();
  await expect.poll(()=>shown().count()).toBeGreaterThan(10);
  await expect(node(page,'Services')).toHaveAttribute('aria-selected','false');
});

test('several quick edits in a row are all written, and undo walks back through them',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Адмирал Роан');
  const table=page.getByRole('table',{name:'Properties'});
  await rename(page,'Роан');
  // Nothing waits for the previous save.
  await table.getByRole('button',{name:'Edit Сила'}).click();
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await table.getByRole('button',{name:'Edit Ловкость'}).click();
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await find(page,'Нэра');
  await find(page,'Роан');
  await expect(table.getByRole('button',{name:'Edit Сила'})).toHaveText('5');
  await expect(table.getByRole('button',{name:'Edit Ловкость'})).toHaveText('4');
  const undo=page.getByRole('button',{name:'Undo last change'});
  await undo.click();
  await expect(table.getByRole('button',{name:'Edit Ловкость'})).not.toHaveText('4');
  await undo.click();
  await expect(table.getByRole('button',{name:'Edit Сила'})).not.toHaveText('5');
  await undo.click();
  await expect(page.locator('.li-inspector h2')).toHaveText('Адмирал Роан');
});
