// Run after npm run home:build. Set LORE_EDITOR_SHOTS for visual review.
const { chromium, expect } = require('playwright/test');
const { mkdtemp, rm, mkdir } = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { home, preview } = require('../../core/preview.cjs');
const { writeProject, readProject } = require('../../core/project.cjs');
const Starters = require('../../prototype/starters.js');
const Lore = require('../../prototype/lore.js');

const role = (scope, type, name) => scope.getByRole(type, { name, exact:true });
const button = (scope, name) => role(scope, 'button', name);
async function shot(page, name) {
  if (!process.env.LORE_EDITOR_SHOTS) return;
  const output = process.env.LORE_EDITOR_SHOTS;
  await mkdir(output, {recursive:true});
  await page.screenshot({ path:path.join(output, name+'.png'), animations:'disabled' });
}

async function check(browser, url, width) {
  const page = await browser.newPage({ viewport:{width, height:844}, reducedMotion:width===1024?'reduce':'no-preference' });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  const drawer = page.locator('#dialog'), combo = name=>role(drawer, 'combobox', name);
  const edit = button(page.locator('#article'), 'Attributes and tags');
  const name = role(drawer, 'textbox', 'Name'), tags = role(drawer, 'textbox', 'Tags');
  const category = combo('Category'), parent = combo('Parent');
  const save = button(drawer, 'Save');
  try {
    await page.goto(url);
    await button(page, 'Architecture').click();
    await page.getByLabel('Project name').fill('Workspace');
    await button(page, 'Create project').click();
    await page.locator('#wikiMode').click();
    await button(page.locator('#article'), 'Capacity service').click();
    await edit.click();
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('select')).toHaveCount(0);
    await expect(category).toHaveCount(1);
    await expect(name).toHaveValue('Capacity service');
    await expect(save).toBeInViewport();
    await drawer.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    await shot(page, 'drawer-'+width);
    const rect = await drawer.boundingBox();
    expect(rect.x+rect.width).toBe(width);
    expect(rect.width).toBeGreaterThanOrEqual(Math.min(width,420));
    expect(rect.width).toBeLessThanOrEqual(470);
    expect(await drawer.evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter)).toBe('none');
    await category.press('Enter');
    const search = drawer.getByRole('searchbox');
    await expect(search).toBeFocused();
    await shot(page, 'category-'+width);
    await search.fill('absent');
    await expect(drawer.getByRole('option')).toHaveCount(0);
    await expect(drawer.getByText('No matches')).toBeVisible();
    await search.press('Enter');
    await search.press('Escape');
    await expect(category).toBeFocused();
    await expect(category).toHaveText('Services');
    await category.press('ArrowDown');
    await expect(search).toBeFocused();
    await search.press('Tab');
    await expect(parent).toBeFocused();
    await parent.click();
    await search.fill('Api');
    await role(drawer, 'option', 'Booking API').click();
    await expect(parent).toHaveText('Booking API');
    await category.click();
    await search.press('ArrowDown');
    await search.press('Enter');
    await expect(category).toHaveText('Data stores');
    await category.click();
    await search.fill('SERV');
    await search.press('Enter');
    await expect(category).toHaveText('Services');
    await name.fill('  ');
    await expect(drawer.getByRole('alert')).toContainText(/name/i);
    await expect(save).toBeDisabled();
    await name.fill('Seat capacity');
    await expect(save).toBeEnabled();
    await tags.fill('urgent');
    await tags.press(',');
    await tags.fill('旅');
    await tags.press('Enter');
    await tags.fill('audit');
    await name.click();
    await button(drawer, 'Remove tag urgent').click();
    await expect(button(drawer, 'Remove tag audit')).toBeVisible();
    await button(drawer, 'Edit category attributes').click();
    await expect(drawer.getByRole('alert')).toContainText(/save/i);
    await button(drawer, 'Add relation').click();
    const action = role(drawer, 'textbox', 'Action').last();
    await expect(action).toBeFocused();
    await action.fill('reports to');
    await combo('Target').last().click();
    await role(drawer, 'option', 'Booking API').click();
    await role(drawer, 'radio', '5').last().check();
    await button(drawer, 'Remove relation').first().click();
    await expect(action).toHaveValue('reports to');
    await button(drawer, 'History').click();
    await role(drawer, 'textbox', 'History').fill('Revised in May.');
    await expect(save).toBeInViewport();
    expect(await drawer.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    await save.click();
    await expect(drawer).toBeHidden();
    await expect(page.locator('#article')).toContainText('Seat capacity');
    await expect(page.locator('#article')).toContainText('Weight 5');
    await button(page, 'Home').click();
    await page.reload();
    await button(page.getByRole('listitem'), 'Workspace').click();
    const node = button(page.locator('#viewport'), 'Seat capacity');
    await node.click();
    await page.locator('#details').click();
    const inspector = button(page.locator('#inspector'), 'Edit');
    await inspector.click();
    await expect(name).toHaveValue('Seat capacity');
    await expect(role(drawer, 'textbox', 'Action')).toHaveCount(1);
    await expect(role(drawer, 'radio', '5')).toBeChecked();
    await expect(button(drawer, 'Remove tag 旅')).toBeVisible();
    await expect(parent).toHaveText('Booking API');
    await shot(page, 'edited-'+width);
    await name.fill('Discard');
    await button(drawer, 'Cancel').click();
    await expect(inspector).toBeFocused();
    await inspector.click();
    await expect(name).toHaveValue('Seat capacity');
    await category.click();
    await page.keyboard.press('Escape');
    await expect(category).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await page.locator('#close').click();
    await page.locator('#create').click();
    await role(page,'menuitem','Create entity').click();
    await expect(name).toHaveValue('');
    await expect(button(drawer,'Create')).toBeDisabled();
    await name.fill('Check-in');
    await button(drawer,'Add relation').click();
    await action.fill('uses');
    await combo('Target').click();
    await role(drawer, 'option', 'Seat capacity').click();
    await button(drawer,'Create').click();
    await expect(button(page.locator('#viewport'),'Check-in')).toBeVisible();
    await page.locator('#wikiMode').click();
    await expect(page.locator('#article')).toContainText('uses');
    expect(errors).toEqual([]);
    console.log('Wiki, inspector, keyboard and pointer, validation, tags and draft reload passed at '+width);
  } finally { await page.close(); }
}

async function scoped(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lore-editor-'));
  let app, page;
  try {
    const model = Starters.create('Roster','database');
    // Keep the original v1 fixture with only the inherited SQL type.
    model.fields = model.fields.filter(f=>f.key==='sqlType');
    model.values = [];
    model.groups.push({...model.groups[1], id:'index',name:'Indexed',parent:'columns'});
    model.objects[2].group = 'index';
    model.objects[2].art = '4';
    model.values.push({owner:'users-id',key:'sqlType',value:'INT'});
    model.fields.push({...model.fields[0],group:'tables',name:'Count',type:'число',min:'0',max:'4',initial:'1'});
    model.fields.push({...model.fields[0],group:'index',key:'rank',name:'Rank',type:'число',
      min:'0.5',max:'4',cost:'1',initial:'1'});
    model.fields.push({...model.fields[0],group:'index',key:'score',name:'Score',type:'число',initial:'1'});
    model.values.push({owner:'users-id',key:'score',value:'+2'});
    for (let i=0;i<48;i++) {
      model.fields.push({...model.fields[0],group:'index',key:'note'+i,name:'Note '+i});
    }
    for (let i=0;i<51;i++) {
      model.objects.push({id:'note'+i,group:'tables',name:'Record '+i});
      model.links.push({from:'users-id',to:'note'+i,verb:'mentions',weight:'2'});
    }
    await writeProject(root, {files:[...Lore.pack(model)]},true);
    app = await preview(root);
    page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(app.url, {waitUntil:'domcontentloaded'});
    await page.locator('#overview').click();
    await button(page.locator('#viewport'), 'users.id').click({button:'right'});
    await role(page,'menuitem','Edit').click();
    const drawer = page.locator('#dialog');
    const category = role(drawer, 'combobox','Category');
    const select = async name=>{
      await category.click();
      await role(drawer,'option',name).click();
    };
    await expect(drawer.locator('select')).toHaveCount(0);
    await expect(drawer).toContainText(/inherited/i);
    const rows = role(drawer,'group','Relation');
    await expect(rows).toHaveCount(50);
    await button(drawer,'Next relations').click();
    await expect(rows).toHaveCount(1);
    await role(rows,'combobox','Target').click();
    await expect(drawer.getByRole('option')).toHaveCount(5);
    await button(drawer,'Previous').click();
    await expect(drawer.getByRole('option')).toHaveCount(50);
    await drawer.getByRole('searchbox').fill('Record 49');
    await drawer.getByRole('searchbox').press('Enter');
    await expect(role(rows,'combobox','Target')).toHaveText('Record 49');
    const sql = role(drawer,'textbox','SQL type');
    await expect(sql).toHaveValue('INT');
    await sql.fill('INT64');
    await select('Tables');
    const count = role(drawer,'spinbutton','Count');
    await expect(count).toHaveValue('');
    await count.fill('2');
    await count.press('ControlOrMeta+a');
    await count.press('-');
    await expect(drawer.getByRole('alert')).toContainText(/number/i);
    await expect(button(drawer,'Save')).toBeDisabled();
    await count.fill('8');
    await expect(drawer.getByRole('alert')).toContainText('4');
    await count.fill('3');
    await button(drawer, 'Save').click();
    await expect(drawer.getByRole('alert')).toContainText(/populated/i);
    await select('Columns');
    await expect(sql).toHaveValue('INT64');
    await select('Columns › Indexed');
    await expect(sql).toHaveValue('INT64');
    const rank = role(drawer,'spinbutton','Rank');
    await rank.fill('2.5');
    await expect(drawer.getByRole('alert')).toContainText(/whole number/i);
    await expect(button(drawer,'Save')).toBeDisabled();
    await button(drawer,'Next attributes').click();
    await expect(rank).toHaveCount(0);
    await expect(button(drawer,'Save')).toBeDisabled();
    const warning = drawer.getByRole('alert');
    await expect(warning).toContainText(/rank.*whole number/i);
    await role(drawer,'textbox','Note 47').focus();
    await expect(warning).toBeInViewport();
    await warning.getByRole('button',{name:/page 1/i}).press('Enter');
    await expect(rank).toBeFocused();
    await rank.fill('2');
    await expect(warning).toHaveCount(0);
    await expect(role(drawer,'spinbutton','Score')).toHaveValue('2');
    await expect(button(drawer,'Save')).toBeEnabled();
    expect(await rank.evaluate(input=>input.validity.stepMismatch)).toBe(false);
    await button(drawer, 'Save').click();
    await expect(drawer).toBeHidden();
    expect((await readProject(root)).model.values[0].value).toBe('INT');
    await page.locator('#projectButton').click();
    await page.locator('#saveFile').click();
    await expect(page.locator('#projectButton')).not.toHaveClass(/hasChanges/);
    const saved = (await readProject(root)).model;
    expect(saved.links.filter(l=>l.from==='users-id')).toHaveLength(51);
    expect(saved.links.filter(l=>l.from==='users-id').at(-1).to).toBe('note49');
    expect(saved.values).toEqual([
      {owner:'users-id',key:'sqlType',value:'INT64'},
      {owner:'users-id',key:'rank',value:'2'},
      {owner:'users-id',key:'score',value:'+2'}
    ]);
    expect(saved.objects.find(o=>o.id==='users-id')).toMatchObject({group:'index',art:'4',parent:'users'});
    expect(await page.evaluate(()=>typeof window.LoreHome)).toBe('undefined');
    console.log('Scoped preview, inherited values, drafts by branch and explicit saves passed');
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
    browser = await chromium.launch(process.env.CHROMIUM_PATH?{ executablePath:process.env.CHROMIUM_PATH }:{channel:'chrome'});
    for (const width of [1440,390,1024]) await check(browser,app.url,width);
    await scoped(browser);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
