import {test,expect,openRow,shown,readSaved} from './session';
import type {Page} from 'playwright/test';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
const {parseDoc}=require('../../core/v2/document.cjs');

// A ready set joins a project that already has its own records.
async function open(page:Page){
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('ready set');
  await page.getByRole('option',{name:'Add a ready set'}).click();
  return page.getByRole('dialog',{name:'Ready sets'});
}
const pages=(page:Page)=>page.getByRole('navigation',{name:'Project structure'});

test('a company joins a game, works at once and leaves with one undo',async({example})=>{
  const {page,root,markdownFiles}=await example('emberfall');
  const before=await markdownFiles(),manifest=await readFile(join(root,'project.md'),'utf8');
  let dialog=await open(page);
  await dialog.getByRole('radio',{name:'Small company'}).click();
  await expect(dialog.getByRole('status')).toContainText(/Adds \d+ categories.*records.*pages/);
  await expect(dialog.getByRole('status')).toContainText('Staffing table');
  await page.keyboard.press('Escape');
  expect(await markdownFiles()).toEqual(before);

  dialog=await open(page);
  await dialog.getByRole('radio',{name:'Small company'}).click();
  await dialog.getByRole('button',{name:'Add to the project'}).click();
  // About eighty documents are written in one step.
  await expect(dialog).toBeHidden({timeout:60000});
  await openRow(page,'Money');
  await expect(page.getByRole('row',{name:/Invoice 105/})).toBeVisible();
  await shown(page,'World map');
  await expect(page.locator('body')).not.toContainText('[object');

  dialog=await open(page);
  await expect(dialog.getByRole('radio',{name:/Small company/})).toContainText('Added');
  await dialog.getByRole('radio',{name:/Small company/}).click();
  await expect(dialog.getByRole('status')).toContainText('already in the project');
  await expect(dialog.getByRole('button',{name:'Add to the project'})).toBeDisabled();
  await page.keyboard.press('Escape');

  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(pages(page).getByRole('treeitem',{name:'Money',exact:true})).toHaveCount(0);
  expect(await markdownFiles()).toEqual(before);
  expect(await readFile(join(root,'project.md'),'utf8')).toBe(manifest);
});

test('an empty project offers the sets first, turns on what they need and checks numbers',async({fixture:{page,root}})=>{
  await page.getByRole('button',{name:'Add a ready set'}).click();
  const dialog=page.getByRole('dialog',{name:'Ready sets'});
  await dialog.getByRole('radio',{name:'Shop policies'}).click();
  const days=dialog.getByRole('textbox',{name:'EU return window in days'});
  await days.fill('two weeks');
  await expect(dialog.getByText('Enter a whole number.')).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Add to the project'})).toBeDisabled();
  await days.fill('21');
  await expect(dialog.getByRole('button',{name:'Add to the project'})).toBeEnabled();
  await dialog.getByRole('radio',{name:'Game world'}).click();
  await expect(dialog.getByRole('status')).toContainText('Turns on: Processes, Skill trees');
  await dialog.getByRole('checkbox',{name:'Include the sample records'}).uncheck();
  await expect(dialog.getByRole('status')).not.toContainText('records');
  await dialog.getByRole('button',{name:'Add to the project'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button',{name:/^Category:? ?Characters|Characters/}).first()).toBeVisible();
  expect(parseDoc('project.md',await readSaved(join(root,'project.md'))).modules).toEqual(['scenarios','progression']);
});

test('the sets fit a phone',async({example})=>{
  const {page}=await example('market');
  await page.setViewportSize({width:375,height:760});
  await page.getByRole('button',{name:'Search and commands'}).click();
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('ready set');
  await page.getByRole('option',{name:'Add a ready set'}).click();
  const dialog=page.getByRole('dialog',{name:'Ready sets'});
  await expect(dialog.getByRole('status')).toContainText('Adds');
  await dialog.getByRole('button',{name:'Add to the project'}).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole('button',{name:'Add to the project'})).toBeInViewport({ratio:1});
  await page.screenshot({path:'dist/sets-phone.png'});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
