import {test,expect,studio} from './session';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');
const {revisionFor}=require('../../core/v2/commit.cjs');
const {sha}=require('../../core/v2/recovery.cjs');

const widths=[1440,1417,1424,1430,1460,1480,1500,1512,1400,1380,1270,1024,390,320,1191,1192,1200,1210,1211,1216,1416,1456,1496];

test('Table stays reachable beside Drafts, including after a cancelled reload',async({},info)=>{
  test.setTimeout(240000);
  const host=info.project.name as 'browser'|'electron';
  const folder=realpathSync(mkdtempSync(join(tmpdir(),'lore-reachability-')));
  const root=join(folder,'project'), previous=process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR=join(folder,'state');
  try{
    for(const doc of [
      {kind:'project',id:'toolbar',name:'Untitled project',lore:2,modules:[],body:''},
      {kind:'category',id:'cast',name:'Cast',lore:2,body:''},
      {id:'alex',kind:'entity',name:'Alex',category:'cast',lore:2,body:'Keep this article.\n'}
    ]){
      const file=join(root,pathFor(doc));
      mkdirSync(dirname(file),{recursive:true});
      writeFileSync(file,formatDoc(doc));
    }
    const revision=()=>revisionFor(readdirSync(root,{recursive:true,encoding:'utf8'}).filter(p=>p.endsWith('.md'))
      .map(p=>[p,sha(readFileSync(join(root,p)))]));
    const before=revision();
    const ui=await studio({host,root});
    try{
      const {page,app}=ui;
      const button=(name:string)=>page.getByRole('button',{name,exact:true});
      const mode=button('Wiki'),drafts=button('Drafts');
      const name=page.getByLabel('Entity name',{exact:true});
      async function focusMode(){
        await button('Graph').focus();
        await page.keyboard.press('Tab');
        await expect(mode).toBeFocused();
      }
      async function inspect(state:string) {
        await page.mouse.move(1,1);
        for(const width of widths){
          // On a phone an open record is a sheet over the page, and the views are out of the way until it closes.
          if(width<=770&&await page.locator('.la-inspector').count())continue;
          await page.setViewportSize({width,height:900});
          await focusMode();
          await page.evaluate(async()=>{
            await document.fonts.ready;
            // As in the visual suite, repaint the full scene after resizing.
            const style=document.documentElement.style, old=style.opacity;
            style.opacity='0';
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            style.opacity=old;
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          });
          await page.screenshot({path:info.outputPath(state+'-'+width+'.png'),scale:'css',animations:'disabled'});
          const box=await mode.evaluate(node=>{
            const r=node.getBoundingClientRect(),style=getComputedStyle(node);
            const focus=parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset);
            const tools=document.querySelector('.ls-tools')!.getBoundingClientRect();
            const covered=r.top<tools.bottom&&r.bottom>tools.top&&r.right+focus>tools.left;
            const center=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            return {left:r.left,right:r.right,focus,toolbar:tools.left,covered,center:node.contains(center)};
          });
          console.log(JSON.stringify({host,state,width,...box}));
          expect.soft(box,host+' '+state+' '+width).toMatchObject({covered:false,center:true});
          expect.soft(box.focus).toBeGreaterThan(0);
        }
        await page.setViewportSize({width:1440,height:900});
      }

      await button('Alex').click();
      await expect(page.locator('.li-inspector h2')).toHaveText('Alex');
      await expect(drafts).toHaveCount(0);
      await inspect('clean');
      await button('Create').click();
      await name.fill('Alex Ω');
      await expect(page.getByText('Pending',{exact:true})).toBeVisible();
      await expect(drafts).toBeVisible();
      await inspect('dirty');
      await button('Close inspector').click();
      await expect(drafts).toBeVisible();
      await expect(name).toHaveCount(0);
      await inspect('parked');
      await drafts.click();
      await page.getByRole('menuitem',{name:/Alex Ω/}).click();
      await expect(name).toHaveValue('Alex Ω');

      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(drafts).toHaveAttribute('aria-expanded','false');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await focusMode();
      await mode.press('Enter');
      await expect(mode).toHaveAttribute('aria-pressed','true');
      await expect(name).toHaveValue('Alex Ω');
      await button('Graph').click();
      await mode.click({timeout:3000});
      await expect(mode).toHaveAttribute('aria-pressed','true');
      await expect(name).toHaveValue('Alex Ω');
      await button('Graph').click();
      if(!app){
        for(const action of ['dismiss','accept'] as const){
          const prompt=page.waitForEvent('dialog',{timeout:5000});
          const reloading=action==='accept'?page.reload():undefined;
          if(action==='dismiss')await page.evaluate(()=>{setTimeout(()=>location.reload(),0)});
          const dialog=await prompt;
          expect(dialog.type()).toBe('beforeunload');
          await dialog[action]();
          if(reloading)await reloading;
          if(action==='dismiss')await expect(name).toHaveValue('Alex Ω');
        }
      }else{
        await button('Home').click();
        await expect(name).toHaveValue('Alex Ω');
        if(process.platform==='darwin')await expect.poll(()=>app.evaluate(({BrowserWindow})=>
          BrowserWindow.getAllWindows()[0].isDocumentEdited())).toBe(true);
        await page.reload();
      }
      await expect(button('Alex')).toBeVisible();
      await expect(drafts).toHaveCount(0);
      await expect(page.getByText('Pending',{exact:true})).toHaveCount(0);
      await expect(page.getByText('Entity saved',{exact:true})).toHaveCount(0);
      if(app&&process.platform==='darwin')await expect.poll(()=>app.evaluate(({BrowserWindow})=>
        BrowserWindow.getAllWindows()[0].isDocumentEdited())).toBe(false);
      expect(revision()).toBe(before);
      console.log(JSON.stringify({host,directReload:revision(),before}));
    }finally{await ui.close()}
  }finally{
    if(previous===undefined)delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR=previous;
    rmSync(folder,{recursive:true,force:true});
  }
});
