import {test,expect,find,stored} from './session';
import {readdir} from 'node:fs/promises';

test('a star singles a record out everywhere it is seen and changes nothing else',async({example})=>{
  const {page,root}=await example('sea-of-glass');
  await find(page,'Мара Вей');
  const panel=page.locator('.li-inspector');
  const entity=await page.locator('.la-node[data-focus]').getAttribute('data-entity');
  const file=(await readdir(root,{recursive:true})).find(name=>name.endsWith('/'+entity+'.md'))!;
  const id={kind:'entity',id:entity!,category:file.split('/')[1]};
  const before=await stored(root,id);
  await panel.getByRole('button',{name:'Mark',exact:true}).click();
  await page.getByRole('group',{name:'Marks'}).getByRole('button',{name:'Skull'}).click();
  await expect.poll(async()=>(await stored(root,id)).mark).toBe('skull');
  expect(await stored(root,id)).toEqual({...before,mark:'skull'});
  const node=page.locator('.la-node[data-entity="'+id.id+'"]');
  await expect(node.getByRole('img',{name:'Mark: Skull'})).toBeVisible();
  await expect(panel.locator('.li-picture').getByRole('img',{name:'Mark: Skull'})).toBeVisible();
  // The sign sits on the corner of the picture and does not hide the name.
  const sign=(await node.locator('.li-mark').boundingBox())!,box=(await node.boundingBox())!;
  expect(sign.x+sign.width/2).toBeGreaterThan(box.x+box.width*.6);
  expect(sign.y+sign.height/2).toBeLessThan(box.y+box.height*.4);
  expect(sign.width).toBeLessThan(box.width/2);
  // Any other icon of the set works as well.
  await panel.getByRole('button',{name:'Mark',exact:true}).click();
  await page.getByRole('button',{name:'More icons'}).click();
  await page.getByRole('searchbox',{name:'Search icons'}).fill('trophy');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await stored(root,id)).mark).toBe('trophy');
  await panel.getByRole('button',{name:'Mark',exact:true}).click();
  await page.getByRole('button',{name:'Remove',exact:true}).click();
  await expect.poll(async()=>stored(root,id)).toEqual(before);
  await expect(page.locator('.li-mark')).toHaveCount(0);
});
