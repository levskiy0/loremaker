import {expect,test} from './session';
import type {Page} from '@playwright/test';

// The darkened page beside a window, far from the window itself.
const beside=(page:Page,x=12,y=420)=>page.mouse.click(x,y);
const command=async(page:Page,name:string)=>{
  await page.getByRole('button',{name:'Search and commands'}).click();
  await page.getByRole('combobox',{name:'Search records and commands'}).fill(name);
  await page.getByRole('option',{name,exact:true}).first().click();
};
const open=(page:Page)=>page.locator('dialog[open]');

test('a click beside a window closes it like Escape does',async({example})=>{
  const {page}=await example('ferry');
  await page.getByRole('button',{name:'Workspace',exact:true}).click();
  await expect(open(page)).toHaveAccessibleName('Workspace');
  // Inside of it nothing closes, and neither does a press that began inside.
  const box=(await open(page).boundingBox())!;
  await page.mouse.click(box.x+box.width/2,box.y+box.height-60);
  await page.mouse.move(box.x+60,box.y+300);await page.mouse.down();await page.mouse.move(20,420,{steps:4});await page.mouse.up();
  await expect(open(page)).toHaveCount(1);
  await beside(page);
  await expect(open(page)).toHaveCount(0);
  // The search is a window too, and a search is nothing to lose.
  await page.getByRole('button',{name:'Search and commands'}).click();
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('book');
  await beside(page);
  await expect(open(page)).toHaveCount(0);
});

test('words that were typed in a window are never lost to a stray click',async({example})=>{
  const {page}=await example('ferry');
  await command(page,'Rename project');
  const name=page.getByRole('textbox',{name:'Project name'});
  await beside(page);
  await expect(open(page)).toHaveCount(0);
  await command(page,'Rename project');
  await name.fill('Night ferry');
  await beside(page);
  const ask=page.getByRole('dialog',{name:'Discard changes?'});
  await expect(ask).toBeVisible();
  // Beside the question means: keep them.
  await beside(page);
  await expect(ask).toHaveCount(0);
  await expect(name).toHaveValue('Night ferry');
  await beside(page);
  await ask.getByRole('button',{name:'Discard'}).click();
  await expect(open(page)).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Rename project'})).toContainText('Ferry Booking');
  // A form that asks by itself asks once.
  await command(page,'Create category');
  await page.getByRole('textbox',{name:/^(Category )?name/i}).first().fill('Harbours');
  await beside(page);
  await expect(ask).toHaveCount(1);
  await ask.getByRole('button',{name:'Discard'}).click();
  await expect(open(page)).toHaveCount(0);
});

test('on a phone the darkened page above a window closes it as well',async({example})=>{
  const {page}=await example('ferry');
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Search and commands'}).click();
  await expect(open(page)).toHaveCount(1);
  const box=(await open(page).boundingBox())!;
  if(box.y>20)await page.mouse.click(195,box.y/2);else await page.mouse.click(195,(box.y+box.height+844)/2);
  await expect(open(page)).toHaveCount(0);
});
