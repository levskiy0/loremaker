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

test('a star is on every picture before the disk answers, and leaves them all when it cannot be saved',async({example},info)=>{
  // The desktop app saves without the network, so there is nothing to hold.
  test.skip(info.project.name==='electron');
  const {page,root}=await example('sea-of-glass');
  await find(page,'Мара Вей');
  const panel=page.locator('.li-inspector'),id=(await page.locator('.la-node[data-focus]').getAttribute('data-entity'))!;
  const file=(await readdir(root,{recursive:true})).find(name=>name.endsWith('/'+id+'.md'))!,doc={kind:'entity',id,category:file.split('/')[1]};
  const before=await stored(root,doc);
  const spots={node:page.locator('.la-node[data-entity="'+id+'"]').locator('.li-mark'),panel:panel.locator('.li-picture .li-mark'),tree:page.getByRole('navigation').locator('.li-mark')};
  await expect(spots.node).toHaveCount(0);
  const inTree=await page.getByRole('navigation').getByText('Мара Вей').count();
  let release=()=>{},commits=0;
  const hold=()=>{const gate=new Promise<void>(done=>{release=done});return page.route('**/api/v2/commit',async route=>{commits++;await gate;await route.continue()})};
  await hold();
  const choose=async(name:string)=>{
    await panel.getByRole('button',{name:'Mark',exact:true}).click();
    // Measured inside the page: from the press to the frame in which the graph shows it.
    return page.getByRole('group',{name:'Marks'}).getByRole('button',{name}).evaluate((button,{id,name})=>new Promise<number>(done=>{
      const start=performance.now();
      (button as HTMLElement).click();
      const look=()=>document.querySelector('.la-node[data-entity="'+id+'"] [aria-label="Mark: '+name+'"]')||performance.now()-start>5000?done(performance.now()-start):requestAnimationFrame(look);
      requestAnimationFrame(look);
    }),{id,name});
  };
  // Three frames on a quiet machine. The rest is room for a busy one: waiting for a file would take for ever here.
  expect(await choose('Star')).toBeLessThan(250);
  await expect(spots.panel).toHaveCount(1);
  await expect(spots.tree).toHaveCount(inTree);
  expect(await choose('Skull')).toBeLessThan(250);
  expect(await choose('Crown')).toBeLessThan(250);
  expect((await stored(root,doc)).mark).toBeUndefined();
  release();
  await expect.poll(async()=>(await stored(root,doc)).mark).toBe('crown');
  // The first one left at once, the two made meanwhile went together.
  expect(commits).toBeLessThanOrEqual(2);
  await expect(page.locator('.la-main')).not.toContainText('Not saved');
  await expect(spots.node.and(page.getByRole('img',{name:'Mark: Crown'}))).toBeVisible();
  await page.unroute('**/api/v2/commit');
  // A save that is refused takes the sign back and says so.
  await page.route('**/api/v2/commit',route=>route.fulfill({status:403,contentType:'application/json',body:'{"error":"FORBIDDEN"}'}));
  await panel.getByRole('button',{name:'Mark',exact:true}).click();
  await page.getByRole('group',{name:'Marks'}).getByRole('button',{name:'Star'}).click();
  await expect(page.getByText(/Not saved/).first()).toBeVisible();
  await expect(spots.node.and(page.getByRole('img',{name:'Mark: Crown'}))).toBeVisible();
  expect((await stored(root,doc)).mark).toBe('crown');
  await page.unroute('**/api/v2/commit');
  // Taking it back shows at once as well.
  await hold();
  await page.locator('.la-main').press('ControlOrMeta+z');
  await expect(spots.node.and(page.getByRole('img',{name:'Mark: Skull'}))).toBeVisible();
  release();
  await expect.poll(async()=>(await stored(root,doc)).mark).toBe('skull');
  await page.unroute('**/api/v2/commit');
  // An edit is taken back before it is in the files, and never returns to the screen.
  await hold();
  await choose('Star');
  const back=page.getByRole('button',{name:'Undo last change',exact:true});
  await back.click();
  const sign=(name:string)=>spots.node.and(page.getByRole('img',{name:'Mark: '+name}));
  await expect(sign('Skull')).toBeVisible();
  await page.evaluate(()=>{
    const state=window as unknown as {stars:number};state.stars=0;
    const look=()=>{state.stars+=document.querySelectorAll('.la-node [aria-label="Mark: Star"]').length;requestAnimationFrame(look)};look();
  });
  release();
  await expect(back).toBeEnabled();
  await expect.poll(async()=>(await stored(root,doc)).mark).toBe('skull');
  await expect(sign('Skull')).toBeVisible();
  expect(await page.evaluate(()=>(window as unknown as {stars:number}).stars)).toBe(0);
  expect({...await stored(root,doc),mark:undefined}).toEqual({...before,mark:undefined});
});

test('the glow of the chosen node follows its shape',async({fixture:{page,root}})=>{
  const {formatDoc,pathFor}=require('../../core/v2/document.cjs'),{PNG}=require('pngjs'),{dirname,join}=require('node:path'),{mkdir,writeFile}=require('node:fs/promises');
  for(const [shape,corner] of [['hexagon',[.09,.14]],['diamond',[.2,.2]]] as const){
    for(const doc of [{lore:2,kind:'category',id:'places',name:'Places',color:'#f0b45a',shape,body:''},{lore:2,kind:'entity',id:'port',name:'Port',category:'places',body:''}]){
      const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc));
    }
    const node=page.locator('.la-node[data-focus][data-entity=port][data-shape='+shape+']');
    if(shape==='hexagon')await page.locator('.la-node[data-entity=port]').click();
    await expect(node).toBeVisible();
    await page.mouse.move(2,2);await page.waitForTimeout(900);
    const box=(await node.boundingBox())!,image=PNG.sync.read(await page.screenshot({scale:'css',animations:'disabled'}));
    const red=(x:number,y:number)=>{let sum=0;for(let i=-1;i<2;i++)for(let k=-1;k<2;k++)sum+=image.data[((Math.round(y)+k)*image.width+Math.round(x)+i)*4];return sum/9};
    const near=red(box.x+box.width*corner[0],box.y+box.height*corner[1]),far=red(box.x-90,box.y-60);
    // Beside a slanted edge, inside the square around the shape, it shines as well.
    expect(near-far,shape).toBeGreaterThan(6);
  }
});
