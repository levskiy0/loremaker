import {test,expect,readSaved} from './session';
import type {Page} from 'playwright/test';
import {join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,unknown>;
async function seed(root:string,docs:Doc[]){
  await Promise.all(docs.map(async doc=>{
    const path=join(root,pathFor(doc));
    await mkdir(join(path,'..'),{recursive:true});
    await writeFile(path,formatDoc({lore:2,body:'Article',...doc}));
  }));
}
const manifest=async(root:string)=>parseDoc('project.md',await readSaved(join(root,'project.md')));
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const board=(page:Page)=>page.getByRole('region',{name:'Neighborhood'});
async function settled(page:Page){await expect(board(page)).toHaveAttribute('data-layout','settled',{timeout:15000})}
async function read(page:Page){
  return board(page).evaluate(node=>{
    const d=(node as HTMLElement).dataset;
    return {epoch:+d.epoch!,frameEpoch:+d.frameEpoch!,runs:+d.runs!,frames:+d.frames!,nodes:+d.nodes!,edges:+d.edges!,
      camera:(node.querySelector('.la-world') as HTMLElement).style.transform};
  });
}
async function center(page:Page,name:string){
  const box=(await button(page,name).boundingBox())!;
  return {x:box.x+box.width/2,y:box.y+box.height/2};
}
async function emptySpot(page:Page){
  return board(page).evaluate(node=>{
    const r=node.getBoundingClientRect();
    for(let y=r.top+90;y<r.bottom-110;y+=20)for(let x=r.left+110;x<r.right-160;x+=20){
      const hit=document.elementFromPoint(x,y);
      if(hit?.classList.contains('la-canvas'))return {x,y};
    }
    throw Error('No empty spot');
  });
}
// A small ring with a chain that the pointer can pull.
async function ring(root:string,weights:(i:number)=>number=()=>3){
  const project=(await manifest(root)).id;
  await seed(root,[{kind:'category',id:'items',name:'Items'},{kind:'relation',id:'meets',name:'Meets'}]);
  await seed(root,Array.from({length:8},(_,i)=>({kind:'entity',id:'n'+i,name:'Node '+i,category:'items',order:i,
    relations:i?[{id:'r'+i,type:'meets',target:{project,id:'n'+(i<5?0:i-4)},weight:weights(i)}]:[]})));
  return project;
}

test('drag then navigate during layout',async({fixture:{page,root}})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await ring(root);
  await expect(button(page,'Node 7')).toBeVisible();
  await settled(page);
  const start=await center(page,'Node 1'),near=await center(page,'Node 5');
  await page.mouse.move(start.x,start.y);
  await page.mouse.down();
  await page.mouse.move(start.x+150,start.y+110,{steps:12});
  await expect.poll(async()=>{const p=await center(page,'Node 5');return Math.hypot(p.x-near.x,p.y-near.y)}).toBeGreaterThan(8);
  await page.mouse.up();
  const dropped=await center(page,'Node 1');
  expect(Math.hypot(dropped.x-start.x-150,dropped.y-start.y-110)).toBeLessThan(3);

  // Panning moves the camera alone. The layout keeps its run counter.
  await settled(page);
  const before=await read(page);
  const spot=await emptySpot(page);
  await page.mouse.move(spot.x,spot.y);
  await page.mouse.down();
  await page.mouse.move(spot.x+40,spot.y+25,{steps:6});
  await page.mouse.up();
  await button(page,'Zoom in').click();
  const moved=await read(page);
  expect(moved.runs).toBe(before.runs);
  expect(moved.camera).not.toBe(before.camera);

  await button(page,'Node 0').click();
  await button(page,'Node 2').click();
  await button(page,'Node 3').click();
  await expect.poll(async()=>{const s=await read(page);return s.frameEpoch-s.epoch}).toBe(0);
  await expect(button(page,'Node 3')).toHaveAttribute('aria-pressed','true');
  // The path travelled so far stays visible but muted.
  await expect(button(page,'Node 2')).toHaveAttribute('data-trail','true');
  await expect(button(page,'Node 3')).not.toHaveAttribute('data-trail','true');
  // The board first brings the chosen node into view.
  let cameraBefore='';
  await expect.poll(async()=>{const old=cameraBefore;cameraBefore=(await read(page)).camera;return old===cameraBefore},{intervals:[200]}).toBe(true);
  await button(page,'Node 0').click();
  await button(page,'Zoom out').click();
  await button(page,'Zoom out').click();
  expect((await read(page)).camera).not.toBe(cameraBefore);
  await button(page,'Back').click();
  await expect(button(page,'Node 3')).toHaveAttribute('aria-pressed','true');
  // The view stays: nothing pulls it towards the chosen node a moment later.
  await page.waitForTimeout(400);
  expect((await read(page)).camera).toBe(cameraBefore);
  for(const line of await page.locator('.la-edges [data-edge-id]').all()){
    await expect(line.locator('line')).toHaveCount(1);
    await expect(line.locator('path')).toHaveCount(0);
  }
});

test('reduced motion applies one finished layout',async({fixture:{page,root}})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  // The desktop app opens its folder once. Do not interrupt that.
  await expect(button(page,'Create category')).toBeVisible();
  await page.reload();
  await ring(root);
  await expect(button(page,'Node 7')).toBeVisible();
  await settled(page);
  const {runs,frames}=await read(page);
  expect(frames).toBeLessThanOrEqual(runs);
  const last=await read(page);
  await button(page,'Node 1').click();
  await settled(page);
  const next=await read(page);
  expect(next.frames-last.frames).toBeLessThanOrEqual(next.runs-last.runs);
});

test('a right drag pans, a stationary right click opens actions for that node',async({fixture:{page,root}})=>{
  await ring(root);
  await expect(button(page,'Node 7')).toBeVisible();
  await settled(page);
  const before=await read(page);
  const spot=await emptySpot(page);
  await page.mouse.move(spot.x,spot.y);
  await page.mouse.down({button:'right'});
  await page.mouse.move(spot.x+60,spot.y+30,{steps:5});
  await page.mouse.up({button:'right'});
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect((await read(page)).camera).not.toBe(before.camera);
  await button(page,'Node 1').click();
  await button(page,'Node 4').click({button:'right'});
  await expect(page.getByRole('menuitem',{name:'Add child'})).toBeVisible();
  await page.getByRole('menuitem',{name:'Rename'}).click();
  await expect(page.getByLabel('Entity name',{exact:true})).toHaveText('Node 4');
});

test('Connect opens a relation draft between the two nodes and writes nothing',async({fixture:{page,root}})=>{
  await ring(root);
  await expect(button(page,'Node 7')).toBeVisible();
  await settled(page);
  const path=join(root,'categories/items/objects/n6.md');
  const bytes=await readFile(path);
  await button(page,'Connect').click();
  const a=await center(page,'Node 6'),b=await center(page,'Node 3');
  await page.mouse.move(a.x,a.y);
  await page.mouse.down();
  await page.mouse.move((a.x+b.x)/2,(a.y+b.y)/2,{steps:3});
  await expect(page.locator('.la-connect')).toBeVisible();
  await page.mouse.move(b.x,b.y,{steps:3});
  await page.mouse.up();
  await expect(page.locator('.li-inspector h2')).toHaveText('Node 6');
  await expect(page.getByRole('complementary')).toContainText('Node 3');
  expect(await readFile(path)).toEqual(bytes);
});

test('Pin position changes only the sheet and Unpin removes the override',async({fixture:{page,root}})=>{
  await ring(root);
  const node=button(page,'Node 2');
  await expect(node).toBeVisible();
  await settled(page);
  const path=join(root,'categories/items/objects/n2.md');
  const bytes=await readFile(path);
  const initial=await manifest(root);
  const from=await center(page,'Node 2');
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(from.x+45,from.y-35,{steps:5});
  await page.mouse.up();
  expect(await manifest(root)).toEqual(initial);
  await node.press('Shift+F10');
  await page.getByRole('menuitem',{name:'Pin position'}).click();
  await expect(node).toHaveAttribute('data-fixed','true');
  const saved=(await manifest(root)).graph.placements;
  expect(saved).toHaveLength(1);
  expect(saved[0].ref.id).toBe('n2');
  await page.reload();
  await expect(node).toHaveCSS('left',saved[0].x+'px');
  await node.press('Shift+F10');
  await page.getByRole('menuitem',{name:'Unpin position'}).click();
  await expect(node).not.toHaveAttribute('data-fixed','true');
  expect((await manifest(root)).graph.placements).toEqual([]);
  expect(await readFile(path)).toEqual(bytes);
});

test('a dense window stays bounded, paints on canvas and remains reachable by pointer, keyboard and list',async({fixture:{page,root}})=>{
  test.setTimeout(120000);
  const project=(await manifest(root)).id;
  await seed(root,[{kind:'relation',id:'meets',name:'Meets'},
    ...Array.from({length:30},(_,i)=>({kind:'category',id:'cat-'+i,name:'Group '+i}))]);
  await seed(root,Array.from({length:260},(_,i)=>({kind:'entity',id:'n'+i,name:'Node '+i,category:'cat-'+i%30,order:i,
    relations:[1,7,31,53].map(step=>({id:'r'+i+'-'+step,type:'meets',weight:step===31?1:3,target:{project,id:'n'+(i+step)%260}}))})));
  // Every record is there at once, with nothing to unfold and no pages to turn.
  await expect.poll(async()=>(await read(page)).nodes,{timeout:20000}).toBeGreaterThanOrEqual(260);
  await settled(page);
  // From afar the links between two areas are one thin line. Up close each is seen.
  const arcs=page.locator('.la-edges [data-bundle]'),seen=()=>arcs.first().evaluate(node=>Number(getComputedStyle(node).opacity));
  expect(await arcs.count()).toBeGreaterThan(20);
  expect(await arcs.count()).toBeLessThan((await read(page)).edges/2);
  expect(await arcs.evaluateAll(nodes=>Math.max(...nodes.map(node=>parseFloat(getComputedStyle(node).strokeWidth))))).toBeLessThanOrEqual(3);
  expect(await seen()).toBeGreaterThan(.2);
  for(let i=0;i<30&&await seen()>0;i++)await button(page,'Zoom in').click();
  expect(await seen()).toBe(0);
  await button(page,'Fit to screen').click();
  await expect.poll(seen).toBeGreaterThan(.2);
  await settled(page);
  expect(await page.locator('.la-node').count()).toBeLessThan(20);
  expect(await page.locator('.la-paint').evaluate(node=>{
    const c=node as HTMLCanvasElement;
    return c.getContext('2d')!.getImageData(0,0,c.width,c.height).data.some(Boolean);
  })).toBe(true);

  const canvas=page.locator('.la-canvas');
  await canvas.focus();
  await page.keyboard.press('ArrowRight');
  const active=page.locator('.la-node:focus');
  await expect(active).toHaveCount(1);
  const first=await active.getAttribute('data-entity');
  await page.keyboard.press('ArrowRight');
  await expect(active).not.toHaveAttribute('data-entity',first!);
  const name=(await active.getAttribute('aria-label'))!;
  const point=await center(page,name);
  await canvas.focus();
  await expect(button(page,name)).toHaveCount(0);
  await page.mouse.click(point.x,point.y);
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  await expect(button(page,name)).toHaveAttribute('aria-pressed','true');

  // A click on a folder leaves that group alone on the graph.
  const group=page.getByRole('navigation',{name:'Project structure'}).getByRole('treeitem',{name:'Group 4',exact:true});
  await group.scrollIntoViewIfNeeded();
  await group.locator('.lb-name').click();
  await expect.poll(async()=>(await read(page)).nodes).toBeLessThan(12);
});

const spots=(page:Page)=>board(page).locator('.la-node').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>
  [(node as HTMLElement).dataset.entity,[parseFloat((node as HTMLElement).style.left),parseFloat((node as HTMLElement).style.top)]])));
test('choosing a node moves no other node and glides instead of jumping',async({fixture:{page,root}})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await ring(root);
  await expect(button(page,'Node 7')).toBeVisible();
  await settled(page);
  const before=await spots(page),{runs}=await read(page);
  await board(page).evaluate(node=>{
    const world=node.querySelector<HTMLElement>('.la-world')!,seen:[number,number][]=[];
    Object.assign(window,{seen});
    // After the frame is painted: a new panel and the board settle within it.
    (function look(){requestAnimationFrame(()=>setTimeout(()=>{seen.push([world.querySelector('[data-entity=n6]')!.getBoundingClientRect().x,performance.now()]);look()}))})();
  });
  for(const name of ['Node 5','Node 0','Node 6'])await button(page,name).click();
  await expect(button(page,'Node 6')).toHaveAttribute('aria-pressed','true');
  await settled(page);
  expect(await spots(page)).toEqual(before);
  expect((await read(page)).runs).toBe(runs);
  // No single frame carries the picture further than an eye can follow. A frame
  // a busy machine shows late may carry it as far as the frames it stands for, up to three.
  const seen=await page.evaluate(()=>(window as unknown as {seen:[number,number][]}).seen);
  expect(Math.max(...seen.slice(1).map(([x,at],i)=>Math.abs(x-seen[i][0])/Math.min(3,Math.max(1,(at-seen[i][1])/20))))).toBeLessThan(60);
});
test('a chosen node on a full board keeps every other record on it',async({fixture:{page,root}})=>{
  const project=(await manifest(root)).id;
  await seed(root,[{kind:'category',id:'items',name:'Items'},{kind:'relation',id:'meets',name:'Meets'}]);
  await seed(root,Array.from({length:44},(_,i)=>({kind:'entity',id:'n'+i,name:'Node '+i,category:'items',order:i,
    relations:i&&i<9?[{id:'r'+i,type:'meets',target:{project,id:'n0'},weight:3}]:[]})));
  await expect.poll(async()=>(await read(page)).nodes).toBe(44);
  await settled(page);
  const before=await spots(page);
  await button(page,'Node 0').click();
  await expect(button(page,'Node 0')).toHaveAttribute('aria-pressed','true');
  await settled(page);
  expect((await read(page)).nodes).toBe(44);
  expect(await spots(page)).toEqual(before);
});
test('a drag that loses the pointer leaves the board where the hand left it, Escape takes it back',async({fixture:{page,root}})=>{
  await ring(root);
  await expect(button(page,'Node 7')).toBeVisible();
  await settled(page);
  const spot=await emptySpot(page),canvas=page.locator('.la-canvas');
  const pan=async()=>{await page.mouse.move(spot.x,spot.y);await page.mouse.down();await page.mouse.move(spot.x+60,spot.y+40,{steps:6})};
  for(const type of ['pointercancel','pointermove']){
    const start=(await read(page)).camera;
    await pan();
    const moved=(await read(page)).camera;
    expect(moved).not.toBe(start);
    // A move without a pressed button: the release happened over another window.
    await canvas.dispatchEvent(type,{pointerId:1,pointerType:'mouse',buttons:0,clientX:spot.x+60,clientY:spot.y+40,bubbles:true});
    expect((await read(page)).camera).toBe(moved);
    await page.mouse.up();
    expect((await read(page)).camera).toBe(moved);
  }
  const start=(await read(page)).camera;
  await pan();
  await page.keyboard.press('Escape');
  expect((await read(page)).camera).toBe(start);
  await page.mouse.up();
});
