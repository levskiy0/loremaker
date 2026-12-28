// Run against the standalone Home bundle. Set LORE_KIT_SHOTS for visual review.
const { chromium, expect } = require('playwright/test');
const { mkdir } = require('node:fs/promises');
const path = require('node:path');
const { home } = require('../../core/preview.cjs');

const role = (scope,type,name)=>scope.getByRole(type,{name,exact:true});

async function check(browser,url,width) {
  const page = await browser.newPage({viewport:{width,height:844},reducedMotion:width===1024?'reduce':'no-preference'});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('filechooser',()=>errors.push('Unexpected folder request'));
  page.setDefaultTimeout(4000);
  const drawer = page.getByRole('dialog');
  const button = name=>role(drawer,'button',name);
  const text = name=>role(drawer,'textbox',name);
  const combo = name=>role(drawer,'combobox',name);
  const edit = role(page,'button','Edit entity');
  const reset = role(page,'button','Reset demo');
  async function shot(label) {
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight])).toEqual([width,844]);
    const dir = process.env.LORE_KIT_SHOTS;
    if (!dir) return;
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:path.join(dir,label+'-'+width+'.png'),animations:'disabled'});
  }
  async function original() {
    await expect(drawer).toBeVisible();
    await expect(text('Name')).toHaveValue('Capacity service');
    await expect(combo('Category')).toHaveText('Services');
    await expect(combo('Parent')).toHaveText('Booking API');
    await expect(combo('Target')).toHaveText('Seat ledger');
    await expect(drawer.getByRole('button',{name:/^Remove tag /})).toHaveCount(2);
  }
  try {
    await page.goto(url+'?kit=entity');
    await original();
    await expect(text('Name')).toBeFocused();
    await expect(button('Save')).toBeInViewport();
    await drawer.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    const rect = await drawer.boundingBox();
    expect(rect.x+rect.width).toBe(width);
    expect(rect.width).toBe(Math.min(456,width));
    await shot('entity');

    await combo('Category').press('Enter');
    const search = drawer.getByRole('searchbox');
    await expect(search).toBeFocused();
    await shot('picker');
    await search.fill('stor');
    await expect(drawer.getByRole('option')).toHaveText('Data stores');
    await search.press('Enter');
    await expect(combo('Category')).toHaveText('Data stores');
    await text('Name').fill('Capacity archive');
    await text('Tags').fill('東京');
    await text('Tags').press('Enter');
    await button('Save').click();
    await expect(drawer).toBeHidden();
    await expect(page.getByText('Capacity archive',{exact:true})).toBeVisible();
    await expect(role(page,'button','Remove tag 東京')).toBeVisible();
    await expect(role(page,'combobox','Category')).toHaveText('Data stores');
    await edit.click();
    await expect(text('Name')).toHaveValue('Capacity archive');
    await expect(button('Remove tag 東京')).toBeVisible();
    await text('Name').fill('Discard me');
    await page.keyboard.press('Escape');
    await expect(edit).toBeFocused();
    await expect(page.getByText('Capacity archive',{exact:true})).toBeVisible();

    await reset.click();
    await expect(page.getByText('Capacity service',{exact:true})).toBeVisible();
    await shot('controls');
    await expect(role(page,'radio','3')).toBeInViewport();
    const target = role(page,'combobox','Target');
    await target.click();
    await page.getByRole('searchbox').fill('book');
    await role(page,'option','Booking API').click();
    await expect(target).toHaveText('Booking API');
    await role(page,'radio','4').check();
    await role(page,'textbox','Action').fill('calls');
    await role(page,'radio','Amber').check();
    await expect(role(page,'textbox','Color')).toHaveValue('#efb467');
    await expect(target.locator('.lk-swatch')).toHaveCSS('background-color','rgb(239, 180, 103)');
    await role(page,'textbox','Tags').fill('nightly');
    await role(page,'textbox','Tags').press('Enter');
    await edit.click();
    await expect(button('Remove tag nightly')).toBeVisible();
    await expect(combo('Target')).toHaveText('Booking API');
    await expect(text('Action')).toHaveValue('calls');
    await expect(role(drawer,'radio','4')).toBeChecked();
    await button('Edit category attributes').click();
    await button('Add attribute').click();
    await text('Name').fill('Owner');
    await button('Save').click();
    await expect(button('Edit Owner')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button('Edit category attributes')).toBeFocused();
    await text('Owner').fill('Booking team');
    await button('Save').click();
    await edit.click();
    await expect(text('Owner')).toHaveValue('Booking team');
    await button('Cancel').click();
    await reset.click();
    await expect(role(page,'textbox','Color')).toHaveValue('#96aaff');
    await edit.click();
    await original();
    await expect(text('Owner')).toHaveCount(0);
    await button('Close').click();

    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    await role(page,'link','Home').click();
    await expect(page).toHaveURL(url);
    await expect(role(page,'heading','Home')).toBeVisible();
    await expect(page.getByText('No recent projects')).toBeVisible();
    await expect(drawer).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log('Temporary kit, entity, controls, schema, reset and Home passed at '+width+' px');
  } finally {
    await page.close();
  }
}

(async()=>{
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    for (const width of [1440,390,1024]) await check(browser,app.url,width);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
