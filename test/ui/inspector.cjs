// Run after npm run home:build. Set LORE_INSPECTOR_SHOTS for visual review.
const { chromium, expect } = require('playwright/test');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { home, preview } = require('../../core/preview.cjs');
const { writeProject } = require('../../core/project.cjs');
const Starters = require('../../prototype/starters.js');
const Lore = require('../../prototype/lore.js');

const role = (scope,type,name)=>scope.getByRole(type,{name,exact:true});
const button = (scope,name)=>role(scope,'button',name);
const failed = [];
async function open(browser,url,width) {
  const page = await browser.newPage({viewport:{width,height:width===390?844:1000},reducedMotion:'reduce'});
  page.setDefaultTimeout(4000);
  page.on('pageerror',error=>failed.push(error.message));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  return page;
}
async function shot(page,name) {
  const folder = process.env.LORE_INSPECTOR_SHOTS;
  if (!folder) return;
  await mkdir(folder,{recursive:true});
  await page.screenshot({path:path.join(folder,name+'-'+page.viewportSize().width+'.png'),animations:'disabled'});
}
async function bounds(page) {
  const panel = page.locator('#drawer');
  const {width,height} = page.viewportSize();
  const rect = await panel.boundingBox();
  // The docked inspector uses the editor drawer width, leaving the phone rail accessible.
  expect(rect.width).toEqual(Math.min(width-56,456));
  expect(rect.x+rect.width).toEqual(width);
  expect(rect.height).toEqual(height);
  expect(await panel.locator('header').evaluate(header=>{
    const {x,y,width,height} = header.getBoundingClientRect();
    return [14,40,width/2,width-22].every(dx=>header.contains(document.elementFromPoint(x+dx,y+height/2)));
  })).toBe(true);
  for (const scope of [panel,panel.locator('.lk-body'),page.locator('html')]) {
    expect(await scope.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  }
}
async function database(browser,url,width) {
  const page = await open(browser,url,width);
  try {
    await button(page,'Database').click();
    await page.getByLabel('Project name').fill('Store');
    await button(page,'Create project').click();
    const query = page.locator('#query'), panel = page.locator('#drawer');
    const edit = button(panel,'Edit'), close = button(panel,'Close panel');
    await query.fill('orders.user_id');
    await query.press('Enter');
    await page.locator('#details').click();
    await expect(role(panel,'heading','orders.user_id')).toBeVisible();
    await expect(panel.locator('.lk-kit')).toBeVisible();
    await bounds(page);
    await expect(edit).toHaveText('Edit');
    await expect(close).toBeInViewport();
    await expect(panel.getByText('Column',{exact:true})).toBeVisible();
    await expect(panel.getByText('Customer who placed the order.')).toBeVisible();
    await expect(button(panel,'orders')).toBeVisible();
    await expect(panel.getByText('SQL type',{exact:true})).toBeVisible();
    await expect(panel.getByText('BIGINT',{exact:true})).toBeVisible();
    const target = name=>panel.getByRole('button',{name});
    const fk = target(/users\.id/);
    await expect(fk).toContainText('foreign key');
    await expect(fk).toContainText('Weight 3');
    await expect(panel.getByText(/outgoing/i)).toBeVisible();
    await expect(fk).toBeInViewport();
    await shot(page,'database');

    await edit.focus();
    // Trigger a real graph refresh without moving keyboard focus into the popover.
    const weight = page.locator('#options input[type=radio][value="3"]');
    await weight.evaluate(el=>el.click());
    await expect(weight).toBeChecked();
    await expect(edit).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.locator('#details')).toBeFocused();
    await page.keyboard.press('Enter');
    await fk.click();
    await expect(panel.getByRole('heading',{name:'users.id'})).toBeVisible();
    await expect(panel.getByText(/incoming/i)).toBeVisible();
    await expect(target(/orders\.user_id/)).toContainText('foreign key');
    await target(/orders\.user_id/).press('Enter');
    await expect(role(panel,'heading','orders.user_id')).toBeVisible();
    await button(panel,'orders').click();
    await expect(role(panel,'heading','orders')).toBeVisible();
    await expect(panel).not.toContainText('Weight');
    await button(panel,'Open orders.user_id').click();

    const dialog = page.getByRole('dialog');
    const name = role(dialog,'textbox','Name');
    await edit.press('Enter');
    if (width>=512) expect((await dialog.boundingBox()).width).toEqual((await panel.boundingBox()).width);
    await expect(name).toHaveValue('orders.user_id');
    await name.fill('Discard');
    await page.keyboard.press('Escape');
    await expect(edit).toBeFocused();
    await edit.click();
    await expect(name).toHaveValue('orders.user_id');
    const long = '注文.'+'a'.repeat(72);
    const html = '<img src=x onerror=alert(1)>';
    await name.fill(long);
    await role(dialog,'textbox','Description').fill('[[usersxx[[users-id]] '+html);
    await role(dialog,'textbox','SQL type').fill('INT');
    await role(dialog,'textbox','Tags').fill('顧客');
    await button(dialog,'History').click();
    await role(dialog,'textbox','History').fill('Earlier [[orders-id]]');
    await button(dialog,'Save').click();
    await expect(role(panel,'heading',long)).toBeVisible();
    await expect(panel.getByText('INT',{exact:true})).toBeVisible();
    await expect(panel.locator('img')).toHaveCount(0);
    await expect(panel).toContainText(html);
    await expect(panel).toContainText('[[usersxx');
    await expect(button(panel,'users.id')).toBeVisible();
    await expect(button(panel,'#顧客')).toBeVisible();
    await bounds(page);
    await button(panel,'#顧客').click();
    await expect(query).toBeFocused();
    await expect(query).toHaveValue('#顧客');
    await expect(page.locator('#matches')).toContainText(long);
    await query.press('Escape');
    if (width===390) await page.locator('#details').click();
    await button(panel,'orders.id').click();
    await expect(role(panel,'heading','orders.id')).toBeVisible();
    await close.click();
    await expect(panel).toBeHidden();
    await page.locator('#details').click();
    await button(panel,'Open in Wiki').click();
    await expect(panel).toBeHidden();
    await expect(role(page.locator('#article'),'heading','orders.id')).toBeVisible();
    console.log('Database, parent, directions, edit, prose, Wiki and geometry passed at '+width+' px');
  } finally { await page.close(); }
}

async function architecture(browser,url) {
  const page = await open(browser,url,1328);
  try {
    await button(page,'Architecture').click();
    await page.getByLabel('Project name').fill('Architecture');
    await button(page,'Create project').click();
    await page.locator('#details').click();
    const panel = page.locator('#drawer');
    await expect(role(panel,'heading','Booking API')).toBeVisible();
    await expect(panel.getByRole('button',{name:/Capacity service/})).toContainText('checks availability');
    await expect(panel.getByRole('button',{name:/Seat ledger/})).toContainText('reserves a seat');
    await shot(page,'architecture');
    const follow = async name=>{
      await panel.getByRole('button',{name:new RegExp(name)}).click();
      await expect(role(panel,'heading',name)).toBeVisible();
    };
    const back = page.locator('#returnNode');
    await follow('Capacity service');
    await follow('Seat ledger');
    await follow('Booking API');
    await expect(back).toBeHidden();
    await button(panel,'Edit').click();
    await expect(role(page.getByRole('dialog'),'textbox','Name')).toHaveValue('Booking API');
    await page.keyboard.press('Escape');

    await follow('Capacity service');
    await follow('Seat ledger');
    await back.click();
    await expect(role(panel,'heading','Capacity service')).toBeVisible();
    await back.click();
    await expect(role(panel,'heading','Booking API')).toBeVisible();

    // A context-menu preview can have a different inspector target than the graph center.
    await button(page.locator('#viewport'),'Capacity service').click({button:'right'});
    await role(page,'menuitem','View').click();
    await expect(role(panel,'heading','Capacity service')).toBeVisible();
    await follow('Seat ledger');
    await follow('Booking API');
    await page.locator('#goHome').click();
    await expect(button(page,'Database')).toBeVisible();
    console.log('Architecture cycle, edit target, Back, contextual selection and return to the library passed');
  } finally { await page.close(); }
}

async function granted(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(),'lore-inspector-'));
  let app,page;
  try {
    const model = Starters.create('Architecture','architecture');
    model.objects[1].art = '4';
    model.fields.push({...Starters.create('Types','database').fields[0],group:'services',key:'data',
      type:'ссылка',name:'Storage',initial:'ledger'});
    for(let i=0;i<51;i++) model.links.push({from:'ledger',to:'booking',weight:'1',verb:'Published '+i});
    await writeProject(root,{files:[...Lore.pack(model)]},true);
    app = await preview(root);
    page = await open(browser,app.url,1328);
    await page.locator('#query').fill('Capacity service');
    await page.locator('#query').press('Enter');
    await page.locator('#details').click();
    const panel = page.locator('#drawer');
    await expect(panel.locator('.lk-kit .portrait').first()).toBeVisible();
    await expect(panel.getByText('Storage')).toBeVisible();
    await expect(panel).toContainText('checks availability');
    await expect(panel).toContainText('reads');
    await shot(page,'preview');
    await button(panel,'Seat ledger').click();
    await expect(role(panel,'heading','Seat ledger')).toBeVisible();
    await expect(panel.getByRole('button',{name:/Published/})).toHaveCount(50);
    await button(panel,'Next outgoing relations').click();
    await expect(panel.getByRole('button',{name:/Published/})).toHaveCount(1);
    await expect(panel).toContainText('Published 50');
    await expect(panel).toContainText(/off graph/i);
    console.log('Granted preview, artwork, references, off-graph context and paging passed');
  } finally {
    await page?.close();
    await app?.close();
    await rm(root,{recursive:true,force:true});
  }
}

async function temporary(browser,url) {
  const page = await open(browser,url+'?kit=inspector',1328);
  try {
    const panel = page.locator('#drawer');
    await expect(role(panel,'heading','orders.user_id')).toBeVisible();
    await expect(page.locator('#projectName')).toContainText(/temporary/i);
    await page.setViewportSize({width:390,height:844});
    await bounds(page);
    await button(panel,'Edit').click();
    await role(page.getByRole('dialog'),'textbox','Name').fill('Temporary field');
    await button(page.getByRole('dialog'),'Save').click();
    await expect(role(panel,'heading','Temporary field')).toBeVisible();
    await page.reload();
    await expect(role(panel,'heading','orders.user_id')).toBeVisible();
    await page.locator('#goHome').click();
    await expect(page).toHaveURL(url+'?kit');
    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    console.log('Kit example uses an isolated in-memory project and returns to the catalog');
  } finally { await page.close(); }
}

(async()=>{
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    for (const width of [390,1328,1024]) await database(browser,app.url,width);
    await architecture(browser,app.url);
    await granted(browser);
    await temporary(browser,app.url);
    expect(failed).toEqual([]);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
