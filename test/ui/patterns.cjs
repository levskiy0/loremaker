// Run on a temporary port with an isolated browser context. LORE_PATTERN_SHOTS saves review images.
const { chromium, expect } = require('playwright/test');
const { mkdir } = require('node:fs/promises');
const path = require('node:path');
const { home } = require('../../core/preview.cjs');

async function check(browser,url,width) {
  const page = await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('filechooser',()=>errors.push('Unexpected folder request'));
  page.on('request',request=>{
    if (['fetch','xhr'].includes(request.resourceType())) errors.push(request.url());
  });
  const role = (type,name)=>page.getByRole(type,{name,exact:true});
  const button = name=>role('button',name);
  const text = name=>role('textbox',name);
  const combo = name=>role('combobox',name);
  const find = role('searchbox','Find components');
  const key = value=>page.keyboard.press(value);
  async function jump(term,name) {
    await key('Control+k');
    await expect(find).toBeFocused();
    await find.fill(term);
    await expect(role('link',name)).toBeInViewport();
    await find.press('Enter');
    await expect(role('heading',name).locator('..')).toBeFocused();
    await expect(role('heading',name)).toBeInViewport({ratio:1});
    await expect(page.locator('input[aria-label="Find components"]')).toHaveValue('');
  }
  async function shot(label) {
    for (const area of [page.locator('html'),page.locator('[role=main]'),page.locator('table').locator('..')]) {
      expect(await area.evaluate(el=>el.scrollWidth-el.clientWidth),label+' at '+width).toBe(0);
    }
    const dir = process.env.LORE_PATTERN_SHOTS;
    if (!dir) return;
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:path.join(dir,label+'-'+width+'.png'),animations:'disabled'});
  }
  try {
    await page.goto(url+'?kit');
    await expect(page.getByRole('table')).toBeVisible();
    await shot('overview');
    const duplicates = await page.evaluate(()=>{
      const ids = Array.from(document.querySelectorAll('[id]'),el=>el.id);
      return ids.filter((id,i)=>ids.indexOf(id)!==i);
    });
    expect(duplicates).toEqual([]);
    await jump('textarea','Text fields');
    const multiline = text('Multiline');
    await expect(text('Disabled')).toBeDisabled();
    await text('Text').press('Tab');
    await expect(multiline).toBeFocused();
    const initial = await multiline.inputValue();
    await multiline.fill('Order history');
    await key('Enter');
    await page.keyboard.insertText('東京');
    await expect(multiline).toHaveValue('Order history\n東京');
    await jump('prefix','Field variants');
    await shot('fields');
    await expect(text('Record ID')).toHaveJSProperty('readOnly',true);
    const file = text('File name');
    await expect(file).toHaveJSProperty('required',true);
    await file.fill('');
    await expect(file).toHaveAttribute('aria-invalid','true');
    await expect(page.getByRole('alert')).toContainText(/required/i);
    await file.fill('folder/child');
    await expect(file).toHaveAttribute('aria-invalid','true');
    await file.fill('東京');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel('Review date').fill('2030-01-12');
    await page.getByLabel('Review time').fill('17:30');
    await role('slider','Priority').press('End');
    await expect(page.locator('#lc-variants output')).toContainText('東京.md');
    await expect(page.locator('#lc-variants output')).toContainText('2030-01-12');
    await expect(page.locator('#lc-variants output')).toContainText('17:30');
    await expect(page.locator('#lc-variants output')).toContainText('100');
    await jump('multiselect','Pickers & tags');
    const reviewers = combo('Reviewers');
    await reviewers.press('ArrowDown');
    const search = role('searchbox','Search Reviewers');
    await search.fill('zzy');
    await expect(page.getByText('No matches')).toBeVisible();
    await search.press('Enter');
    await search.fill('eli');
    await search.press('Enter');
    await expect(role('option','Eli Park')).toHaveAttribute('aria-selected','true');
    await search.fill('');
    await shot('selection');
    await role('option','Jo Chen').click();
    await key('Escape');
    await expect(reviewers).toBeFocused();
    await expect(reviewers).toContainText('Eli Park');
    await expect(reviewers).toContainText('Jo Chen');
    await button('Clear Reviewers').press('Enter');
    await expect(reviewers).toBeFocused();
    await expect(reviewers).toHaveText('Choose…');
    await reviewers.press('j');
    await search.fill('jo c');
    await key('Enter');
    await key('Enter');
    await expect(role('option','Jo Chen')).toHaveAttribute('aria-selected','false');
    await key('Escape');
    await expect(reviewers).toBeFocused();
    await text('Tags').fill('#東京');
    await key('Enter');
    await button('Remove tag 東京').press('Enter');
    await expect(text('Tags')).toBeFocused();
    await role('radio','Amber').check();
    await expect(text('Color')).toHaveValue('#efb467');
    await text('Color').fill('#def');
    await expect(text('Color')).toHaveAttribute('aria-invalid','true');
    await expect(page.getByRole('alert')).toContainText(/hex/i);
    await role('radio','Blue').check();
    await role('radio','3').press('ArrowRight');
    await expect(role('radio','4')).toBeChecked();

    await jump('split','Buttons & menus');
    await shot('actions');
    await role('radio','List').press('ArrowRight');
    await expect(role('radio','Grid')).toBeChecked();
    const notes = role('list','Notes');
    await expect(notes).toHaveCSS('display','grid');
    await button('Add note').press('Enter');
    await expect(notes).toContainText('Untitled');
    const menu = button('Note menu');
    await menu.press('ArrowDown');
    await expect(role('menuitem','From template')).toBeFocused();
    await key('ArrowRight');
    await expect(role('menuitem','Checklist')).toBeFocused();
    await key('Escape');
    await expect(role('menuitem','From template')).toBeFocused();
    await key('ArrowRight');
    await key('ArrowDown');
    await key('Enter');
    await expect(notes).toContainText('Release notes');
    await expect(menu).toBeFocused();
    await button('Sort ascending').focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await key('Escape');
    await expect(page.getByRole('tooltip')).toBeHidden();
    await key('Enter');
    await expect(notes.getByRole('listitem').first()).toHaveText('Billing');
    await button('Sort descending').click();
    await expect(notes.getByRole('listitem').first()).toHaveText('Untitled');
    await button('Clear notes').click();
    await expect(notes.getByRole('listitem')).toHaveCount(0);
    await expect(button('Clear notes')).toBeDisabled();

    await jump('tree','Navigation');
    await shot('navigation');
    const root = role('treeitem','Workspace');
    const reports = role('treeitem','Reports');
    await root.press('ArrowRight');
    await expect(reports).toBeFocused();
    await key('ArrowRight');
    await expect(reports).toHaveAttribute('aria-expanded','true');
    await key('ArrowRight');
    await key('Enter');
    const monthly = role('treeitem','Monthly');
    await expect(monthly).toHaveAttribute('aria-selected','true');
    expect((await monthly.boundingBox()).height).toBe((await reports.boundingBox()).height);
    const breadcrumb = role('navigation','Breadcrumb');
    await expect(breadcrumb).toContainText('Monthly');
    await breadcrumb.getByRole('button',{name:'Workspace'}).press('Enter');
    await expect(root).toHaveAttribute('aria-selected','true');
    await expect(breadcrumb.locator('[aria-current="page"]')).toBeFocused();
    await key('Tab');
    await expect(root).toBeFocused();
    await expect(button('Previous documents')).toBeDisabled();
    await button('Next documents').press('Enter');
    const panel = page.getByRole('tabpanel');
    await expect(panel).toContainText('Stock levels');
    await role('tab','Files').press('ArrowRight');
    await expect(role('tab','Links')).toBeFocused();
    await expect(panel).toContainText('Order API');
    await key('Home');
    await expect(role('tab','Files')).toHaveAttribute('aria-selected','true');
    await expect(panel).toContainText('Billing');

    await jump('modal','Overlays');
    const trigger = button('Open drawer');
    const dialog = page.getByRole('dialog');
    await trigger.press('Enter');
    await expect(text('Title')).toBeFocused();
    await text('Title').fill('A draft');
    await key('Control+k');
    await expect(text('Title')).toBeFocused();
    await combo('Stage').press('Enter');
    await expect(role('searchbox','Search Stage')).toBeFocused();
    await shot('nested');
    await key('Escape');
    await expect(dialog).toBeVisible();
    await expect(combo('Stage')).toBeFocused();
    await key('Escape');
    await expect(trigger).toBeFocused();
    const overlays = page.locator('#lc-overlays');
    await expect(overlays).toContainText('Release plan');
    await trigger.click();
    await text('Title').fill('Daily totals');
    await combo('Stage').click();
    await role('option','Approved').click();
    await button('Save').click();
    await expect(overlays).toContainText('Daily totals');
    await expect(overlays).toContainText('Approved');
    const details = button('Details');
    await details.press('Enter');
    await expect(dialog).toContainText('Daily totals');
    await key('Escape');
    await expect(details).toBeFocused();
    const archive = button('Archive');
    await archive.press('Enter');
    await expect(button('Cancel')).toBeFocused();
    await key('Enter');
    await expect(archive).toBeFocused();
    await expect(overlays).toContainText('Daily totals');
    await archive.click();
    await button('Confirm archive').click();
    await expect(overlays).toContainText('Archived');
    await button('Restore').click();
    await expect(overlays).toContainText('Approved');

    await jump('toast','Feedback');
    await shot('feedback');
    const toast = button('Show toast');
    await toast.press('Enter');
    await expect(button('Dismiss toast')).toBeInViewport();
    await button('Dismiss toast').press('Enter');
    await expect(toast).toBeFocused();
    await expect(button('Dismiss toast')).toBeHidden();
    const state = combo('Preview state');
    for (const name of ['Empty','Offline','Stale','Forbidden','Error','Loading']) {
      await state.click();
      await role('option',name).click();
      await expect(state).toBeFocused();
      await expect(page.locator('#lc-feedback [role="status"],#lc-feedback [role="alert"]').first()).toContainText(name);
      if (name==='Error') await expect(page.getByRole('alert')).toContainText('Error');
    }
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(state).toHaveText('Ready');
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    if (width<=950) {
      await button('Menu').press('Enter');
      await expect(find).toBeFocused();
      await shot('rail');
      await find.fill('multiselect');
      await button('Close menu').press('Enter');
      await expect(button('Menu')).toBeFocused();
      await key('Control+k');
      await expect(find).toHaveValue('multiselect');
      await expect(find).toBeFocused();
      await page.keyboard.type('split');
      await expect(find).toHaveValue('split');
      await page.mouse.click(width-8,80);
      await expect(button('Menu')).toBeFocused();
      await button('Menu').press('Enter');
      await expect(find).toBeFocused();
      await expect(find).toHaveValue('split');
      await role('link','Buttons & menus').click();
      await expect(menu).toBeInViewport();
    }
    await button('Reset examples').click();
    await expect(file).toHaveValue('orders');
    await expect(multiline).toHaveValue(initial);
    await expect(role('radio','List')).toBeChecked();
    await expect(notes.getByRole('listitem')).toHaveCount(2);
    await expect(reviewers).toHaveText('Mira Jones');
    await expect(overlays).toContainText('Release plan');
    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    expect(errors).toEqual([]);
    console.log('Fields, pickers, actions, navigation, overlays, feedback and reset passed at '+width+' px');
  } finally {
    await page.close();
  }
}

(async()=>{
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    for (const width of [390,1440,790,1024]) await check(browser,app.url,width);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
