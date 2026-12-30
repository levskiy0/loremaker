import {test,expect} from './session';
import type {Locator,Page} from 'playwright/test';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';

// Read the rendered colors after CSS transitions, including translucent fills.
async function contrasts(control:Locator) {
  return control.evaluate(async el=>{
    getComputedStyle(el).backgroundColor;
    await Promise.allSettled(el.getAnimations().map(animation=>animation.finished));
    const rgb=(s:string)=>s.match(/[\d.]+/g)!.map(Number);
    const luminance=(color:number[])=>color.reduce((l,byte,i)=>{
      const v=byte/255;
      return l+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    },0);
    const ratio=(a:number[],b:number[])=>{
      const x=luminance(a)+.05,y=luminance(b)+.05;
      return Math.max(x/y,y/x);
    };
    function background(node:Element|null):number[]{
      if(!node)return [255,255,255];
      const fill=rgb(getComputedStyle(node).backgroundColor);
      const opacity=fill[3]??1;
      if(opacity===1)return fill.slice(0,3);
      return background(node.parentElement).map((v,i)=>v+(fill[i]-v)*opacity);
    }
    const css=getComputedStyle(el),inside=background(el),outside=background(el.parentElement);
    const shadow=css.boxShadow.match(/rgb\([^)]+\)/)?.[0];
    const ring=css.outlineStyle==='solid'&&parseFloat(css.outlineWidth)>=2;
    return {
      fill:ratio(inside,outside),
      text:ratio(rgb(css.color).slice(0,3),inside),
      outline:ring?ratio(rgb(css.outlineColor).slice(0,3),parseFloat(css.outlineOffset)<0?inside:outside):1,
      inset:shadow&&css.boxShadow.includes('inset')?
        Math.min(ratio(rgb(shadow),inside),ratio(rgb(shadow),outside)):1,
    };
  });
}

function buttons(page:Page){
  return (name:string)=>page.getByRole('button',{name,exact:true});
}
async function create(page:Page){
  const button=buttons(page);
  await button('Create category').click();
  await page.getByLabel('Category name',{exact:true}).fill('Cast');
  await page.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button('Create').click();
  await page.getByLabel('Entity name',{exact:true}).fill('Alex');
  await page.getByRole('combobox',{name:'Category',exact:true}).click();
  await page.getByRole('option',{name:'Cast',exact:true}).click();
  await button('Save').press('Enter');
  await expect(page.getByRole('heading',{name:'Alex',exact:true})).toBeVisible();
}

test('mode, field and primary contrast leave control geometry unchanged',async({fixture:{page}})=>{
  const button=buttons(page);
  await expect(button('Create category')).toBeVisible();
  const primary=button('Create category');
  const size=await primary.boundingBox();
  expect((await contrasts(primary)).text).toBeGreaterThanOrEqual(4.5);
  await primary.hover();
  expect.soft((await contrasts(primary)).text).toBeGreaterThanOrEqual(4.5);
  expect(await primary.boundingBox()).toEqual(size);
  await button('Graph').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  for(const view of ['Graph','Wiki']){
    const mode=button(view);
    await expect(mode).toBeFocused();
    await mode.press('Enter');
    await expect(mode).toHaveAttribute('aria-pressed','true');
    const active=await contrasts(mode);
    // A solid fill marks the selected view, without an underline.
    expect.soft(active.fill,view+' selection').toBeGreaterThanOrEqual(3);
    expect.soft(active.inset,view+' frame').toBe(1);
    expect(active.text,view+' text').toBeGreaterThanOrEqual(4.5);
    expect(active.outline,view+' focus').toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Tab');
  }
  await button('Graph').click();
  await create(page);
  await button('Create').click();
  const order=page.locator('.la-editor').getByLabel('Order',{exact:true});
  await expect(order).toBeVisible();
  const field=page.locator('.la-editor .lk-number').filter({has:page.getByLabel('Order',{exact:true})});
  const bounds=await field.boundingBox();
  expect((await contrasts(order)).text).toBeGreaterThanOrEqual(4.5);
  await order.hover();
  await order.focus();
  expect((await contrasts(field)).inset).toBeGreaterThanOrEqual(3);
  expect(await field.boundingBox()).toEqual(bounds);
});

test('keyboard focus follows menu navigation even while another item is hovered',async({fixture:{page}})=>{
  await create(page);
  const button=buttons(page);
  await button('Close inspector').click();
  const alex=button('Alex');
  await expect(alex).toBeFocused();
  await alex.press('Shift+F10');
  const edit=page.getByRole('menuitem',{name:'Rename',exact:true});
  const add=page.getByRole('menuitem',{name:'Add child',exact:true});
  await expect(edit).toBeFocused();
  expect.soft((await contrasts(edit)).outline).toBeGreaterThanOrEqual(3);
  await edit.hover();
  const before=await add.boundingBox();
  await page.keyboard.press('ArrowDown');
  await expect(add).toBeFocused();
  expect((await contrasts(add)).outline).toBeGreaterThanOrEqual(3);
  expect(await add.boundingBox()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(alex).toBeFocused();
});

test('a name changed twice in a row, in two views, keeps the last one',async({fixture:{page,root}})=>{
  await create(page);
  const button=buttons(page),name=page.getByLabel('Entity name',{exact:true});
  // Nobody waits for the file between the two views.
  await button('Graph').click();
  await name.fill('First');await name.press('Enter');
  await button('Wiki').click();
  // The very first thing a view shows is already the new name.
  await expect(name).toBeVisible();
  expect(await name.textContent()).toBe('First');
  await name.fill('Second');await name.press('Enter');
  await button('Graph').click();
  await expect(name).toBeVisible();
  expect(await name.textContent()).toBe('Second');
  // A save swaps the file, so for a blink there may be none.
  await expect.poll(async()=>{
    const file=(await readdir(root,{recursive:true})).find(name=>/objects\/.*\.md$/.test(name));
    return file?readFile(join(root,file),'utf8').catch(()=>''):'';
  }).toContain('name: Second');
  await expect(name).toHaveText('Second');
  await expect(page.locator('.ld-name [role=alert]')).toHaveCount(0);
  // Taken back one step at a time.
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(name).toHaveText('First');
});

test('renaming by keyboard returns focus to the name after saving and after Escape',async({fixture:{page}})=>{
  await create(page);
  const button=buttons(page);
  const name=page.locator('.li-inspector h2 .ld-text'),input=page.getByLabel('Entity name',{exact:true});
  for(const view of ['Graph','Wiki']){
    await button(view).click();
    await name.press('Enter');
    await expect(input).toBeFocused();
    await input.fill('Alex '+view);
    await input.press('Enter');
    await expect(name).toHaveText('Alex '+view);
    await expect(name).toBeFocused();
    await page.keyboard.press('Enter');
    await input.fill('Draft');
    await input.press('Escape');
    await expect(name).toBeFocused();
    await expect(name).toHaveText('Alex '+view);
  }
});

test('the keyboard cursor in commands and pickers is visible while search keeps focus',async({fixture:{page}})=>{
  const button=buttons(page);
  await create(page);
  await button('Search and commands').click();
  const commands=page.getByRole('combobox',{name:'Search records and commands'});
  await commands.press('ArrowDown');
  await expect(commands).toBeFocused();
  expect((await contrasts(page.getByRole('option',{selected:true}))).fill).toBeGreaterThanOrEqual(3);
  await commands.press('Escape');
  await page.getByRole('combobox',{name:'Category',exact:true}).press('ArrowDown');
  await expect(page.getByRole('searchbox',{name:'Search Category'})).toBeFocused();
  const active=page.getByRole('option',{name:'Cast',exact:true});
  expect((await contrasts(active)).outline).toBeGreaterThanOrEqual(3);
  // Names are enough. Internal IDs never appear beside them.
  await expect(active).toHaveText('Cast');
});

test('an article returning from save leaves a newer search focus intact',async({fixture:{page}})=>{
  const button=buttons(page);
  await create(page);
  await page.locator('.li-inspector h2 .ld-text').click();
  const name=page.getByLabel('Entity name',{exact:true});
  await name.fill('Alex updated');
  const search=button('Search and commands');
  // Leaving the field saves it. The answer must not pull focus back.
  await search.focus();
  await expect(search).toBeFocused();
  await expect(page.getByRole('heading',{name:'Alex updated',exact:true})).toBeVisible();
  await expect(search).toBeFocused();
});
