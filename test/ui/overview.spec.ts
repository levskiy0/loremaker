import {expect,readSaved,test} from './session';
import type {Page} from '@playwright/test';
import {join} from 'node:path';

const pages=(page:Page)=>page.getByRole('region',{name:'Pages'});
const fits=(page:Page)=>page.evaluate(()=>{const box=document.querySelector('.lp-page')!;return box.scrollWidth<=box.clientWidth&&document.documentElement.scrollWidth<=innerWidth});

test('the overview tells what the project is about and leads to everything in it',async({example})=>{
  const {page,root}=await example('emberfall');
  const home=()=>pages(page).getByRole('button',{name:'Overview',exact:true}).click();
  await home();
  await expect(page.getByRole('heading',{name:'Emberfall',level:1})).toBeVisible();
  const about=page.getByRole('textbox',{name:'About the project'});
  await expect(about).toContainText('a courier, a borrowed ship');
  // A process card says how big it is and opens the process.
  await page.getByRole('list',{name:'Quests'}).getByRole('button',{name:/The dark lighthouse.*[1-9]\d* steps/}).click();
  await expect(page.getByRole('button',{name:'Try it'})).toBeVisible();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(about).toBeVisible();
  await page.getByRole('region',{name:'Boards and plans'}).getByRole('button',{name:/World map/}).click();
  await expect(page.locator('.la-board')).toBeVisible();
  await home();
  await page.getByRole('region',{name:'Records',exact:true}).getByRole('button',{name:/^Characters/}).click();
  await expect(page.getByRole('button',{name:'Table',exact:true})).toHaveAttribute('aria-pressed','true');
  // The text is written where it is read, and lands in the project file.
  await home();
  await about.click();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.type(' Welcome aboard.');
  await page.getByRole('heading',{name:'Boards and plans'}).click();
  const saved=async()=>(await readSaved(join(root,'project.md'))).toString();
  await expect.poll(saved).toContain('Welcome aboard.');
  expect(await saved()).toContain('progression');
});
test('processes and skill trees have one shared page each, single ones stay in the tree',async({example})=>{
  const {page}=await example('emberfall');
  for(const [name,items,create] of [['Quests',['The dark lighthouse','Into the Quiet Deep'],'New process'],['Upgrade trees',['Ash’s skills','Kestrel upgrades','Lantern constellation'],'New skill tree']] as const){
    await pages(page).getByRole('button',{name,exact:true}).click();
    await expect(pages(page).getByRole('listitem').filter({hasText:name})).toHaveAttribute('aria-current','page');
    await expect(page.getByRole('heading',{name,level:1})).toBeVisible();
    await expect(page.getByRole('list',{name}).getByRole('listitem')).toHaveCount(items.length);
    for(const item of items){
      await expect(page.getByRole('list',{name}).getByRole('button',{name:new RegExp('^'+item)})).toBeVisible();
      await expect(pages(page).getByRole('button',{name:item,exact:true})).toHaveCount(0);
    }
    await expect(page.getByRole('button',{name:create})).toBeVisible();
  }
  await page.getByRole('button',{name:'New skill tree'}).click();
  await expect(page.getByRole('heading',{name:'New skill tree',level:1})).toBeVisible();
  await pages(page).getByRole('button',{name:'Upgrade trees',exact:true}).click();
  await expect(page.getByRole('list',{name:'Upgrade trees'}).getByRole('listitem')).toHaveCount(4);
});
test('a project without processes has no empty lines for them, and the overview fits a phone',async({example})=>{
  const {page}=await example('market');
  await expect(pages(page).getByRole('button',{name:'Schema',exact:true})).toBeVisible();
  await pages(page).getByRole('button',{name:'Overview',exact:true}).click();
  await expect(page.getByRole('region',{name:'Records',exact:true}).getByRole('button',{name:/^Databases/})).toBeVisible();
  for(const name of ['Processes','Skill trees'])await expect(page.getByRole('button',{name,exact:true})).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>fits(page)).toBe(true);
  for(const card of await page.locator('.lo-card').all())expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
// The plain reload, without the step to the graph that the other tests take.
const reopen=async(page:Page)=>{await Object.getPrototypeOf(page).reload.call(page);await page.locator('.ls-modes').waitFor()};
const mode=(page:Page,name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true});
test('a project opens on its overview, and the graph is one click and one step back away',async({example})=>{
  const {page}=await example('emberfall');
  await reopen(page);
  await expect(page.getByRole('heading',{name:'Emberfall',level:1})).toBeVisible();
  await expect(pages(page).getByRole('listitem').filter({hasText:'Overview'})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('button',{name:'Back',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Create category'})).toHaveCount(0);
  await mode(page,'Graph').click();
  await expect(page.locator('.la-node').first()).toBeVisible();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Emberfall',level:1})).toBeVisible();
  // A record picked beside the overview opens in its panel.
  await page.getByRole('treeitem',{name:'Port Ember',exact:true}).click();
  await expect(page.locator('.li-inspector').getByRole('heading',{name:'Port Ember',level:2})).toBeVisible();
});
test('an empty project says on its overview how to begin',async({fixture:{page}})=>{
  await reopen(page);
  await expect(page.getByRole('heading',{name:'Untitled project',level:1})).toBeVisible();
  await expect(page.getByRole('heading',{name:'No entities yet'})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'dist/empty-phone.png'});
  await expect.poll(()=>fits(page)).toBe(true);
  await page.setViewportSize({width:1440,height:900});
  await page.screenshot({path:'dist/empty.png'});
  await page.getByRole('button',{name:'Add a ready set'}).click();
  await expect(page.getByRole('dialog',{name:'Ready sets'})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Create category'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
