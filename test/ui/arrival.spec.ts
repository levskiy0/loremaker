import type {Page} from 'playwright/test';
import {expect,test} from './session';

// Counts the frames in which the open page looks different from the one before.
const watch=(page:Page)=>page.evaluate(()=>{
  const state=window as unknown as {looks:number};
  state.looks=0;
  let last='';
  const look=()=>{
    const main=document.querySelector('.la-main');
    const seen=[...main?.querySelectorAll('.la-main>*>*,tr,h1,.lo-card,.la-node')??[]].filter(item=>item.checkVisibility({opacityProperty:true,visibilityProperty:true}));
    const now=seen.map(item=>item.tagName+Math.round(item.getBoundingClientRect().y)).join();
    if(now!==last){last=now;state.looks++}
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
});
const looks=(page:Page)=>page.evaluate(()=>(window as unknown as {looks:number}).looks);
const arrived=(page:Page)=>expect(page.locator('.la-arriving')).toHaveCount(0);

test('a page appears whole, shows its outline when it is slow, and comes back without a question',async({example})=>{
  const {page}=await example('ferry');
  await arrived(page);
  const open=(name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true}).click();
  let wait=900;
  const asked:string[]=[];
  await page.route(/api\/v2\/query/,async route=>{
    asked.push(route.request().postData()??'');
    await new Promise(done=>setTimeout(done,wait));
    await route.continue().catch(()=>{});
  });
  await open('Table');
  await expect(page.locator('.la-bones').first()).toBeVisible();
  wait=0;
  await arrived(page);
  await expect(page.getByRole('treegrid')).toBeVisible();
  await open('Graph');
  await arrived(page);
  await expect(page.locator('.la-node').first()).toBeVisible();
  asked.length=0;
  await watch(page);
  await open('Table');
  await arrived(page);
  await expect(page.getByRole('treegrid')).toBeVisible();
  await page.waitForTimeout(600);
  expect(asked).toEqual([]);
  // The page before, the bare bar for a frame, the whole table.
  expect(await looks(page)).toBeLessThanOrEqual(4);
});
