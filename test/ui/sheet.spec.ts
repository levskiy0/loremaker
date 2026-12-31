import {expect,test} from './session';
import type {Page} from '@playwright/test';

// On a phone every panel is a sheet from below that moves with the finger.
async function finger(page:Page,from:[number,number],to:[number,number]){
  const cdp=await page.context().newCDPSession(page);
  const touch=(type:string,x?:number,y?:number)=>cdp.send('Input.dispatchTouchEvent',{type:type as 'touchStart',touchPoints:x===undefined?[]:[{x,y:y!}]});
  await touch('touchStart',...from);
  for(let i=1;i<=8;i++){await touch('touchMove',from[0]+(to[0]-from[0])*i/8,from[1]+(to[1]-from[1])*i/8);await page.waitForTimeout(16)}
  await page.waitForTimeout(120);
  await touch('touchEnd');
}
test('a panel on a phone is a sheet: it fits its text, grows, and is put away with a finger',async({example})=>{
  const {page}=await example('emberfall');
  await page.getByRole('treeitem',{name:'The dark lighthouse',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Try it'}).click();
  const sheet=page.getByRole('complementary',{name:'Try the process'}),box=async()=>(await sheet.boundingBox())!;
  // The app in a window lets it slide in first.
  await expect.poll(async()=>{const {y,height}=await box();return Math.round(y+height)}).toBe(844);
  const first=await box();
  expect(first.x).toBe(0);expect(first.width).toBe(390);
  // A short text does not open half a screen of nothing.
  expect(first.height).toBeLessThan(844*.45);
  // The heading of the page is one line, and every tool can be touched.
  const head=page.locator('.lp-head[data-floating]');
  expect((await head.boundingBox())!.height).toBeLessThanOrEqual(48);
  for(const button of await head.locator('.lp-tools button').all())expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(38);
  const main=(await page.locator('.la-main').boundingBox())!.height;
  await finger(page,[150,first.y+30],[150,200]);
  await expect.poll(async()=>Math.round((await box()).height)).toBe(Math.round(844*.92));
  // The drawing behind did not move.
  expect((await page.locator('.la-main').boundingBox())!.height).toBe(main);
  const tall=await box();
  await finger(page,[150,tall.y+30],[150,first.y+34]);
  await expect.poll(async()=>Math.round((await box()).height)).toBe(Math.round(first.height));
  // A short pull is not a wish to close.
  await finger(page,[150,first.y+30],[150,first.y+60]);
  await expect.poll(async()=>Math.round((await box()).y)).toBe(Math.round(first.y));
  await finger(page,[150,first.y+30],[150,830]);
  await expect(sheet).toHaveCount(0);
});

test('a sheet caught while it still slides back obeys the finger',async({example})=>{
  const {page}=await example('emberfall');
  await page.getByRole('treeitem',{name:'The dark lighthouse',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Try it'}).click();
  const sheet=page.getByRole('complementary',{name:'Try the process'}),box=async()=>(await sheet.boundingBox())!;
  await expect.poll(async()=>{const {y,height}=await box();return Math.round(y+height)}).toBe(844);
  const first=await box();
  // A slide lasts 220 ms and a pull 250, so it always ends under the finger.
  // It is pulled 20 pixels and touched 30 below its edge, so the finger never misses it.
  const pull=(by:number)=>finger(page,[150,first.y+30],[150,first.y+30+by]);
  // Caught and only touched: it still comes to rest as it was.
  await pull(20);await pull(2);
  await expect.poll(async()=>{const {y,height}=await box();return [Math.round(y),Math.round(height)]}).toEqual([Math.round(first.y),Math.round(first.height)]);
  await expect.poll(()=>sheet.evaluate(node=>[node,node.parentElement!].map(item=>item.style.height).join(''))).toBe('');
  await pull(20);await pull(844-first.y-40);
  await expect(sheet).toHaveCount(0);
});
