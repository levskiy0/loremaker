// Exercise both production bundles. Set LORE_SCHEMA_SHOTS to capture the drawers.
const { chromium, expect } = require('playwright/test');
const { mkdtemp, mkdir, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { home, preview } = require('../../core/preview.cjs');
const { readProject, writeProject } = require('../../core/project.cjs');
const Starters = require('../../prototype/starters.js');
const Lore = require('../../prototype/lore.js');

const role = (root,type,name) => root.getByRole(type,{name,exact:true});
function controls(page) {
  const drawer = page.locator('#dialog');
  const button = name=>role(drawer,'button',name);
  const text = name=>role(drawer,'textbox',name);
  const number = name=>role(drawer,'spinbutton',name);
  const combo = name=>role(drawer,'combobox',name);
  const choose = async (label,value)=>{
    await combo(label).click();
    await role(drawer,'option',value).click();
    await expect(combo(label)).toHaveText(value);
  };
  return {drawer,button,text,number,combo,choose};
}

async function check(browser,url,width) {
  const page = await browser.newPage({viewport:{width,height:844},reducedMotion:width===1024?'reduce':'no-preference'});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  const {drawer,button,text,number,combo,choose} = controls(page);
  const name = text('Name'), create = button('Create'), save = button('Save');
  const add = button('Add attribute'), damage = button('Edit Damage');
  const search = drawer.getByRole('searchbox');
  async function shot(label) {
    await drawer.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    expect(await drawer.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    const bounds = await drawer.boundingBox();
    expect(bounds.x+bounds.width).toBe(width);
    expect(bounds.width).toBeGreaterThanOrEqual(Math.min(width,420));
    if (!process.env.LORE_SCHEMA_SHOTS) return;
    const dir = process.env.LORE_SCHEMA_SHOTS;
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:path.join(dir,label+'-'+width+'.png'),animations:'disabled'});
  }
  try {
    await page.goto(url);
    await role(page,'button','Blank project').click();
    await page.getByLabel('Project name').fill('Armory');
    await role(page,'button','Create project').click();
    await role(page,'button','Create category').click();
    await expect(name).toBeFocused();
    await expect(drawer.locator('select, datalist, [type=color]')).toHaveCount(0);
    await expect(create).toBeDisabled();
    await name.fill('Weapons');
    await text('Singular name').fill('Weapon');
    const color = text('Color');
    const selected = drawer.getByRole('radio',{checked:true});
    await selected.press('ArrowRight');
    const swatch = await selected.inputValue();
    await expect(color).toHaveValue(swatch);
    await shot('category');
    await color.fill('xyz');
    await expect(drawer.getByRole('alert')).toContainText(/hex/i);
    await expect(create).toBeDisabled();
    await color.fill('#D69162');
    await create.click();
    await expect(drawer).toBeHidden();
    await page.locator('#projectButton').click();
    await page.locator('#schema').click();
    await expect(combo('Category')).toHaveText('Weapons');
    await expect(combo('Category')).toBeFocused();
    await add.press('Enter');
    await expect(name).toBeFocused();
    await expect(drawer.locator('select, datalist')).toHaveCount(0);
    await name.fill('Damage');
    await combo('Value type').press('Enter');
    await expect(search).toBeFocused();
    await shot('type');
    await search.press('Escape');
    await expect(combo('Value type')).toBeFocused();
    await combo('Value type').press('n');
    await search.press('Enter');
    await number('Minimum').fill('0.5');
    await number('Default').fill('0');
    await expect(drawer.getByRole('alert')).toContainText('0.5');
    await expect(save).toBeDisabled();
    await number('Default').fill('2');
    expect(await number('Default').evaluate(input=>input.validity.stepMismatch)).toBe(false);
    await expect(save).toBeEnabled();
    await number('Maximum').fill('100');
    await number('Default').fill('12');
    await text('Unit').fill('HP');
    await shot('number');
    await expect(save).toBeInViewport();
    await save.click();
    await expect(damage).toBeVisible();
    await button('Add subcategory').click();
    await expect(combo('Parent')).toHaveText('Weapons');
    await expect(color).toHaveValue(/^#d69162$/i);
    await name.fill('Swords');
    await text('Singular name').fill('Sword');
    await create.click();
    await expect(combo('Category')).toHaveText('Weapons › Swords');
    await expect(drawer).toContainText(/inherited/i);
    await expect(drawer.getByText('Damage',{exact:true})).toBeVisible();
    await add.click();
    await name.fill('Damage');
    await save.click();
    await expect(drawer.getByRole('alert')).toContainText(/duplicate/i);
    await name.fill('Finish');
    await expect(drawer.getByRole('alert')).toHaveCount(0);
    await choose('Value type','Choice');
    await choose('Kind','Custom');
    await text('Custom kind').fill('Coating 旅');
    const options = text('Options');
    await options.fill('#Bronze,Silver');
    await options.press('Enter');
    await expect(button('Remove option #Bronze')).toBeVisible();
    await choose('Default','#Bronze');
    await shot('choice');
    await save.click();
    await expect(button('Edit Finish')).toBeVisible();
    await shot('groups');
    await damage.press('Enter');
    await expect(number('Default')).toHaveValue('12');
    await page.keyboard.press('Escape');
    await expect(damage).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.locator('#projectButton')).toBeFocused();
    await role(page,'button','Create entity').click();
    await choose('Category','Weapons › Swords');
    await name.fill('Sabre');
    await number('Damage · HP').fill('18');
    await expect(combo('Finish')).toHaveText('Default · #Bronze');
    await choose('Finish','#Bronze');
    await create.click();
    const sabre = role(page.locator('#viewport'),'button','Sabre');
    await sabre.click({button:'right'});
    await role(page,'menuitem','Edit').click();
    await button('Edit category attributes').click();
    await damage.click();
    await number('Default').fill('15');
    await save.click();
    await expect(combo('Category')).toHaveText('Weapons › Swords');
    await button('Edit Finish').click();
    await expect(text('Custom kind')).toHaveValue('Coating 旅');
    await expect(combo('Default')).toHaveText('#Bronze');
    await button('Cancel').click();
    await page.keyboard.press('Escape');
    await expect(button('Edit category attributes')).toBeFocused();
    await expect(number('Damage · HP')).toHaveValue('18');
    await expect(number('Damage · HP')).toHaveAttribute('placeholder','Default · 15');
    for (const [action,value] of [['Add subcategory','16'],['Edit Damage','17']]) {
      await button('Edit category attributes').click();
      await damage.click();
      await number('Default').fill(value);
      await save.click();
      await button(action).click();
      await name.fill('Discard this draft');
      await button('Close').click();
      await expect(button('Edit category attributes')).toBeFocused();
      await expect(name).toHaveValue('Sabre');
      await expect(number('Damage · HP')).toHaveValue('18');
      await expect(number('Damage · HP')).toHaveAttribute('placeholder','Default · '+value);
    }
    await button('Cancel').click();
    await role(page,'button','Home').click();
    await page.reload();
    await role(page.getByRole('listitem'),'button','Armory').click();
    await sabre.click({button:'right'});
    await role(page,'menuitem','Edit').click();
    await expect(number('Damage · HP')).toHaveValue('18');
    await expect(combo('Finish')).toHaveText('#Bronze');
    expect(errors).toEqual([]);
    console.log('Category, inheritance, choices, keyboard and reload passed at '+width);
  } finally { await page.close(); }
}

async function training(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(),'lore-training-'));
  let app,page;
  try {
    const model = Starters.create('Training','story');
    delete model.views;
    model.fields = [
      {group:'characters',key:'level',name:'Level',type:'число',min:'1',initial:'1'},
      {group:'characters',key:'guard',name:'Guard',type:'число',min:'0',initial:'0',max:'3',cost:'1'}
    ].map(f=>({kind:'Свойство',unit:'',max:'',options:'',ref:'',cost:'',needs:'',rank:'',description:'',...f}));
    model.fields.push({...model.fields[0],key:'protocol',name:'Protocol',type:'вариант',kind:'Network',
      min:'',initial:'tcp',options:'#tcp, #udp'});
    const duration = {...model.fields[0],key:'duration',name:'Duration',type:'текст',
      unit:'hours',initial:'two',options:'legacy',max:'9',cost:'0',rank:'3'};
    model.fields.push(duration,{...duration,key:'approval',name:'Approved'});
    model.values = [{owner:'tess',key:'protocol',value:'tcp'}];
    model.games = [{hero:'tess',level:'level'}];
    await writeProject(root,{files:[...Lore.pack(model)]},true);
    app = await preview(root);
    page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(app.url,{waitUntil:'domcontentloaded'});
    const {drawer,button,text,number,combo,choose} = controls(page);
    await expect(page.locator('#projectName')).toHaveText('Training');
    await page.setViewportSize({width:390,height:844});
    await page.locator('#query').fill('Tess');
    const result=page.locator('#matches button').first();
    await expect(result).toBeVisible();
    expect(await result.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })).toBe(true);
    await page.locator('#query').press('Escape');
    await page.setViewportSize({width:1280,height:720});
    await page.locator('#overview').click();
    await role(page.locator('#viewport'),'button','Tess').click({button:'right'});
    await role(page,'menuitem','Edit').click();
    await expect(combo('Protocol')).toHaveText('tcp');
    await button('Edit category attributes').click();
    await button('Edit Protocol').click();
    await expect(combo('Default')).toHaveText('tcp');
    await expect(button('Remove option #tcp')).toBeVisible();
    await text('Description').fill('Legacy protocol');
    await button('Save').click();
    await button('Edit Duration').click();
    await text('Description').fill('Estimated duration');
    await button('Save').click();
    await button('Edit Approved').click();
    await choose('Value type','Yes / No');
    await choose('Default','Yes');
    await button('Save').click();
    await button('Back').click();
    await expect(text('Duration · hours')).toBeVisible();
    await expect(combo('Protocol')).toHaveText('tcp');
    await button('Save').click();
    await page.locator('#skillsMode').click();
    await page.locator('[data-act=add]').click();
    await expect(drawer.locator('select, datalist')).toHaveCount(0);
    await expect(combo('Kind')).toHaveText('Skill');
    await expect(number('Default')).toHaveValue('0');
    await expect(number('Maximum')).toHaveValue('3');
    await expect(number('Upgrade cost')).toHaveValue('1');
    await text('Name').fill('Parry');
    await number('Minimum').fill('0.5');
    await number('Default').fill('2.5');
    await expect(drawer.getByRole('alert')).toContainText(/whole number/i);
    await expect(button('Save')).toBeDisabled();
    await number('Default').fill('2');
    expect(await number('Default').evaluate(input=>input.validity.stepMismatch)).toBe(false);
    await number('Upgrade cost').fill('2');
    await choose('Requires','Guard');
    await number('Required rank').fill('4');
    await expect(drawer.getByRole('alert')).toContainText(/3/);
    await number('Required rank').fill('2');
    await choose('Wiki article','Platform Zero');
    await button('Save').click();
    await expect(drawer).toBeHidden();
    await expect(page.locator('#gameSide h2')).toHaveText('Parry');
    await page.locator('[data-act=edit]').click();
    await expect(number('Required rank')).toHaveValue('2');
    await expect(number('Default')).toHaveValue('2');
    await expect(combo('Wiki article')).toHaveText('Platform Zero');
    await button('Cancel').click();
    await page.locator('#projectButton').click();
    await page.locator('#schema').click();
    await choose('Category','Characters');
    await button('Add attribute').click();
    await text('Name').fill('Trainer');
    await choose('Value type','Yes / No');
    await choose('Default','No');
    await choose('Value type','Reference');
    await expect(combo('Default')).toHaveText('Unset');
    await choose('Default','Ori');
    await choose('Value type','Yes / No');
    await expect(combo('Default')).toHaveText('No');
    await choose('Value type','Reference');
    await expect(combo('Default')).toHaveText('Ori');
    await button('Save').click();
    await expect(button('Edit Trainer')).toBeVisible();
    await button('Close').click();
    await page.locator('#projectButton').click();
    await page.locator('#saveFile').click();
    await expect(page.locator('#projectButton')).not.toHaveClass(/hasChanges/);
    const saved = (await readProject(root)).model;
    expect(saved.fields.find(f=>f.key==='duration')).toEqual({...duration,description:'Estimated duration'});
    expect(saved.fields.find(f=>f.key==='approval')).toMatchObject({type:'да/нет',initial:'да',
      unit:'',min:'',max:'',cost:'',options:'',needs:'',rank:''});
    expect(saved.fields.find(f=>f.key==='protocol')).toMatchObject({initial:'tcp',options:'#tcp, #udp',
      kind:'Network',description:'Legacy protocol'});
    expect(saved.values).toContainEqual({owner:'tess',key:'protocol',value:'tcp'});
    expect(saved.fields.at(-1)).toMatchObject({name:'Trainer',initial:'ori',type:'ссылка'});
    expect(saved.fields.at(-2)).toMatchObject({name:'Parry',kind:'Навык',needs:'guard',rank:'2',cost:'2',ref:'platform'});
    console.log('Editor-only training defaults, dependencies, article and explicit save passed');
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
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
    for (const width of [1440,390,1024]) await check(browser,app.url,width);
    await training(browser);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
