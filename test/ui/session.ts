import {test as base, expect, _electron, chromium, type ElectronApplication, type Locator,type Page} from 'playwright/test';
import {cp, mkdtemp, mkdir, readFile, readdir, rm, realpath} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';

const {importV1, initProject} = require('../../core/v2/import.cjs');
const {preview} = require('../../core/preview.cjs');

type Options = {workspace?:string[],host:'browser'|'electron', root:string, home?:boolean, profile?:string,cacheDir?:string,grant?:Record<string,unknown>};
export async function studio({host,root,home,profile,cacheDir,grant,workspace}:Options) {
  const sandbox = await mkdtemp(join(tmpdir(),'lore-ui-'));
  profile ??= join(sandbox,'profile');
  cacheDir ??= join(sandbox,'cache');
  await mkdir(profile,{recursive:true});
  const errors:string[] = [];
  let app:ElectronApplication|undefined;
  let page:Page;
  let shutdown:()=>Promise<void> = async()=>{};
  async function close(){
    try {await shutdown();}
    finally {await rm(sandbox,{recursive:true,force:true});}
    expect(errors).toEqual([]);
  }
  try {
    let origin:string|undefined;
    let authorization:string|undefined;
    if (host==='electron') {
      app=await _electron.launch({
        args:[resolve('test/ui/home-electron.cjs'),'--user-data-dir='+profile,...(home?[]:['--project',root])],
        env:{...process.env,LORE_TEST_PROFILE:profile,LORE_STATE_DIR:process.env.LORE_STATE_DIR??join(sandbox,'state')}
      });
      shutdown=async()=>{
        errors.push(...await app!.evaluate(()=>{
          (globalThis as any).discard=true;
          return (globalThis as any).unexpectedNetwork;
        }));
        await app!.close();
      };
      page=await app.firstWindow();
    } else {
      const server=await preview(root,0,grant,{cacheDir,workspace});
      shutdown=()=>server.close();
      const url=new URL(server.url);
      origin=url.origin;
      authorization='Bearer '+url.hash.slice(1);
      const browser=await chromium.launch({ignoreDefaultArgs:['--hide-scrollbars'],
        ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'})});
      shutdown=async()=>{await browser.close();await server.close();};
      page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
      await page.route('**/*',route=>{
        const request=route.request(), url=new URL(request.url());
        const auth=request.headers().authorization;
        if(url.origin!==origin || (url.pathname.startsWith('/api/')?auth!==authorization:auth!==undefined)) {
          errors.push('Unexpected destination or grant for '+url.pathname);
          return route.abort();
        }
        return route.continue();
      });
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(server.url);
    }
    if (host==='electron') page.on('pageerror',error=>errors.push(error.message));
    if(!home)await onGraph(page);
    return {page,app,root,host,profile,cacheDir,close,
      pick:(folder:string)=>app!.evaluate((_,value)=>{(globalThis as any).selection=value;},folder),
      markdownFiles:async()=> (await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md')).sort()
    };
  } catch(error) {await close();throw error;}
}

// A limit meant for a free machine, longer where the run says it is a busy one.
export const patient=(time:number)=>Math.max(time,Number(process.env.LORE_EXPECT)||(process.env.CI?20000:0));

// A project opens on its overview. Most tests are about records and begin on
// the graph, also after a reload. `overview.spec` looks at the first page itself.
export async function onGraph(page:Page){
  // The desktop starts on a page of the first format with a button of the same
  // name. Only the studio keeps its views in this strip.
  const open=()=>page.locator('.ls-modes').getByRole('button',{name:'Graph',exact:true}).click({timeout:patient(15000)});
  const reload=page.reload.bind(page);
  page.reload=async options=>{const response=await reload(options);await open();return response};
  await open();
}

type Studio=Awaited<ReturnType<typeof studio>>;
// Work on a disposable copy of a bundled example. Reopen reuses its folder.
export const test=base.extend<{fixture:Studio,example:(name:string)=>Promise<Studio>}>({
  example:async({},use,info)=>{
    const baseDir=await realpath(await mkdtemp(join(tmpdir(),'lore-example-')));
    const open:Studio[]=[];
    try{
      await use(async name=>{
        const root=join(baseDir,name);
        const source=resolve('examples',name);
        if(!existsSync(root)){
          // A version 1 example opens the way a person would bring it over.
          if((await readFile(join(source,'project.md'),'utf8')).startsWith('<!-- LORE 1'))await importV1(source,root);
          else await cp(source,root,{recursive:true});
        }
        const instance=await studio({host:info.project.name as Options['host'],root});
        open.push(instance);
        instance.page.setDefaultTimeout(patient(6000));
        await instance.page.locator('.ls-modes').waitFor();
        return instance;
      });
    }finally{
      for(const instance of open)await instance.close();
      await rm(baseDir,{recursive:true,force:true});
    }
  },
  fixture:async({},use,info)=>{
    const baseDir=await mkdtemp(join(tmpdir(),'lore-project-'));
    const previous=process.env.LORE_STATE_DIR;
    process.env.LORE_STATE_DIR=join(baseDir,'state');
    try {
      const root=join(await realpath(baseDir),'project');
      await initProject(root,'Untitled project');
      const instance=await studio({host:info.project.name as Options['host'],root});
      try {await use(instance);}
      finally {await instance.close();}
    } finally {
      if(previous===undefined) delete process.env.LORE_STATE_DIR;
      else process.env.LORE_STATE_DIR=previous;
      await rm(baseDir,{recursive:true,force:true});
    }
  }
});
// One section of the structure is open at a time.
export async function unfold(page:Page,section:string){
  const row=page.getByRole('navigation',{name:'Project structure'}).getByRole('treeitem',{name:section,exact:true,level:1});
  await expect(row).toBeVisible();
  if(await row.getAttribute('aria-expanded')!=='true')await row.locator('[data-flip]').click();
  await expect(row).toHaveAttribute('aria-expanded','true');
}
// A row of the structure, whichever section keeps it. Opens that section the way
// a person looks for it: one after another until the row is there.
export async function shown(page:Page,name:string){
  const tree=page.getByRole('navigation',{name:'Project structure'}),row=tree.getByRole('treeitem',{name,exact:true}).first();
  const closed=tree.locator('[role=treeitem][aria-level="1"][aria-expanded=false]');
  await tree.getByRole('treeitem').first().waitFor();
  await expect(async()=>{
    if(await row.isVisible())return;
    for(const section of await closed.evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label')!))){
      await unfold(page,section);
      if(await row.waitFor({timeout:700}).then(()=>true,()=>false))return;
      // A category made while the tree was already in use starts folded.
      const folded=tree.locator('[role=treeitem][aria-level="2"][aria-expanded=false]').first();
      if(await folded.isVisible()){await folded.locator('[data-flip]').click();if(await row.waitFor({timeout:700}).then(()=>true,()=>false))return}
    }
    throw Error('No section shows “'+name+'”.');
  }).toPass({timeout:20000});
  return row;
}
// A page and a category can share a name, then the section says which is meant.
export const openRow=async(page:Page,name:string,section?:string)=>{if(section)await unfold(page,section);await (await shown(page,name)).click()};
export async function find(page:Page,name:string){
  await page.getByRole('button',{name:'Search and commands'}).click();
  await page.getByRole('combobox',{name:'Search records and commands'}).fill(name);
  await page.getByRole('option').filter({has:page.getByText(name,{exact:true})}).first().click();
}
// Every record in one table, opened from the structure panel.
export async function openRecords(page:Page){
  await page.getByRole('button',{name:'Search and commands'}).click();
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('Knowledge base as a table');
  await page.getByRole('option',{name:'Knowledge base as a table'}).click();
}
// The name is edited where it is shown.
export async function rename(page:Page,name:string){
  await page.locator('.li-inspector h2 .ld-text').click();
  await page.getByLabel('Entity name',{exact:true}).fill(name);
  await page.keyboard.press('Enter');
  await expect(page.locator('.li-inspector').getByRole('heading',{name,exact:true,level:2})).toBeVisible();
}
export async function visit(page:Page,name:string,view?:'Graph'|'Wiki'|'Table'){
  await find(page,name);
  if(view==='Table')await openRecords(page);
  else if(view)await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:view,exact:true}).click();
  await expect(page.locator('.li-inspector').getByRole('heading',{name,exact:true,level:2})).toBeVisible();
}
export {expect};

// A commit swaps files, so for a moment one can be missing.
// A save swaps files, so for a blink there may be none at the path.
export async function readSaved(path:string){
  for(let left=200;;left--)try{return await readFile(path)}catch(error){if(!left||(error as {code?:string}).code!=='ENOENT')throw error;await new Promise(done=>setTimeout(done,25))}
}
export async function stored(root:string,doc:{id:string}):Promise<Record<string,any>>{
  const {parseDoc,pathFor}=require('../../core/v2/document.cjs'),file=pathFor(doc);
  for(let left=200;;left--)try{return parseDoc(file,await readFile(join(root,file)))}catch(error){if(!left)throw error;await new Promise(done=>setTimeout(done,25))}
}
// The list of every definition, opened from search.
export async function openSchema(page:Page){
  await page.getByRole('button',{name:'Search and commands'}).click();
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('Edit the schema');
  await page.getByRole('option',{name:'Edit the schema'}).click();
}
// Moves the mouse the way a hand does. One jump can end before the browser has
// asked the target whether it takes the drop.
export async function drag(page:Page,from:Locator,to:Locator){
  await from.scrollIntoViewIfNeeded();
  // Aim like a person: only once the page has stopped moving.
  for(let last='',left=40;left--;){
    const now=JSON.stringify([await from.boundingBox(),await to.boundingBox()]);
    if(now===last)break;
    last=now;await page.waitForTimeout(80);
  }
  const start=(await from.boundingBox())!,end=(await to.boundingBox())!;
  const middle=(box:typeof start)=>[box.x+box.width/2,box.y+box.height/2] as const,[x,y]=middle(start),[left,top]=middle(end);
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+8,y-8,{steps:3});
  await page.mouse.move(left,top,{steps:12});await page.mouse.move(left+3,top+3,{steps:3});
  await page.mouse.up();
}

// Saves what a button offers and returns the name it was offered under. The
// desktop asks where to put it, and the test answers for the person.
export async function savedFile({page,app}:Studio,click:()=>Promise<unknown>,target:string):Promise<string>{
  if(app){
    await app.evaluate(({session},path)=>{(globalThis as any).savedAs=undefined;session.defaultSession.once('will-download',(_,item)=>{item.setSavePath(path);item.once('done',()=>{(globalThis as any).savedAs=item.getFilename()})})},target);
    await click();
    await expect.poll(()=>app.evaluate(()=>(globalThis as any).savedAs)).toBeTruthy();
    return app.evaluate(()=>(globalThis as any).savedAs);
  }
  const [file]=await Promise.all([page.waitForEvent('download'),click()]);
  await file.saveAs(target);
  return file.suggestedFilename();
}

// A whole drag between two frames, as a busy machine hands it over. Nothing is drawn in between.
export const fling=(page:Page,from:{x:number,y:number},by:{x:number,y:number})=>page.evaluate(({from,by})=>{
  const target=document.elementFromPoint(from.x,from.y)!;
  const send=(type:string,part:number,buttons:number)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,composed:true,pointerId:1,pointerType:'mouse',isPrimary:true,
    button:type==='pointermove'?-1:0,buttons,clientX:from.x+by.x*part,clientY:from.y+by.y*part}));
  send('pointerdown',0,1);
  for(const part of [.3,.6,1])send('pointermove',part,1);
  send('pointerup',1,0);
},{from,by});
