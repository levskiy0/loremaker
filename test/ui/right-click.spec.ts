import {expect,test} from './session';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import type {Page} from '@playwright/test';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

// The menu of the browser is not in the page. It opens when nobody refused the event.
async function browserMenus(page:Page){
  await page.evaluate(()=>{
    (window as any).leaked=[];
    window.addEventListener('contextmenu',event=>setTimeout(()=>{
      if(!event.defaultPrevented)(window as any).leaked.push((event.target as Element).tagName);
    }));
  });
  return async()=>{await page.waitForTimeout(20);return page.evaluate(()=>(window as any).leaked.splice(0))};
}

test('the right button opens commands of the project and never the menu of the browser',async({fixture})=>{
  const {page,root}=fixture;
  for(const doc of [{lore:2,kind:'category',id:'swords',name:'Swords',attributes:[{key:'mass',name:'Mass',type:'integer'}],body:''},
    {lore:2,kind:'entity',id:'sabre',name:'Sabre',category:'swords',body:'A long blade. See [the museum](https://example.com/sabre).'}]){
    const file=join(root,pathFor(doc));
    await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc));
  }
  const row=page.getByRole('treeitem',{name:'Sabre'}),menu=page.getByRole('menu');
  await expect(row).toBeVisible();
  const leaked=await browserMenus(page);
  // A row offers what its own button offers.
  await row.click({button:'right'});
  await expect(menu.getByRole('menuitem')).toHaveText(['Open in Wiki','Show on the graph','Open its drawing','Rename','Move to…','Delete']);
  await menu.getByRole('menuitem',{name:'Open in Wiki'}).click();
  await expect(page.getByRole('heading',{name:'Sabre',level:1}).or(page.getByRole('textbox',{name:'Name'})).first()).toBeVisible();
  // A link can be opened or copied.
  await page.getByRole('link',{name:'the museum'}).click({button:'right'});
  await expect(menu.getByRole('menuitem')).toHaveText(['Open link','Copy link']);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // An empty place offers what is common everywhere.
  await page.locator('.la-main').click({button:'right',position:{x:12,y:500}});
  await menu.getByRole('menuitem',{name:'Search and commands'}).click();
  await page.getByRole('dialog').click({button:'right',position:{x:20,y:8}});
  await page.keyboard.press('Escape');
  for(const view of ['Graph','Table']){
    await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:view}).click();
    await page.locator('.la-main').click({button:'right',position:{x:420,y:420}});
    await page.keyboard.press('Escape');
  }
  expect(await leaked()).toEqual([]);
  // A field keeps the system menu, or nobody could paste with the mouse.
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Graph'}).click();
  await page.getByRole('searchbox',{name:'Filter structure'}).click({button:'right'});
  expect(await leaked()).toEqual(['INPUT']);
  await expect(menu).toHaveCount(0);
});
