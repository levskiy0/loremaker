// Run against a temporary Home server. Set LORE_CATALOG_SHOTS for visual review.
const { chromium, expect } = require('playwright/test');
const { build } = require('esbuild');
const { mkdir } = require('node:fs/promises');
const path = require('node:path');
const { home } = require('../../core/preview.cjs');

// Exercise the exported control with host-provided steps outside the catalog fixtures.
async function checkSteps(browser) {
  const {outputFiles} = await build({
    bundle:true,write:false,jsx:'automatic',loader:{'.css':'empty'},
    stdin:{resolveDir:path.resolve(__dirname,'../../studio/kit'),loader:'tsx',contents:`
      import { useState } from 'react';
      import { createRoot } from 'react-dom/client';
      import { NumberInput } from './Inputs';
      function Example({step,mode="integer"}) {
        const [value,setValue] = useState('2');
        return <NumberInput label={step} mode={mode} value={value} step={step} onChange={setValue}/>;
      }
      createRoot(document.body).render(<><Example step="1.0"/><Example step="0.5"/>
        <Example mode="decimal" step={'0.'+'0'.repeat(323)+'1'}/></>);
    `}
  });
  const page = await browser.newPage();
  try {
    await page.addScriptTag({content:outputFiles[0].text});
    const whole = page.getByRole('spinbutton',{name:'1.0'});
    const fractional = page.getByRole('spinbutton',{name:'0.5'});
    await whole.press('ArrowUp');
    await fractional.press('ArrowDown');
    expect([await whole.inputValue(),await fractional.inputValue()]).toEqual(['3','2']);
    await page.getByRole('button',{name:'Decrease 1.0'}).click();
    await expect(whole).toHaveValue('2');
    await expect(page.getByRole('button',{name:'Increase 0.5'})).toBeDisabled();
    await expect(page.getByRole('button',{name:'Decrease 0.5'})).toBeDisabled();
    console.log('Integer steps normalize 1.0 and reject 0.5 by keyboard and button');
    const tiny = page.getByRole('spinbutton',{name:'0.'+'0'.repeat(323)+'1'});
    await tiny.press('ArrowUp');
    expect(await tiny.inputValue()).toBe('2.'+'0'.repeat(323)+'1');
    console.log('Positive decimal steps smaller than the floating-point range remain usable');
  } finally {
    await page.close();
  }
}

async function check(browser,url,width) {
  const page = await browser.newPage({viewport:{width,height:width===1328?1345:844},reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('filechooser',()=>errors.push('Unexpected folder request'));
  page.setDefaultTimeout(3500);
  const role = (type,name)=>page.getByRole(type,{name,exact:true});
  const button = name=>role('button',name);
  const input = name=>role('textbox',name);
  const check = name=>role('checkbox',name);
  const combo = name=>role('combobox',name);
  const link = name=>role('link',name);
  const number = name=>role('spinbutton',name);
  const table = page.getByRole('table').first();
  async function noOverflow() {
    for (const el of [page.locator('html'),page.getByRole('main'),table.locator('..')]) {
      expect(await el.evaluate(node=>node.scrollWidth-node.clientWidth)).toBe(0);
    }
  }
  async function pick(label,value) {
    await combo(label).click();
    await role('option',value).click();
    await expect(combo(label)).toHaveText(value);
  }
  async function draft(field,text,key='Enter') {
    await field.fill(text);
    await field.press(key);
  }
  async function shot() {
    const dir = process.env.LORE_CATALOG_SHOTS;
    if (!dir) return;
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:path.join(dir,'catalog-'+width+'.png'),animations:'disabled'});
  }
  try {
    await page.goto(url+'?kit');
    await expect(table).toBeVisible();
    await expect(page.getByRole('radio').first()).toBeVisible();
    await expect(table).toBeInViewport();
    if (width===1328) {
      for (const field of [number('Integer'),number('Decimal'),input('Text'),role('radio','Public'),
        check('All permissions'),role('switch','Notifications'),combo('Reference for user_id')]) {
        await expect(field).toBeInViewport({ratio:1});
      }
      await page.setViewportSize({width,height:1100});
    }
    await shot();
    await noOverflow();
    if (width===1328) {
      await link('Radio group').click();
      await expect(link('Radio group')).toHaveAttribute('aria-current','location');
      await page.goBack();
      await expect(page).toHaveURL(url+'?kit');
      await expect(link('Editable table')).toHaveAttribute('aria-current','location');
      await expect(table).toBeInViewport();
      console.log('Back to a hashless catalog restores the editable table');
      await link('Editable table').click();
      const field = input('Default for status');
      await field.fill('in progress');
      for (const next of [390,1328]) {
        await page.setViewportSize({width:next,height:1100});
        await expect(page.locator('.lk-grid')).toHaveAttribute('data-compact',String(next===390));
        await expect(field).toHaveValue('in progress');
        await expect(field).toBeFocused();
        await expect(button('Undo')).toBeDisabled();
      }
      await page.keyboard.press('Escape');
      await expect(field).toHaveValue("'pending'");
      await expect(button('Undo')).toBeDisabled();
      console.log('Catalog keeps the focused draft through compact and full layouts');
    }
    const name = input('Name for user_id');
    await draft(name,'','Enter');
    await expect(table.getByRole('alert')).toContainText(/required/i);
    await draft(name,'ID');
    await expect(table.getByRole('alert')).toContainText(/already/i);
    await name.press('Escape');
    await expect(name).toHaveValue('user_id');
    await expect(table.getByRole('alert')).toHaveCount(0);
    await draft(name,'klient_東京');
    await expect(input('Name for klient_東京')).toHaveValue('klient_東京');
    await draft(input('Name for klient_東京'),'customer_id','Tab');
    await expect(combo('Type for customer_id')).toBeFocused();
    if (width===390) {
      const details = button('Details for customer_id');
      await expect(details).toHaveAttribute('title',/Details/);
      await details.press('Enter');
      await expect(details).toHaveAttribute('aria-expanded','true');
      await noOverflow();
    }
    await expect(combo('Reference for customer_id')).toHaveText('users.id');
    await pick('Type for customer_id','integer');
    await pick('Reference for customer_id','accounts.id');
    await check('Nullable for customer_id').check();
    await expect(check('Nullable for customer_id')).toBeChecked();
    await draft(input('Default for customer_id'),'0');
    await draft(input('Default for customer_id'),'Discard','Escape');
    await expect(input('Default for customer_id')).toHaveValue('0');
    await pick('Key for customer_id','PK');
    await expect(combo('Reference for customer_id')).toHaveText('accounts.id');
    await button('Undo').click();
    await expect(combo('Key for customer_id')).toHaveText('FK');
    await expect(combo('Reference for customer_id')).toHaveText('accounts.id');
    await button('Add column').click();
    await expect(input('Name for new_column')).toBeFocused();
    await check('Select new_column').check();
    await check('Select customer_id').check();
    await button('Remove selected').press('Enter');
    await expect(button('Undo')).toBeFocused();
    await expect(input('Name for new_column')).toHaveCount(0);
    await expect(input('Name for customer_id')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(input('Name for new_column')).toBeVisible();
    await expect(input('Name for customer_id')).toBeVisible();
    await expect(check('Select customer_id')).toBeChecked();
    await check('Select page').check();
    await button('Remove selected').press('Space');
    await expect(button('Undo')).toBeFocused();
    await expect(table.getByRole('textbox')).toHaveCount(0);
    await expect(table).toContainText('No columns');
    await button('Undo').click();
    await expect(check('Select page')).toBeChecked();

    const integer = number('Integer'), decimal = number('Decimal');
    await draft(integer,'0');
    await expect(integer).toHaveValue('0');
    for (const invalid of ['-1','101','4.5','-']) {
      await draft(integer,invalid);
      await expect(integer).toHaveAttribute('aria-invalid','true');
      await expect(page.getByRole('alert')).toBeVisible();
      await integer.press('Escape');
      await expect(integer).toHaveValue('0');
    }
    await integer.press('ArrowUp');
    await expect(integer).toHaveValue('1');
    await button('Decrease Integer').click();
    await expect(integer).toHaveValue('0');
    await expect(button('Decrease Integer')).toBeDisabled();
    await draft(decimal,'+2,5','Tab');
    await expect(decimal).toHaveValue('2.5');
    await draft(decimal,'-','Escape');
    await expect(decimal).toHaveValue('2.5');
    await draft(decimal,'-0.125');
    await button('Increase Decimal').click();
    await expect(decimal).toHaveValue('-0.025');
    await decimal.fill('1,');
    await expect(decimal).toHaveValue('1,');
    await decimal.press('Escape');
    await expect(decimal).toHaveValue('-0.025');
    await draft(decimal,'');
    await expect(decimal).toHaveValue('');
    await draft(decimal,'9.99999999999999999999');
    await expect(decimal).toHaveValue('9.99999999999999999999');
    await expect(button('Increase Decimal')).toBeDisabled();
    await draft(decimal,'10.00000000000000000001');
    await expect(decimal).toHaveAttribute('aria-invalid','true');
    await expect(decimal).toHaveCSS('outline-style','solid');
    await decimal.press('Tab');
    await expect(decimal).toHaveAttribute('aria-invalid','true');
    await expect(decimal).toHaveCSS('outline-style','none');
    await page.keyboard.press('Shift+Tab');
    await expect(decimal).toBeFocused();
    await expect(decimal).toHaveCSS('outline-style','solid');
    await decimal.press('Escape');
    await expect(decimal).toHaveValue('9.99999999999999999999');
    await expect(input('Disabled')).toBeDisabled();
    await role('radio','Public').press('Space');
    await role('radio','Public').press('ArrowRight');
    await expect(role('radio','Private')).toBeChecked();
    const all = check('All permissions');
    expect(await all.evaluate(el=>el.indeterminate)).toBe(true);
    await all.press('Space');
    await expect(check('Delete')).toBeChecked();
    await all.press('Space');
    await expect(check('Read')).not.toBeChecked();
    await role('switch','Notifications').press('Space');
    await expect(role('switch','Notifications')).not.toBeChecked();

    await page.keyboard.press('Control+k');
    const search = role('searchbox','Find components');
    await expect(search).toBeFocused();
    await search.fill('nothing-here');
    await expect(page.getByText('No matches')).toBeVisible();
    await button('Clear search').click();
    await expect(search).toHaveValue('');
    await search.fill('radio');
    await expect(link('Editable table')).toBeHidden();
    await search.press('Enter');
    await expect(role('radio','Private')).toBeInViewport();
    await expect(role('radio','Private')).toBeChecked();
    if (width===390) await button('Menu').click();
    await expect(link('Radio group')).toHaveAttribute('aria-current','location');
    await link('Editable table').click();
    await expect(table).toBeInViewport();
    await button('Reset examples').click();
    await expect(input('Name for user_id')).toBeVisible();
    await expect(input('Name for new_column')).toHaveCount(0);
    await expect(button('Undo')).toBeDisabled();
    await expect(role('switch','Notifications')).toBeChecked();
    await noOverflow();
    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    await page.goto(url+'?kit=overview');
    await expect(table).toBeVisible();
    if (width===390) await button('Menu').click();
    await expect(link('Inspector')).toHaveAttribute('href','?kit=inspector');
    await expect(link('Appearance')).toHaveAttribute('href','?kit=appearance');
    await link('Entity editor').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await link('Catalog').click();
    await expect(table).toBeVisible();
    if (width===390) await button('Menu').click();
    await link('Inspector').press('Enter');
    const panel = page.locator('#drawer'), wiki = page.locator('#article');
    await expect(panel.getByRole('heading',{name:'orders.user_id',exact:true})).toBeVisible();
    await panel.getByRole('button',{name:'orders',exact:true}).press('Enter');
    await draft(panel.getByRole('combobox',{name:'Type for orders.user_id'}),'INTEGER');
    await button('Open in Wiki').press('Enter');
    await expect(wiki.getByRole('combobox',{name:'Type for orders.user_id'})).toHaveValue('INTEGER');
    await wiki.getByRole('button',{name:/^Open users\.id/}).press('Enter');
    await expect(wiki.getByRole('heading',{name:'users.id',exact:true})).toBeVisible();
    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    expect(errors).toEqual([]);
    console.log('Editable catalog, draft validation, selection, navigation and reset passed at '+width+' px');
  } finally {
    await page.close();
  }
}

(async()=>{
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    await checkSteps(browser);
    for (const width of [1328,390,1024]) await check(browser,app.url,width);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
