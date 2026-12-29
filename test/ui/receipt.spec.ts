import {test,expect,chromium,_electron,type Page,type BrowserContext,type ElectronApplication} from 'playwright/test';
import {fork,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {dirname,join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
const {initProject}=require('../../core/v2/import.cjs');
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');
const {revisionFor}=require('../../core/v2/commit.cjs');
const {sha}=require('../../core/v2/recovery.cjs');

const category={kind:'category',id:'cast',name:'Cast',lore:2,body:''};
const entity={id:'alex',kind:'entity',name:'Alex',category:'cast',lore:2,body:'Keep this article.\n'};
const edited={...entity,name:'Alex Ω'};
const flags=['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run',
  '--no-default-browser-check','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'];
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
function markdown(root:string) {
  return Object.fromEntries(readdirSync(root,{recursive:true,encoding:'utf8'}).filter(p=>p.endsWith('.md')).sort()
    .map(p=>[p.split(sep).join('/'),sha(readFileSync(join(root,p)))]));
}
async function terminate(child:ChildProcess) {
  const exit=once(child,'exit');
  expect(child.kill('SIGKILL')).toBe(true);
  expect(await exit).toEqual([null,'SIGKILL']);
}

async function launch(host:string,folder:string,scenario:string,trace:string) {
  const root=join(folder,'project'), profile=join(folder,'profile'), entry=resolve('test/ui/receipt-host.cjs');
  mkdirSync(profile,{recursive:true});
  writeFileSync(trace,'');
  const env={...process.env,HOME:folder,LORE_STATE_DIR:join(folder,'state'),LORE_TEST_PROFILE:profile,
    LORE_RECEIPT_TRACE:trace,LORE_RECEIPT_CASE:scenario};
  let app:ElectronApplication|undefined,ctx:BrowserContext|undefined,server:ChildProcess|undefined;
  const errors:string[]=[];
  async function close(){
    if(app && app.process().signalCode===null && app.process().exitCode===null){
      await app.evaluate(()=>{(globalThis as any).discard=true});
      await app.close();
    }
    await ctx?.close();
    if(server?.connected) {
      const exit=once(server,'exit');
      server.send('close');
      await exit;
    }
  }
  try{
    let page:Page;
    if(host==='electron'){
      app=await _electron.launch({executablePath:require('electron'),env,
        args:[entry,'--user-data-dir='+profile,'--project',root,...flags]});
      expect(await app.evaluate(({app})=>[app.getPath('userData'),app.getPath('sessionData')])).toEqual([profile,profile]);
      page=await app.firstWindow();
    }else{
      server=fork(entry,[root],{env,execArgv:[]});
      const address=await Promise.race([once(server,'message').then(([url])=>new URL(url)),
        once(server,'exit').then(()=>{throw Error('Preview exited before startup')})]);
      expect(address.hostname).toBe('127.0.0.1');
      expect(Number(address.port)).toBeGreaterThan(0);
      expect(address.port).not.toBe('4242');
      ctx=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:true,env,args:flags,
        viewport:{width:1440,height:900},serviceWorkers:'block'});
      await ctx.route('**/*',route=>{
        const request=route.request(), target=new URL(request.url());
        if(target.origin!==address.origin || request.headers().authorization!==
            (target.pathname.startsWith('/api/')?'Bearer '+address.hash.slice(1):undefined)){
          errors.push('Unexpected destination or authorization');
          return route.abort();
        }
        return route.continue();
      });
      page=ctx.pages()[0]||await ctx.newPage();
      await page.goto(address.href);
    }
    page.on('pageerror',e=>errors.push(e.message));
    await expect(button(page,'Schema')).toBeEnabled({timeout:12000});
    const version=app?await app.evaluate(()=>process.versions.electron):ctx!.browser()!.version();
    const events=()=>readFileSync(trace,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
    async function verify(){
      if(app)expect(await app.evaluate(()=>(globalThis as any).unexpectedNetwork)).toEqual([]);
      expect(errors).toEqual([]);
    }
    async function expectDirty(dirty:boolean){
      if(app) {
        if(process.platform==='darwin')await expect.poll(()=>app!.evaluate(({BrowserWindow})=>
          BrowserWindow.getAllWindows()[0].isDocumentEdited())).toBe(dirty);
      } else {
        await expect.poll(()=>page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})))).toBe(dirty);
      }
    }
    async function crash(){
      await verify();
      if(app)await terminate(app.process());
      else {
        const cdp=await ctx!.newCDPSession(page);
        const crashed=page.waitForEvent('crash',{timeout:5000});
        void cdp.send('Page.crash').catch(()=>{});
        await crashed;
        await terminate(server!);
      }
    }
    return {page,version,events,crash,close,verify,expectDirty};
  }catch(e){await close();throw e}
}

for(const scenario of ['unsaved','approval','held','dropped','received']){
  test('v2 crash and reopen · '+scenario,async({},info)=>{
    test.setTimeout(50000);
    const folder=realpathSync(mkdtempSync(join(tmpdir(),'lore-receipt-')));
    const root=join(folder,'project'), previous=process.env.LORE_STATE_DIR;
    process.env.LORE_STATE_DIR=join(folder,'state');
    try{
      await initProject(root,'Isolated receipt check');
      for(const doc of [category,entity]){
        const file=join(root,pathFor(doc));
        mkdirSync(dirname(file),{recursive:true});
        writeFileSync(file,formatDoc(doc));
      }
      const before=markdown(root), base=revisionFor(Object.entries(before));
      const written=!['unsaved','approval'].includes(scenario);
      const expected=written?{...before,[pathFor(entity)]:sha(formatDoc(edited))}:before;
      const revision=revisionFor(Object.entries(expected));
      const first=await launch(info.project.name,folder,scenario,info.outputPath('first.jsonl'));
      try{
        const {page}=first;
        expect(first.events()).toContainEqual({event:'manifest',revision:base});
        await page.evaluate(()=>{
          const seen=new Set<string>();
          (window as any).receiptNotices=seen;
          new MutationObserver(()=>{
            document.querySelectorAll('.lk-toast').forEach(node=>seen.add(node.textContent||''));
          }).observe(document.body,{childList:true,subtree:true,characterData:true});
        });
        if(scenario==='approval'){
          await button(page,'Schema').click();
          await button(page,'Cast').click();
          await page.getByLabel('Category name',{exact:true}).fill('Pending category');
          await button(page,'Review changes').click();
          const review=page.getByRole('dialog',{name:'Review changes'});
          await expect(review).toContainText('Pending category');
          await expect(review).toContainText(pathFor(category));
          await expect(button(page,'Confirm changes')).toBeEnabled();
        }else{
          await button(page,entity.name).click();
          await button(page,'Edit').click();
          await page.getByLabel('Entity name',{exact:true}).fill(edited.name);
          await expect(button(page,'Save')).toBeEnabled();
          if(written)await button(page,'Save').click();
          if(scenario==='received'){
            await expect(page.getByText('Entity saved',{exact:true})).toBeVisible();
            await expect(page.getByRole('heading',{name:edited.name,exact:true})).toBeVisible();
            await expect(page.getByText('Pending',{exact:true})).toHaveCount(0);
          }else{
            if(written){
              await expect.poll(()=>first.events()).toContainEqual({event:'written',revision});
              if(scenario==='held')await expect(button(page,'Saving…')).toBeDisabled();
              else {
                await expect(page.getByRole('alert').filter({hasText:'Check the required fields'})).toBeVisible();
                await expect(button(page,'Save')).toBeDisabled();
              }
              await expect(page.getByText('External changes',{exact:true})).toBeVisible();
            }
            await expect(page.getByText('Pending',{exact:true})).toBeVisible();
            await expect(page.getByText('Pending',{exact:true})).toBeInViewport();
            await expect(page.getByLabel('Entity name',{exact:true})).toHaveValue(edited.name);
          }
        }
        await first.expectDirty(scenario!=='received');
        await page.screenshot({path:info.outputPath('before-crash.png'),scale:'css'});
        expect(await page.evaluate(()=>Array.from((window as any).receiptNotices))).toEqual(scenario==='received'?['Entity saved']:[]);
        expect(markdown(root)).toEqual(expected);
        const events=first.events().filter(e=>e.event!=='manifest');
        expect(events).toEqual([
          ...(scenario==='unsaved'?[]:[{event:'preview',base,blocking:0}]),
          ...(written?[{event:'requested'},{event:'written',revision}]:[]),
          ...(scenario==='received'?[{event:'released'}]:[])
        ]);
        await first.crash();
      }finally{await first.close()}
      expect(markdown(root)).toEqual(expected);
      const next=await launch(info.project.name,folder,'reopened',info.outputPath('reopened.jsonl'));
      try{
        const {page}=next;
        for(const phase of ['reopened','reloaded']){
          if(phase==='reloaded')await page.reload();
          await expect(button(page,'Schema')).toBeEnabled();
          await expect(button(page,'Drafts')).toHaveCount(0);
          await expect(page.getByRole('dialog')).toHaveCount(0);
          await expect(page.getByText('Pending',{exact:true})).toHaveCount(0);
          const name=written?edited.name:entity.name;
          await button(page,name).click();
          await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
          await expect(page.locator('.lk-toast')).toHaveCount(0);
          expect(markdown(root)).toEqual(expected);
          expect(next.events().at(-1)).toEqual({event:'manifest',revision});
          await next.expectDirty(false);
          await page.screenshot({path:info.outputPath(phase+'.png'),scale:'css'});
        }
        expect(next.events().every(e=>e.event==='manifest'&&e.revision===revision)).toBe(true);
        await next.verify();
        console.log(JSON.stringify({host:info.project.name,version:first.version,scenario,base,revision,
          before,reopened:markdown(root),crash:info.project.name==='electron'?'main SIGKILL':'Page.crash + preview SIGKILL'}));
      }finally{await next.close()}
    }finally{
      if(previous===undefined)delete process.env.LORE_STATE_DIR;
      else process.env.LORE_STATE_DIR=previous;
      rmSync(folder,{recursive:true,force:true});
    }
  });
}
