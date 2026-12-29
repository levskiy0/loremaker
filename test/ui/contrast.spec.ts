import {test,expect} from './session';
import type {Locator,Page} from 'playwright/test';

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
  await button('Rename project').press('Tab');
  for(const view of ['Graph','Wiki','Table']){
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
  await button('Edit').click();
  const order=page.getByLabel('Order',{exact:true});
  await expect(order).toBeVisible();
  const field=page.locator('.lk-number').filter({has:order});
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
  const edit=page.getByRole('menuitem',{name:'Edit',exact:true});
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

test('the same entity receives keyboard focus after create, save and discard',async({fixture:{page}})=>{
  await create(page);
  const button=buttons(page);
  for(const view of ['Graph','Wiki']){
    if(view==='Wiki')await button('Wiki').click();
    else await expect(button('Edit')).toBeFocused();
    await button('Edit').press('Enter');
    await page.getByLabel('Entity name',{exact:true}).fill('Alex '+view);
    await button('Save').press('Enter');
    await expect(page.getByRole('heading',{name:'Alex '+view,exact:true})).toBeVisible();
    await expect(button('Edit')).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByLabel('Entity name',{exact:true}).fill('Draft');
    await button('Cancel').press('Enter');
    await page.getByRole('dialog').getByRole('button',{name:'Discard',exact:true}).press('Enter');
    await expect(button('Edit')).toBeFocused();
    await expect(page.getByRole('heading',{name:'Alex '+view,exact:true})).toBeVisible();
  }
});

test('the keyboard cursor in commands and pickers is visible while search keeps focus',async({fixture:{page}})=>{
  const button=buttons(page);
  await create(page);
  await button('Commands').click();
  const commands=page.getByRole('searchbox',{name:'Find commands'});
  await commands.press('ArrowDown');
  await expect(commands).toBeFocused();
  expect((await contrasts(page.getByRole('option',{selected:true}))).outline).toBeGreaterThanOrEqual(3);
  await commands.press('Escape');
  await button('Edit').click();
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
  await button('Edit').click();
  await page.getByLabel('Entity name',{exact:true}).fill('Alex updated');
  const search=page.getByRole('searchbox',{name:'Search entities'});
  await expect(search).toBeVisible();
  // Move focus within the same task so even a fast local host must respond later.
  await button('Save').evaluate(el=>{
    (el as HTMLButtonElement).click();
    document.querySelector<HTMLInputElement>('.ls-search input')!.focus();
  });
  await expect(search).toBeFocused();
  await expect(page.getByRole('heading',{name:'Alex updated',exact:true})).toBeVisible();
  await expect(search).toBeFocused();
});
