import {test,expect,find,visit} from './session';
import type {Locator,Page} from 'playwright/test';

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
  const filter=side(page).getByRole('searchbox',{name:'Filter records'});
  await filter.fill('passenger');
  await expect(node(page,'passengers')).toBeVisible();
  await expect(node(page,'Databases')).toHaveCount(0);
  await filter.press('Escape');
  await expect(filter).toHaveValue('');
  await expect(node(page,'Databases')).toBeVisible();
});

test('hiding a folder takes its records off the graph and one click brings them back',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Остров Лир');
  const board=page.getByRole('region',{name:'Neighborhood'});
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
  await input.fill('switch to table');
  await input.press('Enter');
  await expect(page.getByRole('treegrid',{name:'Entities'})).toBeVisible();
});

test('the table is a tree of folders with cells that edit in place',async({example})=>{
  const {page}=await example('ferry');
  await views(page,'Table');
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
  await page.getByRole('group',{name:'Arrange rows'}).getByRole('button',{name:'List'}).click();
  await expect(page.getByRole('grid',{name:'Entities'})).toBeVisible();
  await expect(page.getByRole('grid',{name:'Entities'}).getByRole('gridcell',{name:'seats · Name'})).toBeVisible();
});

test('a new row starts inside the folder or the record it was added to',async({example})=>{
  const {page}=await example('ferry');
  await views(page,'Table');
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
  const article=await box(page.getByRole('heading',{name:'Article'}));
  expect(article.y).toBeLessThan((await box(page.getByRole('heading',{name:'Properties'}))).y);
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

test('every control of the form shares its left and right edge',async({example})=>{
  const {page}=await example('sea-of-glass');
  for(const view of ['Graph','Wiki'] as const){
    await visit(page,'Адмирал Роан',view);
    await page.getByRole('button',{name:'Edit',exact:true}).click();
    const form=page.getByRole('form',{name:'Edit entity'});
    await expect(form.getByLabel('Сила')).toBeVisible();
    const edges=await form.locator('.lk-body').evaluate(body=>[...body.querySelectorAll('.lk-field>.lk-control')]
      .filter(control=>!control.closest('.le-relation,.lj-editor')&&control.getBoundingClientRect().width)
      .map(control=>{const inner=(control.querySelector('.lk-number,.lk-tags,.lk-combo,.lk-input')??control).getBoundingClientRect();return [Math.round(inner.left),Math.round(inner.right)]}));
    expect(edges.length).toBeGreaterThan(8);
    expect(new Set(edges.map(String)).size).toBe(1);
    // Inside a relation card the left line continues.
    const nested=await form.locator('.le-relation .lk-weight').first().evaluate(item=>Math.round(item.getBoundingClientRect().left));
    expect(Math.abs(nested-edges[0][0])).toBeLessThanOrEqual(1);
    await form.getByRole('button',{name:'Cancel'}).click();
  }
});

test('blocks of the card keep the same space above and below',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Адмирал Роан');
  await expect(page.getByRole('table',{name:'Properties'})).toBeVisible();
  const gaps=await page.locator('.la-inspector .lk-body').evaluate(body=>[...body.children].filter(block=>block.getBoundingClientRect().height>0).map(block=>{
    const own=block.getBoundingClientRect(),first=block.firstElementChild!.getBoundingClientRect(),last=[...block.children].filter(item=>item.getBoundingClientRect().height).at(-1)!.getBoundingClientRect();
    return {name:block.className,top:Math.round(first.top-own.top),bottom:Math.round(own.bottom-last.bottom)};
  }));
  for(const gap of gaps)expect(Math.abs(gap.top-gap.bottom),JSON.stringify(gap)).toBeLessThanOrEqual(2);
});

test('a hint is never covered by a panel',async({example})=>{
  const {page}=await example('sea-of-glass');
  await visit(page,'Маяк');
  for(const name of ['Pointer','List view','Copy link','Locate in graph']){
    const button=page.getByRole('button',{name,exact:true}).first();
    if(!await button.count())continue;
    await button.hover();
    const tip=page.locator('.lk-tooltip').filter({hasText:name});
    await expect(tip).toBeVisible();
    expect(await tip.evaluate(item=>{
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
