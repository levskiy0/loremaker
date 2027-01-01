import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {Locator,Page} from 'playwright/test';
import {expect,test,visit,openRecords,openSchema} from './session';
const {parseDoc}=require('../../core/v2/document.cjs');
const {files}=require('../../examples/build.cjs');
const paths=new Map([...files('ferry')].map(([path,text]:[string,string])=>[/^id: (.+)$/m.exec(text)![1],path]));

// Each check reads the Markdown file, so a pretty screen cannot hide a lost edit.
const reader=(root:string,id:string)=>async()=>{
  const path=paths.get(id)!;
  return parseDoc(path,await readFile(join(root,path)).catch(()=>'')) as Record<string,any>;
};
const attribute=(root:string,id:string,...path:(string|number)[])=>async()=>{
  try{return path.reduce<any>((value,key)=>value?.[key],(await reader(root,id)()).attributes)}catch{return undefined}
};
const panel=(page:Page)=>page.locator('.li-inspector');
const article=(page:Page)=>page.locator('.la-article');
async function fill(scope:Locator,label:string,value:string){
  await scope.getByRole('button',{name:new RegExp('^'+label)}).click();
  const input=scope.getByRole('textbox',{name:label,exact:true});
  await input.fill(value);
  await input.press('Enter');
}

test('an API method reads as request and response and saves each inline edit',async({example})=>{
  const {page,root}=await example('ferry');
  await visit(page,'Create booking');
  const card=panel(page);
  await expect(card.locator('.lp-signature')).toContainText('POST');
  await expect(card.locator('.lp-signature')).toContainText('/bookings');
  await expect(card.getByRole('grid',{name:'Parameters'})).toContainText('Idempotency-Key');
  await expect(card.getByRole('grid',{name:'Request body fields'})).toContainText('paymentToken');
  await card.getByRole('radio',{name:'Response'}).check();
  const statuses=card.getByRole('group',{name:'Response status'});
  await expect(statuses.getByRole('button',{name:/^\d{3}$/})).toHaveText(['201','400','401','409']);
  await statuses.getByRole('button',{name:'409'}).click();
  await expect(card.getByRole('grid',{name:'Response body fields'})).toContainText('code');
  await expect(card.locator('.lp-response')).toContainText('SEAT_TAKEN');

  await fill(card,'Response title','Seat taken');
  await expect.poll(attribute(root,'api-create-booking','responses',3,'title')).toBe('Seat taken');
  await fill(card,'Add response','422');
  await expect.poll(async()=>(await attribute(root,'api-create-booking','responses')())?.map((r:any)=>r.status)).toEqual([201,400,401,409,422]);
  await expect(statuses.getByRole('button',{name:'422'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(statuses.getByRole('button',{name:'422'})).toHaveCount(0);

  await statuses.getByRole('button',{name:'400'}).click();
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  await expect(article(page).getByRole('group',{name:'Response status'}).getByRole('button',{name:'400'})).toHaveAttribute('aria-pressed','true');
});

test('changing GET to POST reveals the body and invalid JSON never replaces an example',async({example})=>{
  const {page,root}=await example('ferry');
  await visit(page,'Get booking','Wiki');
  const doc=article(page);
  await expect(doc.getByText('No request body',{exact:true})).toBeVisible();
  await doc.getByRole('button',{name:/^Method/}).click();
  await page.getByRole('option',{name:'POST',exact:true}).click();
  await expect.poll(attribute(root,'api-read-booking','method')).toBe('POST');
  await expect(doc.getByRole('button',{name:'Add field'}).first()).toBeVisible();

  const before=await attribute(root,'api-read-booking','responses',0,'example')();
  const code=doc.getByRole('region',{name:'Response example'});
  await code.getByRole('button',{name:'Edit response example'}).click();
  const editor=code.getByRole('textbox');
  await editor.fill('{"bookingId": }');
  await expect(code.getByRole('alert')).toBeVisible();
  await expect(code.getByRole('button',{name:'Save'})).toBeDisabled();
  expect(await attribute(root,'api-read-booking','responses',0,'example')()).toEqual(before);
  await editor.fill('{"bookingId": "bk_1"}');
  await code.getByRole('button',{name:'Save'}).click();
  await expect.poll(attribute(root,'api-read-booking','responses',0,'example')).toContain('bk_1');
});

test('an undocumented method says what is missing instead of inventing it',async({example})=>{
  const {page}=await example('ferry');
  await visit(page,'Health check','Wiki');
  const doc=article(page);
  await expect(doc).toContainText('/healthz');
  await expect(doc).toContainText('Response body not documented');
  await expect(doc).not.toContainText('undefined');
});

test('a service lists its methods and opens one',async({example})=>{
  const {page}=await example('ferry');
  await visit(page,'Booking API');
  const list=panel(page).locator('.lp-methods');
  await expect(list.getByRole('button')).toHaveCount(5);
  await list.getByRole('button',{name:/Cancel booking/}).click();
  await expect(panel(page).getByRole('heading',{name:'Cancel booking',level:2})).toBeVisible();
});

test('table columns edit in place by keyboard and a foreign key opens the exact column',async({example})=>{
  const {page,root}=await example('ferry');
  await visit(page,'bookings','Wiki');
  const doc=article(page),cell=(name:string)=>doc.getByRole('gridcell',{name,exact:true});
  await expect(doc.locator('[role=row][aria-rowindex],tbody tr').filter({hasText:'passenger_id'})).toContainText('FK');
  await cell('status · Default').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type("'draft'");
  await page.keyboard.press('Enter');
  await expect.poll(attribute(root,'col-bookings-status','defaultValue')).toBe("'draft'");
  await expect(page.locator('.lk-toast')).toContainText('Saved');
  await expect(cell('status · Nullable').getByRole('checkbox')).toBeEnabled();
  await cell('status · Nullable').getByRole('checkbox').press('Space');
  await expect.poll(attribute(root,'col-bookings-status','nullable')).toBe(true);
  // Two tables have an "id". The label names the table and the link opens it.
  await expect(cell('passenger_id · References')).toContainText('passengers.id');
  await doc.getByRole('button',{name:'Open reference of passenger_id'}).click();
  await expect(doc.getByRole('heading',{name:'id',level:2})).toBeVisible();
  await expect(doc.getByRole('navigation',{name:'Breadcrumb'})).toContainText('passengers');
});

test('no screen of the software example shows an internal ID',async({example})=>{
  const {page}=await example('ferry');
  for(const name of ['Create booking','bookings','passenger_id','Release pipeline','Booking API'])for(const view of ['Graph','Wiki'] as const){
    await visit(page,name,view);
    const text=await page.locator('body').innerText();
    expect(text.match(/.*\b(cat|col|tbl|api|svc|rel|edge|stage|inf|pipe)-[a-z0-9]+.*/g),name+' in '+view).toBeNull();
  }
});

// A slow computer shows the screen before the names of categories and relations arrive.
test('names that are still on their way never show as internal IDs',async({example},info)=>{
  test.skip(info.project.name!=='browser','the desktop app has no requests to hold');
  const {page}=await example('ferry');
  let late=true;
  const asked=new Set<string>();
  await page.route('**/api/v2/query',async route=>{
    const type=route.request().postData()?.match(/"type":"(faces|definitions)"/)?.[1];
    if(!type||!late)return route.fallback();
    asked.add(type);
    // What a project answers while it is still reading its files.
    await route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'INDEX_PENDING'})});
  });
  for(const [name,view] of [['Create booking','Wiki'],['passenger_id','Wiki'],['Release pipeline','Graph'],['bookings','Table']] as const){
    asked.clear();
    // Without groups each row of the table names its category in a cell.
    if(view==='Table'){
      await openRecords(page);
      await page.getByRole('button',{name:/^Group: /}).click();
      await page.getByRole('menuitem',{name:'None'}).click();
      await expect(page.getByRole('gridcell',{name:/ · Category$/}).first()).toHaveText('…');
    }
    else await visit(page,name,view);
    await page.waitForTimeout(400);
    const text=await page.locator('body').innerText();
    expect(text.match(/.*\b(cat|col|tbl|api|svc|rel|edge|stage|inf|pipe)-[a-z0-9]+.*/g),name+' in '+view).toBeNull();
    expect([...asked],name+' in '+view+' waits for names').toContain('faces');
  }
  late=false;
  await visit(page,'Create booking','Wiki');
  await expect(article(page).locator('small').first()).toHaveText('API methods');
});

test('a table with hundreds of columns stays quick to open, find and edit',async({example})=>{
  const {page,root}=await example('ferry');
  const count=300,dir=join(root,'categories/cat-column/objects');
  await Promise.all(Array.from({length:count},(_,i)=>writeFile(join(dir,'col-wide-'+i+'.md'),
    `---\nlore: 2\nkind: entity\nid: col-wide-${i}\nname: metric_${String(i).padStart(3,'0')}\ncategory: cat-column\nparent: tbl-vessels\norder: ${i+10}\nattributes:\n  sqlType: integer\n---\n`)));
  await visit(page,'metric_299');
  const began=Date.now();
  await visit(page,'vessels','Wiki');
  const doc=article(page);
  await expect(doc.getByRole('gridcell',{name:'metric_000 · Name'})).toBeVisible();
  expect(Date.now()-began).toBeLessThan(3000);
  // The page is bounded, whatever the size of the table.
  expect(await doc.locator('tbody [data-row-id],tbody tr[aria-rowindex]').count()).toBeLessThanOrEqual(50);
  await doc.getByRole('searchbox',{name:'Find row by name'}).fill('metric_250');
  await doc.getByRole('searchbox',{name:'Find row by name'}).press('Enter');
  const cell=doc.getByRole('gridcell',{name:'metric_250 · Default'});
  await cell.focus();
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>readFile(join(dir,'col-wide-250.md'),'utf8').catch(()=>'being saved: defaultValue')).toContain('defaultValue: "7"');
  await expect(cell).toBeFocused();
  await page.keyboard.press('Delete');
  await expect.poll(async()=>readFile(join(dir,'col-wide-250.md'),'utf8').catch(()=>'being saved: defaultValue')).not.toContain('defaultValue');
});

for(const place of ['Wiki','Table'] as const)test('what is typed before the values of a row arrive goes into its cell · '+place,async({example},info)=>{
  test.skip(info.project.name!=='browser','the desktop app has no requests to hold');
  const {page,root}=await example('ferry'),file=join(root,place==='Wiki'?'categories/cat-column/objects/col-bookings-passenger-id.md':'categories/cat-database/objects/db-bookings.md');
  const wiki=place==='Wiki',cell=wiki?article(page).getByRole('gridcell',{name:'passenger_id · Default'}):page.getByRole('treegrid',{name:'Entities'}).getByRole('gridcell',{name:'Bookings DB · Host'});
  let free=()=>{},held=0;
  const gate=new Promise<void>(done=>{free=done});
  await page.route('**/api/v2/query',async route=>{
    // The columns are known, the values of these rows are not yet.
    if(/"type":"editFields".*"ids":\["/.test(route.request().postData()??'')){held++;await gate}
    await route.fallback();
  });
  if(wiki)await visit(page,'bookings','Wiki');else await openRecords(page);
  await expect.poll(()=>held).toBeGreaterThan(0);
  await cell.focus();
  await page.keyboard.type('423');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  expect(await readFile(file,'utf8')).not.toContain('42');
  free();
  await expect.poll(async()=>readFile(file,'utf8').catch(()=>'')).toMatch(/(defaultValue|host): "42"/);
  await expect(cell).toHaveText('42');
  await expect(cell).toBeFocused();
});

test('methods and tables stay usable at 390 pixels',async({example})=>{
  const {page}=await example('ferry');
  await visit(page,'Create booking','Wiki');
  await page.setViewportSize({width:390,height:844});
  await expect(article(page).getByRole('grid',{name:'Parameters'})).toBeVisible();
  const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  for(const box of await article(page).locator('.lp-signature,.lp-statuses,.lp-grid,.lp-code').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().right)))
    expect(box).toBeLessThanOrEqual(390);
});

test('a category chooses its page layout without touching Markdown',async({example})=>{
  const {page,root}=await example('ferry');
  await openSchema(page);
  await page.getByRole('searchbox',{name:/Search/}).last().fill('Screens');
  await page.getByRole('dialog').getByRole('button',{name:/Screens/}).first().click();
  const sheet=page.locator('.la-side');
  await expect(sheet.getByRole('radio',{name:/^Profile/})).toBeChecked();
  await sheet.getByRole('combobox',{name:'Subtitle'}).click();
  await page.getByRole('option',{name:'Not shown'}).click();
  await expect.poll(async()=>{try{return (await reader(root,'cat-screen')()).presentation}catch{}}).toEqual({kind:'profile',facts:[]});
});
