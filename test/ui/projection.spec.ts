import {test,expect,openSchema} from './session';
import {join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

async function seed(root:string,docs:Record<string,unknown>[]){
  for(const doc of docs){
    const path=join(root,pathFor(doc));
    await mkdir(join(path,'..'),{recursive:true});
    await writeFile(path,formatDoc({lore:2,body:'Keep this article. Ω',...doc}));
  }
}

test('node symbols stay centered inside the mask at both widths',async({fixture:{page,root}})=>{
  await seed(root,[{kind:'category',id:'tools',name:'Tools',shape:'hexagon'},
      {kind:'entity',id:'api',category:'tools',name:'Booking API',symbol:'docker'}]);
  const node=page.getByRole('button',{name:'Booking API',exact:true});
  await expect(node.locator('use')).toHaveAttribute('href','#i-docker');
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:860});
    // Read both boxes at once. The board keeps the node in frame after a resize.
    const [mask,symbol]=await node.evaluate(el=>['.la-frame','svg.icon'].map(s=>el.querySelector(s)!.getBoundingClientRect().toJSON()));
    expect(symbol.height).toBeGreaterThan(16);
    expect(symbol.height).toBeLessThan(mask.height);
    expect(Math.abs(symbol.y+symbol.height/2-mask.y-mask.height/2)).toBeLessThan(2);
    expect(Math.abs(symbol.x+symbol.width/2-mask.x-mask.width/2)).toBeLessThan(2);
  }
});

test('a view rule and placement override survive reopen without changing the source',async({fixture:{page,root}})=>{
  const project=join(root,'project.md');
  const initial={...parseDoc('project.md',await readFile(project)),body:'Keep this article. 你好',annotation:'Keep me'};
  await writeFile(project,formatDoc(initial));
  await seed(root,[{kind:'category',id:'tools',name:'Tools',renderer:'frame'},
      {kind:'entity',id:'api',category:'tools',name:'Booking API'},
      {kind:'entity',id:'other',category:'tools',name:'Second tool'}]);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const choose=async(label:string,name:string)=>{
    await page.getByRole('combobox',{name:label,exact:true}).click();
    await page.getByRole('option',{name,exact:true}).click();
  };
  const entity=join(root,'categories/tools/objects/api.md');
  const before=await readFile(entity);
  const node=button('Booking API');
  await expect(node).toHaveAttribute('data-renderer','frame');
  await node.click();
  await button('Graph appearance').click();
  await page.getByRole('radio',{name:'View rule'}).check();
  await choose('Renderer','Table');
  await expect(page.getByRole('group',{name:'Preview'})).toContainText('Table');
  await expect(node).toHaveAttribute('data-renderer','frame');
  expect(parseDoc('project.md',await readFile(project))).toEqual(initial);
  await button('Save').click();
  await expect(node).toHaveAttribute('data-renderer','table');
  await expect(button('Second tool')).toHaveAttribute('data-renderer','table');
  await button('Graph appearance').click();
  await choose('Renderer','Card');
  await choose('Zoom detail','Compact');
  await page.getByRole('switch',{name:'Fixed position'}).check();
  await page.getByLabel('X',{exact:true}).fill('72');
  await page.getByLabel('Y',{exact:true}).fill('-20');
  await button('Save').click();
  await expect(node).toHaveAttribute('data-renderer','card');
  await page.reload();
  await expect(node).toHaveAttribute('data-renderer','card');
  await expect(node).toHaveCSS('left','72px');
  await expect(button('Second tool')).toHaveAttribute('data-renderer','table');
  await node.click();
  await expect(page.getByRole('heading',{name:'Booking API'})).toBeVisible();
  await button('Graph appearance').click();
  await button('Reset placement').click();
  await expect(node).toHaveAttribute('data-renderer','card');
  await button('Save').click();
  await expect(node).toHaveAttribute('data-renderer','table');
  const updated=parseDoc('project.md',await readFile(project));
  expect(updated).toMatchObject({...initial,graph:{view:{rules:[{category:'tools',renderer:'table'}]},placements:[]}});
  expect(await readFile(entity)).toEqual(before);
  await button('Graph appearance').click();
  await page.getByRole('radio',{name:'View rule'}).check();
  await button('Reset view rule').click();
  await button('Save').click();
  await expect(node).toHaveAttribute('data-renderer','frame');
  await expect(button('Second tool')).toHaveAttribute('data-renderer','frame');
});

test('category fallback is inherited, replaceable and reset without changing a placement',async({fixture:{page,root}})=>{
  await seed(root,[{kind:'category',id:'tools',name:'Tools',renderer:'table',shape:'square'},
      {kind:'category',id:'kits',name:'Kits',renderer:'missing-v3',parent:'tools'},
      {kind:'entity',id:'kit',category:'kits',name:'Blue kit'}]);
  const before=await readFile(join(root,'project.md'));
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const node=button('Blue kit');
  await expect(node).toHaveAttribute('data-shape','square');
  await expect(node).toHaveAttribute('data-renderer','circle');
  await node.click();
  await expect(page.getByRole('complementary')).toContainText(/renderer is unavailable/i);
  await page.setViewportSize({width:390,height:760});
  await button('Graph appearance').click();
  const dialog=page.getByRole('dialog',{name:'Graph appearance'});
  const preview=page.getByRole('group',{name:'Preview'});
  await expect(preview).toContainText(/renderer is unavailable/i);
  await page.getByRole('combobox',{name:'Renderer'}).press('Enter');
  await page.keyboard.type('frame');
  await page.keyboard.press('Enter');
  await expect(preview).toContainText('Frame');
  expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await button('Discard').click();
  await page.setViewportSize({width:1440,height:900});
  await expect(node).toHaveAttribute('data-renderer','circle');
  await openSchema(page);
  await button('Kits').click();
  await button('Reset category').click();
  await expect(preview).toContainText('Table');
  await button('Review changes').click();
  await button('Confirm changes').click();
  await expect(node).toHaveAttribute('data-renderer','table');
  expect(await readFile(join(root,'project.md'))).toEqual(before);
});

test('an external revision pauses the staged appearance and preserves coordinates',async({fixture:{page,root,host}})=>{
  if(host==='browser'){
    await page.addInitScript(()=>{
      const send=window.fetch;
      let resume:Promise<void>|undefined;
      window.fetch=async(url,init)=>{
        if(url!=='/api/v2/events')return send(url,init);
        if(resume)await resume;
        const stop=new AbortController();
        window.addEventListener('disconnect',()=>{
          resume=new Promise(resolve=>window.addEventListener('resume',()=>resolve(),{once:true}));
          stop.abort();
        },{once:true});
        return send(url,{...init,signal:AbortSignal.any([stop.signal,init!.signal!])});
      };
    });
    await page.reload();
  }
  await seed(root,[{kind:'category',id:'tools',name:'Tools'},
      {kind:'entity',id:'blue',category:'tools',name:'Blue lamp'}]);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Blue lamp').click();
  await button('Graph appearance').click();
  await page.getByRole('combobox',{name:'Renderer'}).click();
  await page.getByRole('option',{name:'Table',exact:true}).click();
  await page.getByRole('switch',{name:'Fixed position'}).check();
  const x=page.getByLabel('X',{exact:true});
  await x.fill('-17.25');
  if(host==='browser'){
    await page.evaluate(()=>window.dispatchEvent(new Event('disconnect')));
    await expect(button('Retry')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(x).toHaveCount(0);
    await button('Search and commands').click();
    await page.getByRole('option',{name:'UI kit'}).click();
    const back=page.getByRole('link',{name:'Back to project'});
    await expect(back).toBeVisible();
    await page.evaluate(()=>window.dispatchEvent(new Event('resume')));
    await back.click();
    await expect(button('Retry')).toHaveCount(0,{timeout:8000});
    await expect(x).toHaveValue('-17.25');
  }
  await expect(button('Save')).toBeEnabled();
  const project=join(root,'project.md');
  const next=formatDoc({...parseDoc('project.md',await readFile(project)),name:'Renamed externally'});
  await writeFile(project,next);
  await expect(button('Rename project')).toContainText('Renamed externally');
  await expect(x).toHaveValue('-17.25');
  await expect(page.getByRole('group',{name:'Preview'})).toContainText('Table');
  await expect(button('Save')).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('project changed');
  await button('Cancel').click();
  await button('Discard').click();
  expect(await readFile(project)).toEqual(next);
});

test('deletion removes only matching defaults, atomically, after confirmation',async({fixture:{page,root}})=>{
  const project=join(root,'project.md');
  const initial=parseDoc('project.md',await readFile(project));
  const kept={id:'keep',ref:{project:initial.id,id:'parent'},renderer:'table'};
  const removed={id:'discard',ref:{project:initial.id,id:'leaf'},renderer:'card'};
  const view={mode:'graph',layout:'force',rules:[{category:'tools',children:'rows'}]};
  const doc={...initial,graph:{view,placements:[kept,removed]},body:'Keep my article.',note:'✓'};
  await seed(root,[{kind:'category',id:'tools',name:'Tools'},
      {kind:'entity',id:'parent',category:'tools',name:'Toolbox'},
      {kind:'entity',id:'leaf',category:'tools',name:'Saw',parent:'parent'}]);
  const original=formatDoc(doc);
  await writeFile(project,original);
  const child=join(root,'categories/tools/objects/leaf.md');
  const parent=join(root,'categories/tools/objects/parent.md');
  const beforeChild=await readFile(child);
  const beforeParent=await readFile(parent);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await expect(button('Toolbox')).toHaveAttribute('data-renderer','table');
  await button('Toolbox').click();
  await button('Delete').click();
  await button('Delete entity').click();
  await expect(page.locator('.lk-toast')).toHaveText(/Not deleted\. .*Records are still inside it\./);
  expect(await readFile(project)).toEqual(original);
  expect(await readFile(parent)).toEqual(beforeParent);
  await button('Saw').click();
  await button('Delete').click();
  await button('Cancel').click();
  expect(await readFile(project)).toEqual(original);
  expect(await readFile(child)).toEqual(beforeChild);
  const staleReads:string[]=[];
  page.on('response',response=>{
    if(response.status()===404&&response.url().endsWith('/api/v2/query'))staleReads.push(response.request().postData()??'');
  });
  await button('Delete').click();
  await button('Delete entity').click();
  await expect(page.getByText('Entity deleted')).toBeVisible();
  await expect(button('Saw')).toHaveCount(0);
  await expect(button('Toolbox')).toHaveAttribute('data-renderer','table');
  expect(parseDoc('project.md',await readFile(project))).toEqual({...doc,graph:{view,placements:[kept]}});
  expect(await readFile(parent)).toEqual(beforeParent);
  await expect(readFile(child)).rejects.toMatchObject({code:'ENOENT'});
  expect(staleReads).toEqual([]);
});

test('duplicate placements have individual geometry, selection and reset while sharing entity data',async({fixture:{page,root}})=>{
  await seed(root,[{kind:'category',id:'tools',name:'Tools'},
    {kind:'entity',id:'lamp',category:'tools',name:'Blue lamp'}]);
  const source=join(root,'categories/tools/objects/lamp.md');
  const bytes=await readFile(source);
  const project=join(root,'project.md');
  const doc=parseDoc('project.md',await readFile(project));
  const ref={project:doc.id,id:'lamp'};
  const first={id:'left',ref,renderer:'icon',x:-250,y:-90};
  const second={id:'right',ref,renderer:'table',x:230,y:50};
  const graph={view:{mode:'graph',layout:'manual'},placements:[first,second]};
  await writeFile(project,formatDoc({...doc,graph}));
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const nodes=button('Blue lamp');
  const left=nodes.first(),right=nodes.last();
  await expect(nodes).toHaveCount(2);
  await expect(left).toHaveCSS('left','-250px');
  await expect(right).toHaveCSS('left','230px');
  await right.press('Enter');
  await expect(right).toHaveAttribute('aria-pressed','true');
  await expect(left).toHaveAttribute('aria-pressed','false');
  await expect(page.getByRole('heading',{name:'Blue lamp'})).toBeVisible();
  await button('Graph appearance').click();
  await expect(page.getByLabel('X',{exact:true})).toHaveValue('230');
  await page.getByRole('combobox',{name:'Renderer'}).click();
  await page.getByRole('option',{name:'Frame',exact:true}).click();
  await button('Save').click();
  await expect(right).toHaveAttribute('data-renderer','frame');
  await expect(left).toHaveAttribute('data-renderer','icon');
  expect(parseDoc('project.md',await readFile(project)).graph.placements).toEqual([first,{...second,renderer:'frame'}]);
  await button('Graph appearance').click();
  await button('Reset placement').click();
  await button('Save').click();
  await expect(right).toHaveAttribute('data-renderer','circle');
  await expect(nodes).toHaveCount(2);
  expect(parseDoc('project.md',await readFile(project)).graph.placements).toEqual([first,{id:'right',ref}]);
  await button('Close inspector').click();
  await expect(right).toBeFocused();
  const box=(await right.boundingBox())!;
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+50,box.y+box.height/2-65,{steps:5});
  await page.mouse.up();
  const moved=(await right.boundingBox())!;
  expect(moved.x-box.x).toBeCloseTo(50,0);
  await expect(left).toHaveCSS('left','-250px');
  await right.click();
  await button('Wiki').click();
  await button('Graph').click();
  await expect(nodes).toHaveCount(2);
  await expect(right).toHaveAttribute('aria-pressed','true');
  await expect(left).toHaveAttribute('aria-pressed','false');
  expect(await readFile(source)).toEqual(bytes);
});

test('a compact round preview omits the resting caption',async({fixture:{page,root}})=>{
  await seed(root,[{kind:'category',id:'tools',name:'Tools'},
    {kind:'entity',id:'lamp',category:'tools',name:'Lamp'}]);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Lamp').click();
  await button('Graph appearance').click();
  const caption=page.getByRole('group',{name:'Preview'}).locator('.la-caption');
  await expect(caption).toBeVisible();
  await page.getByRole('combobox',{name:'Zoom detail'}).click();
  await page.getByRole('option',{name:'Compact',exact:true}).click();
  await expect(caption).toBeHidden();
  await button('Reset placement').click();
  await expect(caption).toBeVisible();
});

test('deleting a derived node releases its own dragged point and preserves a colliding explicit placement',async({fixture:{page,root}})=>{
  const path=join(root,'project.md');
  const project=parseDoc('project.md',await readFile(path));
  const explicit={id:'d-'+project.id.length+'-'+project.id+'-lamp',ref:{project:project.id,id:'second'}};
  const lamp={kind:'entity',id:'lamp',category:'tools',name:'Lamp',order:0};
  await seed(root,[{kind:'category',id:'tools',name:'Tools'},lamp,
    {kind:'entity',id:'second',category:'tools',name:'Second',order:1}]);
  const updated=formatDoc({...project,graph:{view:{mode:'graph',layout:'manual'},placements:[explicit]}});
  await writeFile(path,updated);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const first=button('Lamp'),second=button('Second');
  await expect(second).toHaveAttribute('data-placement-key',JSON.stringify([project.id,explicit.id]));
  const drag=async(name:string)=>{
    const box=(await button(name).boundingBox())!;
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+60,y+35,{steps:4});
    await page.mouse.up();
  };
  await expect(first).toHaveCSS('left','0px');
  await drag('Lamp');
  await expect(first).toHaveCSS('left','60px');
  await drag('Second');
  const point=await second.evaluate(node=>node.style.left);
  await first.press('Enter');
  await button('Delete').click();
  await button('Delete entity').click();
  await expect(page.getByText('Entity deleted')).toBeVisible();
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCSS('left',point);
  expect(await readFile(path)).toEqual(updated);
  await seed(root,[lamp]);
  await expect(first).toHaveCSS('left','0px');
  await expect(second).toHaveCSS('left',point);
});
