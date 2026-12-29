// Run after npm run home:build. LORE_COLUMN_SHOTS enables visual evidence.
const {chromium,expect} = require('playwright/test');
const {mkdir,mkdtemp,rm} = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {home,preview} = require('../../core/preview.cjs');
const {writeProject,readProject} = require('../../core/project.cjs');
const Starters = require('../../prototype/starters.js');
const Lore = require('../../prototype/lore.js');

const role = (scope,type,name)=>scope.getByRole(type,{name,exact:true});
const button = (scope,name)=>role(scope,'button',name);
const input = (scope,name)=>role(scope,'textbox',name);
const failures = [];
async function open(browser,url,width=1440) {
  const page = await browser.newPage({viewport:{width,height:width===390?844:1000},reducedMotion:'reduce'});
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>failures.push(e.message));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  return page;
}
async function shot(page,name) {
  const dir = process.env.LORE_COLUMN_SHOTS;
  if (!dir) return;
  await mkdir(dir,{recursive:true});
  await page.screenshot({path:path.join(dir,name+'-'+page.viewportSize().width+'.png'),animations:'disabled'});
}
async function inspect(page,name) {
  const query = page.locator('#query');
  await query.fill(name);
  await query.press('Enter');
  await page.locator('#details').click();
  await expect(role(page.locator('#drawer'),'heading',name)).toBeVisible();
}
async function enter(cell,text,key='Enter') {
  await cell.fill(text);
  await cell.press(key);
}
async function choose(page,combo,option) {
  await combo.click();
  await role(page,'option',option).click();
  await expect(combo).toBeFocused();
}
async function bounds(scope) {
  for (const locator of [scope,scope.locator('.lk-grid-scroll')]) {
    expect(await locator.evaluate(el=>el.scrollWidth-el.clientWidth)).toEqual(0);
  }
}
async function compactRows(panel) {
  await bounds(panel);
  for (const [id,key] of [['orders-id','.lk-pk'],['orders-user','.lk-fk']]) {
    const row = panel.locator('[data-row="'+id+'"]');
    const boxes = await Promise.all(['[data-field=name] input',key,'[data-field=sqlType] input','.lk-expand button']
      .map(selector=>row.locator(selector).boundingBox()));
    const center = boxes.map(b=>b.y+b.height/2);
    expect(Math.max(...center)-Math.min(...center)).toBeLessThanOrEqual(1);
    expect((await row.boundingBox()).height).toBeLessThanOrEqual(44);
    for (let i=1;i<boxes.length;i++) expect(boxes[i].x).toBeGreaterThanOrEqual(boxes[i-1].x+boxes[i-1].width-1);
  }
  await expect(button(panel,'Open users.id')).toBeVisible();
  for (const input of await panel.locator('tr[data-row] input').all()) {
    expect(await input.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  }
}
async function sqlPicker(browser,url,width) {
  const page = await open(browser,url+'?kit=inspector',width);
  try {
    const panel=page.locator('#drawer'), article=page.locator('#article');
    const field=scope=>role(scope,'combobox','Type for orders.user_id');
    const list=role(page,'listbox','SQL types');
    await button(panel,'orders').click();
    const type=field(panel);
    await type.click();
    await expect(list).toBeInViewport({ratio:1});
    await expect(role(list,'option','BIGINT')).toHaveAttribute('aria-selected','true');
    await shot(page,'sql-type');
    const toggle=button(panel,'SQL types for orders.user_id');
    await toggle.click();
    await expect(list).toBeHidden();
    await expect(type).toBeFocused();
    await type.press('ArrowUp');
    const last=role(list,'option','BYTEA');
    await expect(last).toBeInViewport({ratio:1});
    await expect(type).toHaveAttribute('aria-activedescendant',await last.getAttribute('id'));
    await type.press('Escape');
    await expect(type).toHaveValue('BIGINT');
    await toggle.click();
    await expect(list).toBeVisible();
    await role(list,'option','VARCHAR').click();
    await expect(type).toBeFocused();
    await expect(type).toHaveValue('VARCHAR');
    await expect(list).toBeHidden();
    await button(panel,'Undo').click();
    await expect(type).toHaveValue('BIGINT');
    await enter(type,'INTEGER');
    await expect(type).toHaveValue('INTEGER');
    expect(await type.evaluate(el=>parseFloat(getComputedStyle(el).paddingRight)))
      .toBeGreaterThanOrEqual((await toggle.boundingBox()).width);
    await compactRows(panel);
    await type.fill('jsonb');
    await expect(role(list,'option','JSONB')).toBeVisible();
    await type.press('ArrowDown');
    await type.press('Enter');
    await expect(type).toHaveValue('JSONB');
    await type.fill('varchar(255)');
    await expect(role(list,'option','Use varchar(255)')).toBeVisible();
    await type.press('Escape');
    await expect(list).toBeHidden();
    await expect(type).toHaveValue('JSONB');
    await expect(type).toBeFocused();
    await type.fill('numeric(12, 2)');
    await role(list,'option','Use numeric(12, 2)').click();
    await button(panel,'Open in Wiki').click();
    const wiki=field(article);
    await expect(wiki).toHaveValue('numeric(12, 2)');
    await wiki.click();
    await expect(role(list,'option','numeric(12, 2)')).toHaveAttribute('aria-selected','true');
    await wiki.fill('custom.SchemaType[]');
    await wiki.press('Tab');
    await expect(list).toBeHidden();
    await expect(wiki).toHaveValue('custom.SchemaType[]');
    await button(article,'Undo').click();
    await expect(wiki).toHaveValue('numeric(12, 2)');
    await bounds(article);
    console.log('SQL presets, keyboard, custom type, undo and Wiki passed at',width);
  } finally {await page.close()}
}
async function project(browser,url) {
  const page = await open(browser,url);
  try {
    await button(page,'Database').click();
    await page.getByLabel('Project name').fill('Orders');
    await button(page,'Create project').click();
    await inspect(page,'orders.user_id');
    const panel = page.locator('#drawer'), article = page.locator('#article');
    await button(panel,'orders').click();
    await expect(page.getByRole('table').first()).toBeVisible();
    await expect(page.getByText('orders.user_id').first()).toBeVisible();
    const user = panel.locator('[data-row=orders-user]');
    const name = input(user,'Name for orders.user_id');
    const type = role(user,'combobox','Type for orders.user_id');
    await expect(type).toHaveValue('BIGINT');
    await expect(user).toContainText('FK');
    await expect(user).toContainText('users.id');
    await expect(panel.locator('[data-row=orders-id]')).toContainText('PK');
    await compactRows(panel);
    await expect(user.locator('.lk-fk span')).toBeVisible();
    await expect(button(panel,'Undo')).toBeDisabled();
    await bounds(panel);
    await shot(page,'compact');
    await enter(name,'ORDERS.ID');
    await expect(user.getByRole('alert')).toContainText(/already/i);
    await enter(name,'  ');
    await expect(user.getByRole('alert')).toContainText(/required/i);
    await name.press('Escape');
    await expect(name).toHaveValue('orders.user_id');
    const protectedDraft=()=>page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
    await type.fill('discard');
    expect(await protectedDraft()).toBe(true);
    await type.press('Escape');
    expect(await protectedDraft()).toBe(false);
    await expect(type).toHaveValue('BIGINT');
    await expect(button(panel,'Undo')).toBeDisabled();
    await user.getByTitle('Details for orders.user_id').click();
    const fk = role(panel,'combobox','Reference for orders.user_id');
    await expect(fk).toHaveText('users.id');
    await fk.click();
    await page.keyboard.press('Escape');
    await expect(fk).toBeFocused();
    await expect(panel).toBeVisible();
    await enter(name,'orders.顧客','Tab');
    const renamed = role(user,'combobox','Type for orders.顧客');
    await expect(renamed).toBeFocused();
    await enter(renamed,'NUMERIC(18,2)');
    await expect(renamed).toBeFocused();
    await expect(role(panel,'combobox','Reference for orders.顧客')).toHaveText('users.id');
    await enter(input(panel,'Default for orders.顧客'),'0');
    await button(panel,'Open in Wiki').click();
    await expect(role(article,'heading','orders')).toBeVisible();
    await expect(role(article,'combobox','Type for orders.顧客')).toHaveValue('NUMERIC(18,2)');
    await expect(input(article,'Default for orders.顧客')).toHaveValue('0');
    await expect(role(article,'combobox','Reference for orders.顧客')).toHaveText('users.id');
    const add = button(article,'Add column');
    await add.click();
    const created = input(article,'Name for orders.new_column');
    await expect(created).toBeFocused();
    const id = await created.evaluate(el=>el.closest('tr').dataset.row);
    await enter(created,'orders.agent_id');
    const key = role(article,'combobox','Key for orders.agent_id');
    const nullable = role(article,'checkbox','Nullable for orders.agent_id');
    const target = role(article,'combobox','Reference for orders.agent_id');
    await choose(page,key,'PK');
    await expect(key).toHaveText('PK');
    await choose(page,key,'None');
    await nullable.check();
    await nullable.uncheck();
    await expect(nullable).not.toBeChecked();
    await enter(input(article,'Default for orders.agent_id'),'false');
    await choose(page,target,'users.id');
    await choose(page,target,'orders.id');
    await button(article,'Undo').click();
    await expect(target).toHaveText('users.id');
    for (const width of [1440,1024]) {
      await page.setViewportSize({width,height:1000});
      await bounds(article);
      await shot(page,'wiki');
    }
    await button(article,'Open users.id from orders.agent_id').click();
    await expect(role(article,'heading','users.id')).toBeVisible();
    await expect(article).toContainText('orders.agent_id');
    await button(article,'orders.顧客').click();
    await expect(role(article,'heading','orders.顧客')).toBeVisible();
    await expect(article).toContainText('Customer who placed the order.');
    await button(page,'Home').click();
    await page.reload();
    await button(page.getByRole('listitem'),'Orders').click();
    await inspect(page,'orders');
    await expect(input(user,'Name for orders.顧客')).toHaveValue('orders.顧客');
    await expect(role(user,'combobox','Type for orders.顧客')).toHaveValue('NUMERIC(18,2)');
    await expect(button(panel,'Undo')).toBeDisabled();
    await button(panel,'Open in Wiki').click();
    await expect(article.locator('[data-row="'+id+'"]')).toContainText('users.id');
    await expect(nullable).not.toBeChecked();
    await expect(input(article,'Default for orders.agent_id')).toHaveValue('false');
    await expect(input(article,'Default for orders.顧客')).toHaveValue('0');
    await expect(target).toHaveText('users.id');
    await button(article,'Open orders.agent_id').click();
    await expect(role(article,'heading','orders.agent_id')).toBeVisible();
    await expect(article).toContainText('foreign key');
    await expect(article).toContainText('users.id');
    console.log('Database compact editing, Wiki dictionary, validation, FK navigation, undo and reload passed');
  } finally {await page.close()}
}

async function conflict(browser,url) {
  const context = await browser.newContext({reducedMotion:'reduce'});
  try {
    const main = await open(context,url);
    await button(main,'Database').click();
    await main.getByLabel('Project name').fill('Concurrent');
    await button(main,'Create project').click();
    await inspect(main,'orders');
    const other = await open(context,url);
    await button(other.getByRole('listitem'),'Concurrent').click();
    await inspect(other,'orders');
    await enter(role(main,'combobox','Type for orders.user_id'),'SMALLINT');
    await button(main,'Home').click();
    await expect(button(main.getByRole('listitem'),'Concurrent')).toBeVisible();
    await enter(role(other,'combobox','Type for orders.user_id'),'BOOLEAN');
    await expect(other.getByRole('alert')).toContainText(/another tab/i);
    await button(main.getByRole('listitem'),'Concurrent').click();
    await inspect(main,'orders');
    await expect(role(main,'combobox','Type for orders.user_id')).toHaveValue('SMALLINT');
    await button(main,'Home').click();
    await button(main,'Architecture').click();
    await main.getByLabel('Project name').fill('Database');
    await button(main,'Create project').click();
    await main.locator('#details').click();
    await expect(role(main.locator('#drawer'),'heading','Booking API')).toBeVisible();
    await expect(main.getByRole('table')).toHaveCount(0);
    await button(main,'Open in Wiki').click();
    await expect(role(main.locator('#article'),'heading','Booking API')).toBeVisible();
    await expect(main.getByRole('table')).toHaveCount(0);
    console.log('Stale browser save and ordinary non-database project passed');
  } finally {await context.close()}
}
async function deletion(browser,url) {
  const page = await open(browser,url+'?kit=inspector',1328);
  try {
    const panel = page.locator('#drawer'), article = page.locator('#article');
    const dialog = page.getByRole('dialog',{name:'Delete column'});
    const details = scope=>scope.getByTitle('Details for orders.user_id');
    await button(panel,'orders').click();
    await details(panel).click();
    await choose(page,role(panel,'combobox','Key for orders.user_id'),'PK');
    await compactRows(panel);
    const keys=panel.locator('[data-row=orders-user] .lk-grid-keys');
    expect(await keys.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await choose(page,role(panel,'combobox','Key for orders.user_id'),'None');
    await button(panel,'Delete column').click();
    await expect(dialog).toContainText('orders.user_id');
    await expect(dialog).toContainText('users.id');
    expect(await dialog.locator('h2').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(18);
    await expect(button(dialog,'Cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button(panel,'Delete column')).toBeFocused();
    await button(panel,'Delete column').click();
    await button(dialog,'Delete column').click();
    await expect(panel.locator('[data-row]')).toHaveCount(1);
    await expect(button(panel,'Undo')).toBeFocused();
    await button(panel,'Undo').click();
    await expect(button(panel,'Open users.id')).toBeVisible();
    await button(panel,'Open in Wiki').click();
    await input(article,'Default for orders.user_id').focus();
    await expect(button(article,'Delete column')).toHaveCount(0);
    await details(article).click();
    await button(article,'Delete column').click();
    await button(dialog,'Delete column').click();
    await expect(article.locator('[data-row]')).toHaveCount(1);
    await expect(role(article,'heading','orders')).toBeVisible();
    await button(article,'Undo').click();
    await button(article,'Open users.id from orders.user_id').click();
    await expect(role(article,'heading','users.id')).toBeVisible();
    console.log('Delete preview, Escape, focus, table identity and undo with references passed');
  } finally {await page.close()}
}
async function directNavigation(browser,url) {
  const page = await open(browser,url+'?kit=inspector');
  try {
    const panel = page.locator('#drawer'), article = page.locator('#article');
    await button(panel,'orders').click();
    await role(panel,'combobox','Type for orders.user_id').fill('INT8');
    await button(page.locator('#viewport'),'orders.id').click();
    await expect(role(panel,'heading','orders.id')).toBeVisible();
    await button(panel,'orders').click();
    await expect(role(panel,'combobox','Type for orders.user_id')).toHaveValue('INT8');
    await button(panel,'Open in Wiki').click();
    await input(article,'Name for orders.user_id').fill('orders.customer');
    await button(page.locator('#tree'),'users').click();
    await expect(role(article,'heading','users')).toBeVisible();
    await button(page.locator('#tree'),'orders').click();
    await expect(input(article,'Name for orders.customer')).toHaveValue('orders.customer');
    console.log('First graph and Wiki tree clicks commit pending text and navigate');
  } finally {await page.close()}
}
async function filteredWiki(browser,url) {
  const page = await open(browser,url+'?kit=inspector');
  try {
    const tree = page.locator('#tree'), article = page.locator('#article');
    await page.locator('#close').click();
    await page.locator('#overview').click();
    await page.locator('#categoryButton').click();
    await role(page,'checkbox','Tables').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewport .node:visible')).toHaveCount(3);
    await page.locator('#wikiMode').click();
    await tree.locator('summary').filter({hasText:'Tables'}).click();
    const orders = button(tree,'orders');
    await orders.click();
    const type = role(article,'combobox','Type for orders.user_id');
    await enter(type,'INTEGER');
    await expect(role(article,'heading','orders')).toBeVisible();
    await expect(orders).toHaveAttribute('aria-current','page');
    await expect(type).toHaveValue('INTEGER');
    await expect(type).toBeFocused();
    await button(article,'Undo').click();
    await expect(orders).toHaveAttribute('aria-current','page');
    await expect(type).toHaveValue('BIGINT');
    await expect(button(article,'Add column')).toBeFocused();
    await button(article,'Open users.id from orders.user_id').click();
    await expect(role(article,'heading','users.id')).toBeVisible();
    await page.locator('#network').click();
    await page.locator('#overview').click();
    await expect(page.locator('#viewport .node:visible')).toHaveCount(3);
    await page.locator('#categoryButton').click();
    await expect(role(page,'checkbox','Columns')).toBeChecked();
    await expect(role(page,'checkbox','Tables')).not.toBeChecked();
    console.log('A table excluded by graph filters keeps Wiki selection and focus through edit and undo');
  } finally {await page.close()}
}
async function resizeWiki(browser,url) {
  const page = await open(browser,url+'?kit=inspector');
  try {
    const panel = page.locator('#drawer'), article = page.locator('#article');
    await button(panel,'orders').click();
    await button(panel,'Open in Wiki').click();
    const field = input(article,'Default for orders.user_id');
    const undo = button(article,'Undo');
    await field.fill('uncommitted');
    await field.press('ArrowLeft');
    await page.setViewportSize({width:390,height:844});
    await expect(article.locator('.lk-grid')).toHaveAttribute('data-compact','true');
    await expect(field).toHaveValue('uncommitted');
    await expect(field).toBeFocused();
    await expect(undo).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('');
    await expect(undo).toBeDisabled();
    await field.fill('計算()');
    await field.press('ArrowLeft');
    await page.setViewportSize({width:1440,height:1000});
    await expect(article.locator('.lk-grid')).toHaveAttribute('data-compact','false');
    await expect(field).toHaveValue('計算()');
    await expect(field).toBeFocused();
    await expect(input(article,'Default for orders.id')).toHaveValue('');
    await page.keyboard.type('3');
    await page.keyboard.press('Enter');
    await expect(field).toHaveValue('計算(3)');
    await undo.click();
    await expect(field).toHaveValue('');
    console.log('Wiki drafts, focus, cancellation and keyboard commit survive both density changes');
  } finally {await page.close()}
}
async function temporary(browser,url) {
  const page = await open(browser,url+'?kit=inspector',390);
  try {
    const panel = page.locator('#drawer'), article = page.locator('#article');
    await button(panel,'orders').click();
    await compactRows(panel);
    await button(panel,'Open users.id').click();
    await expect(role(panel,'heading','users.id')).toBeVisible();
    await panel.getByRole('button',{name:/orders\.user_id/}).click();
    await button(panel,'orders').click();
    await panel.getByTitle('Details for orders.user_id').click();
    const type = role(panel,'combobox','Type for orders.user_id');
    await enter(type,'DATE');
    await expect(type).toBeFocused();
    await bounds(panel);
    await shot(page,'details');
    await button(panel,'Open in Wiki').click();
    await expect(role(article,'combobox','Type for orders.user_id')).toHaveValue('DATE');
    await bounds(article);
    await shot(page,'wiki');
    await button(article,'Undo').click();
    await expect(role(article,'combobox','Type for orders.user_id')).toHaveValue('BIGINT');
    await button(article,'Add column').click();
    await expect(input(article,'Name for orders.new_column')).toBeFocused();
    await button(article,'Undo').press('Enter');
    await expect(input(article,'Name for orders.new_column')).toHaveCount(0);
    await expect(button(article,'Add column')).toBeFocused();
    await page.reload();
    await expect(role(panel,'heading','orders.user_id')).toBeVisible();
    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    console.log('Narrow in-memory demo, cross-view undo and isolated storage passed');
  } finally {await page.close()}
}
async function deleteOnDisk(browser) {
  const root=await mkdtemp(path.join(os.tmpdir(),'lore-delete-'));
  let app,page;
  try {
    const model=Starters.create('Column links','database');
    model.objects[0].history='See [[orders-id]]';
    await writeProject(root,{files:[...Lore.pack(model)]},true);
    app=await preview(root);
    page=await open(browser,app.url);
    await inspect(page,'orders');
    await button(page.locator('#drawer'),'Open in Wiki').click();
    const article=page.locator('#article');
    await article.getByTitle('Details for orders.id').click();
    await button(article,'Delete column').click();
    await expect(article.getByRole('alert')).toContainText('users');
    await article.getByTitle('Details for orders.user_id').click();
    await button(article,'Delete column').click();
    await button(page.getByRole('dialog'),'Delete column').click();
    page.once('dialog',d=>d.accept());
    const saved=page.waitForResponse(r=>r.request().method()==='POST');
    await page.keyboard.press('Control+s');
    expect((await saved).status()).toBe(200);
    const next=(await readProject(root)).model;
    expect(next.objects.map(o=>o.id)).toEqual(['users','orders','users-id','orders-id']);
    expect(next.links).toHaveLength(0);
    await page.reload();
    await inspect(page,'orders');
    await expect(page.locator('#drawer [data-row]')).toHaveCount(1);
  } finally {
    await page?.close();
    await app?.close();
    await rm(root,{recursive:true,force:true});
  }
}
async function legacy(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(),'lore-columns-'));
  let app,page;
  try {
    const model = Starters.create('Archive','database');
    model.fields = model.fields.filter(f=>f.key==='sqlType');
    model.fields[0].name = 'Format';
    model.groups[1].name = 'Fields';
    model.objects[1].name = '注文';
    model.objects.push({...model.objects[2],id:'alternate',parent:'orders'});
    model.objects.push({...model.objects[2],id:'authored',name:'users.id · users-id'});
    model.objects.push({...model.objects[2],id:'none-column',name:'None'});
    model.values = [{owner:'orders-user',key:'sqlType',value:'varchar(27)'}];
    model.links[0].weight = '5';
    model.links.push({from:'orders-user',verb:'uses',to:'users-id',weight:'2'});
    await writeProject(root,{files:[...Lore.pack(model)]},true);
    app = await preview(root);
    page = await open(browser,app.url);
    await inspect(page,'注文');
    const panel = page.locator('#drawer');
    await button(panel,'Open in Wiki').click();
    const article = page.locator('#article');
    await expect(role(article,'combobox','Type for orders.user_id')).toHaveValue('varchar(27)');
    await expect(article.locator('[data-field=key],[data-field=nullable],[data-field=defaultValue]')).toHaveCount(0);
    await expect(article.getByText('PK')).toHaveCount(0);
    await enter(role(article,'combobox','Type for orders.user_id'),'timestamp with time zone');
    const reference = role(article,'combobox','Reference for orders.user_id');
    await expect(reference).toHaveText('users.id · users-id');
    await reference.click();
    const options = page.getByRole('option');
    await expect(options).toHaveCount(6);
    const labels = await options.allTextContents();
    expect(new Set(labels).size).toBe(labels.length);
    await role(page,'option','None · none-column').click();
    await expect(reference).toHaveText('None · none-column');
    await choose(page,reference,'None');
    await expect(button(article,'Open None · none-column from orders.user_id')).toHaveCount(0);
    await button(article,'Undo').click();
    await expect(reference).toHaveText('None · none-column');
    await choose(page,reference,'users.id · users-id · authored');
    await button(article,'Open users.id · users-id · authored from orders.user_id').click();
    await expect(role(article,'heading','users.id · users-id')).toBeVisible();
    const tree = page.locator('#tree');
    await tree.locator('summary').filter({hasText:'Tables'}).click();
    await button(tree,'注文').click();
    console.log('FK choices distinguish generated labels, authored matches and None by ID');
    await choose(page,reference,'users.id · alternate');
    await expect(reference).toHaveText('users.id · alternate');
    await choose(page,reference,'orders.id');
    await expect(button(article,'Undo')).toBeEnabled();
    await role(article,'combobox','Type for orders.user_id').fill('integer');
    await button(article,'Attributes and tags').click();
    const dialog = page.getByRole('dialog');
    await input(dialog,'Description').fill('Updated');
    await button(dialog,'Save').click();
    await expect(button(article,'Undo')).toBeDisabled();
    expect((await readProject(root)).model).toEqual(model);
    await page.locator('#projectButton').click();
    await page.locator('#saveFile').click();
    await expect(page.locator('#projectButton')).not.toHaveClass(/hasChanges/);
    model.objects[1].description='Updated';
    model.values[0].value='integer';
    model.links[0].to='orders-id';
    expect((await readProject(root)).model).toEqual(model);
    const name = input(article,'Name for orders.user_id');
    const posts = [];
    page.on('request',r=>{if(r.method()==='POST')posts.push(r.url())});
    await enter(name,'orders.id','Control+s');
    await expect(name).toHaveAttribute('aria-invalid','true');
    await expect(name).toBeFocused();
    expect(posts).toHaveLength(0);
    await name.press('Escape');
    await name.fill('orders.account');
    const save = page.waitForResponse(r=>r.request().method()==='POST');
    await page.keyboard.press('Control+s');
    expect((await save).status()).toBe(200);
    model.objects[4].name='orders.account';
    expect((await readProject(root)).model).toEqual(model);
    const active = input(article,'Name for orders.account');
    await expect(active).toBeFocused();
    // Hold a real manual reload between the user action and the host response.
    let release;
    const gate = new Promise(resolve=>{release=resolve});
    await page.route('**/api/project',async route=>{
      const response = await route.fetch();
      await gate;
      await route.fulfill({response});
    },{times:1});
    const request = page.waitForRequest('**/api/project');
    const finished = page.locator('#reloadProject').evaluate(button=>button.onclick());
    await request;
    await active.fill('unfinished');
    release();
    await finished;
    await expect(active).toHaveValue('unfinished');
    await expect(active).toBeFocused();
    console.log('Manual reload preserves new cell text entered during the read');
    const external = await readProject(root);
    external.model.objects[0].description='External update';
    await writeProject(root,{revision:external.revision,files:[...Lore.pack(external.model)]});
    await expect(page.locator('#feedback')).toContainText(/external changes/i);
    await expect(active).toHaveValue('unfinished');
    await expect(active).toBeFocused();
    await active.press('Control+s');
    await expect(dialog).toContainText(/changed on disk/i);
    expect((await readProject(root)).model).toEqual(external.model);
    console.log('Ctrl+S validation, focus recovery, pending edits and external conflicts passed');
    console.log('Scoped editor bundle, v1 IDs, SQL text, unrelated links, weight and stale undo passed');
  } finally {
    await page?.close();
    await app?.close();
    await rm(root,{recursive:true,force:true});
  }
}
(async()=>{
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    for (const width of [1440,390,1024]) await sqlPicker(browser,app.url,width);
    await deleteOnDisk(browser);
    await deletion(browser,app.url);
    await resizeWiki(browser,app.url);
    await filteredWiki(browser,app.url);
    await directNavigation(browser,app.url);
    await project(browser,app.url);
    await conflict(browser,app.url);
    await temporary(browser,app.url);
    await legacy(browser);
    expect(failures).toEqual([]);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
