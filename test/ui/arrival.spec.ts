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
// Every question has its answer, and no new one followed it. The channel of events stays open all the time.
function quiet(page:Page){
  const open=new Set<unknown>();
  let last=Date.now();
  page.on('request',request=>{if(/api\/v2\/query/.test(request.url())){open.add(request);last=Date.now()}});
  for(const end of ['requestfinished','requestfailed'] as const)page.on(end as 'requestfinished',request=>{if(open.delete(request))last=Date.now()});
  return ()=>expect.poll(()=>!open.size&&Date.now()-last>300,{timeout:20_000}).toBe(true);
}
const arrived=(page:Page)=>expect(page.locator('.la-arriving')).toHaveCount(0);

test('a page appears whole, shows its outline when it is slow, and comes back without a question',async({example},info)=>{
  // The desktop app asks without the network, so there is nothing to slow down or count.
  test.skip(info.project.name==='electron');
  const {page}=await example('ferry'),rest=quiet(page);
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
  await rest();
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

test('a node says its name before any answer, and resting the pointer on it has already asked the rest',async({example},info)=>{
  // The desktop app asks without the network, so there is nothing to slow down or count.
  test.skip(info.project.name==='electron');
  const {page}=await example('ferry'),rest=quiet(page);
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Graph',exact:true}).click();
  await expect(page.locator('[data-layout=settled]').first()).toBeVisible();
  await arrived(page);
  await rest();
  // Two nodes in plain sight. An open table can lie over its neighbors.
  const [near,far]=await page.locator('.la-node[aria-pressed=false]:not([data-children=rows])').evaluateAll(nodes=>nodes.filter(node=>{
    const box=node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  }).map(node=>({id:(node as HTMLElement).dataset.entity!,name:node.getAttribute('aria-label')!})));
  const node=(id:string)=>page.locator('.la-node[data-entity="'+id+'"]').first();
  let wait=700,asked:string[]=[];
  await page.route(/api\/v2\/query/,async route=>{
    asked.push(route.request().postData()??'');
    await new Promise(done=>setTimeout(done,wait));
    await route.continue().catch(()=>{});
  });
  // A click without a pointer, as a key makes it, has nothing read ahead.
  const started=await page.evaluate(()=>performance.now());
  await node(near.id).evaluate((target:HTMLElement)=>target.click());
  await expect(page.locator('.la-inspector .la-head .li-known')).toHaveText(near.name);
  expect(await page.evaluate(()=>performance.now())-started).toBeLessThan(wait);
  await arrived(page);
  // What it is made of, then the names it speaks of: never one question after another.
  expect(await page.evaluate(()=>performance.now())-started).toBeLessThan(wait*4);
  wait=0;
  await rest();
  asked=[];
  // The panel covers a part of the board. The camera keeps every node clear of it.
  await expect(page.locator('[data-layout=settled]').first()).toBeVisible();
  await node(far.id).hover();
  await expect.poll(()=>asked.some(body=>body.includes('"get"')&&body.includes(far.id))).toBe(true);
  await rest();
  asked=[];
  await node(far.id).click();
  await expect(page.locator('.la-inspector').getByRole('textbox',{name:'Entity name'})).toHaveText(far.name);
  await arrived(page);
  expect(asked.filter(body=>/"type":"(get|section|drawings)"/.test(body))).toEqual([]);
});

test('the tree of records appears at once, with every open branch in it',async({example})=>{
  const {page}=await example('ferry');
  await page.addInitScript(()=>{
    const state=window as unknown as {rows:number[]};
    state.rows=[];
    const look=()=>{
      const count=[...document.querySelectorAll('.lb-tree [role=treeitem]')].filter(row=>row.checkVisibility({opacityProperty:true,visibilityProperty:true})).length;
      if(count&&count!==state.rows.at(-1))state.rows.push(count);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.reload();
  await expect(page.locator('.lb-tree [role=treeitem]').first()).toBeVisible();
  await arrived(page);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(()=>(window as unknown as {rows:number[]}).rows)).toHaveLength(1);
});
