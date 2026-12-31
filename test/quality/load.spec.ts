import {test,expect,studio} from '../ui/session';
import type {Page} from 'playwright/test';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {writeCorpus}=require('../../bench/corpus.cjs'),{summarize}=require('../../bench/stats.cjs');

// How the editor feels on a large project: ten thousand records in thirty
// categories, one table of five thousand rows and an article of 64 KB.
// LOAD=S runs a thousand records, LOAD=L a hundred thousand.
const size=process.env.LOAD??'M',count={S:1000,M:10000,L:100000}[size as 'M'];
const row=(i:number)=>'B-'+i;
test('a large project opens, answers, scrolls and does not grow',async({},info)=>{
  test.setTimeout(size==='L'?900000:240000);
  const root=info.outputPath('project'),cacheDir=info.outputPath('cache');
  await rm(root,{recursive:true,force:true});await rm(cacheDir,{recursive:true,force:true});
  await mkdir(root,{recursive:true});await writeCorpus(root,size);
  const report:Record<string,unknown>={size,records:count};
  const note=(name:string,samples:number[],warmups=0)=>{report[name]=summarize(samples.map(ms=>Math.round(ms)),warmups,0);return report[name] as {p50:number,p95:number}};
  const ready=async(page:Page)=>{await page.locator('.lb-tree [role=treeitem]').first().waitFor({timeout:240000});await page.locator('.la-board').first().waitFor({timeout:60000})};
  // The first opening reads every file. The next ones do not.
  let started=performance.now();
  let ui=await studio({host:'browser',root,cacheDir});
  await ready(ui.page);report.firstOpen=Math.round(performance.now()-started);
  await ui.close();
  const opens:number[]=[];
  for(let i=0;i<3;i++){
    started=performance.now();
    ui=await studio({host:'browser',root,cacheDir});
    await ready(ui.page);opens.push(performance.now()-started);
    if(i<2)await ui.close();
  }
  const {page}=ui,open=note('open',opens);
  try{
    const search=page.getByRole('combobox',{name:'Search records and commands'});
    const looks:number[]=[],jumps:number[]=[];
    for(let i=0;i<23;i++){
      const at=3+(i*7919)%(count-3);
      await page.keyboard.press('ControlOrMeta+k');
      await search.waitFor();
      started=performance.now();
      await search.fill(row(at));
      const found=page.getByRole('option').filter({has:page.getByText(at%7===0?'Запись':'Item '+at%100,{exact:true})}).first();
      await found.waitFor({timeout:10000});
      looks.push(performance.now()-started);
      started=performance.now();
      await found.click();
      // An exact number leads to exactly that record, however many share its name.
      await expect(page.locator('.li-inspector')).toContainText(new RegExp('SKU '+row(at)+'(?!\\d)'),{timeout:10000});
      jumps.push(performance.now()-started);
    }
    const find=note('search',looks,3),jump=note('openRecord',jumps,3);
    // The heap after a warm start and after two hundred more records.
    const devtools=await page.context().newCDPSession(page);
    const heap=async()=>{await devtools.send('HeapProfiler.collectGarbage');return (await devtools.send('Runtime.getHeapUsage')).usedSize/1048576};
    const nodes=async()=>page.evaluate(()=>Object.fromEntries([['all','*'],['board','.la-board *'],['tree','.lb-tree *'],['panel','.li-inspector *'],['wiki','.li-section *'],['icons','symbol,symbol *']].map(([name,css])=>[name,document.querySelectorAll(css).length])));
    const before=await heap();
    const walk=async(times:number)=>{for(let i=0;i<times;i++){
      const items=page.locator('.lb-tree [role=treeitem]:not([data-folder])'),n=await items.count();
      if(!n){await page.locator('.lb-tree [data-folder] [data-flip]').nth(1).click();continue}
      await items.nth(i%n).click();
      if(i%5===0)await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:['Wiki','Graph'][i/5%2],exact:true}).click();
    }};
    await walk(200);
    const after=await heap();
    Object.assign(report,{heapBefore:Math.round(before),heapAfter:Math.round(after),elements:await nodes()});
    // Every record in one table, scrolled for three seconds.
    await page.keyboard.press('ControlOrMeta+k');
    await search.fill('Knowledge base as a table');
    started=performance.now();
    await page.getByRole('option',{name:'Knowledge base as a table'}).click();
    await page.locator('.la-table [role=gridcell]').first().waitFor();
    report.table=Math.round(performance.now()-started);
    await page.locator('.la-table .lk-grid-scroll').hover();
    await page.evaluate(()=>{
      const w=window as any;w.frames=[];w.long=[];let last=performance.now();
      new PerformanceObserver(list=>w.long.push(...list.getEntries().map(entry=>entry.duration))).observe({type:'longtask'});
      const step=(now:number)=>{w.frames.push(now-last);last=now;w.stopped||requestAnimationFrame(step)};requestAnimationFrame(step);
    });
    for(let i=0;i<60;i++){await page.mouse.wheel(0,i%20<14?400:-300);await page.waitForTimeout(45)}
    const {frames,long}=await page.evaluate(()=>{const w=window as any;w.stopped=true;return {frames:w.frames as number[],long:w.long as number[]}});
    const scroll=note('scrollFrame',frames,3);
    report.longestTask=Math.round(Math.max(0,...long));report.rowsInPage=await page.locator('.la-table tr').count();
    await mkdir('dist',{recursive:true});await writeFile(join('dist','load-'+size+'.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
    // What a person feels. A page of fifty rows keeps these flat at any size.
    expect.soft(open.p95,'the next opening').toBeLessThan(3500);
    expect.soft(find.p95,'search').toBeLessThan(700);
    expect.soft(jump.p95,'opening a record').toBeLessThan(700);
    expect.soft(report.table,'the table').toBeLessThan(1500);
    expect.soft(scroll.p95,'scrolling').toBeLessThan(34);
    expect.soft(report.longestTask,'the longest stall').toBeLessThan(200);
    expect.soft(after-before,'memory kept after 200 records').toBeLessThan(40);
    expect.soft((report.elements as {all:number}).all,'elements on the page').toBeLessThan(30000);
  }finally{await ui.close();await rm(root,{recursive:true,force:true});await rm(cacheDir,{recursive:true,force:true})}
});

// The largest drawing the format allows: a mall of a hundred shops.
test('a drawing of five thousand shapes opens at once and moves without jerks',async({},info)=>{
  const {formatDoc,pathFor}=require('../../core/v2/document.cjs'),{dirname}=require('node:path');
  const root=info.outputPath('mall'),cacheDir=info.outputPath('mall-cache');
  await rm(root,{recursive:true,force:true});await rm(cacheDir,{recursive:true,force:true});
  const shapes:object[]=[];
  for(let i=0;i<100;i++){
    const x=i%10*14,y=Math.floor(i/10)*14,at={sheet:'f1'};
    shapes.push({id:'room-'+i,type:'room',...at,points:[[x,y],[x+12,y],[x+12,y+12],[x,y+12]],name:'Shop '+i},{id:'door-'+i,type:'door',...at,at:[x+6,y+12],width:2});
    for(let k=0;k<48;k++)shapes.push({id:'i-'+i+'-'+k,type:'item',...at,look:k%3?'shelf':'table',at:[x+1+k%8*1.4,y+1.5+Math.floor(k/8)*1.7],size:[1.1,.5],high:1.5});
  }
  const docs=[{lore:2,kind:'project',id:'mall',name:'Mall',modules:[],body:''},{lore:2,kind:'sheet',id:'plan',name:'Plan',view:{mode:'drawing',layout:'manual'},drawing:{unit:'m',sheets:[{id:'f1',name:'Ground',kind:'plan',level:0,height:4},{id:'a',name:'Section',kind:'section',line:[[-1,6],[141,6]]}],shapes},body:''}];
  for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}
  const ui=await studio({host:'browser',root,cacheDir}),{page}=ui;
  try{
    await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Overview',exact:true}).click();
    const open=page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Plan',exact:true});
    let started=performance.now();
    await open.click();
    await page.locator('.dw-shape[data-shape=room-99]').waitFor();
    const opened=Math.round(performance.now()-started),box=(await page.locator('.dw-canvas').boundingBox())!,x=box.x+box.width/2,y=box.y+box.height/2;
    const frames=(act:()=>Promise<void>)=>page.evaluate(()=>{const w=window as any;w.frames=[];w.stopped=false;let last=performance.now();const step=(now:number)=>{w.frames.push(now-last);last=now;w.stopped||requestAnimationFrame(step)};requestAnimationFrame(step)})
      .then(act).then(()=>page.evaluate(()=>{const w=window as any;w.stopped=true;return (w.frames as number[]).slice(2)})).then(list=>summarize(list.map(Math.round),0,0) as {p50:number,p95:number});
    const pan=await frames(async()=>{await page.mouse.move(x,y);await page.mouse.down({button:'right'});for(let i=0;i<60;i++)await page.mouse.move(x+i*3,y+i);await page.mouse.up({button:'right'})});
    const zoom=await frames(async()=>{for(let i=0;i<30;i++){await page.mouse.wheel(0,i<15?-80:80);await page.waitForTimeout(16)}});
    started=performance.now();
    await page.locator('.dw-sheets').getByText('Section',{exact:true}).click();
    await page.locator('.dw-part').first().waitFor();
    const section=Math.round(performance.now()-started);
    console.log(JSON.stringify({shapes:shapes.length,opened,pan,zoom,section}));
    expect.soft(opened,'opening').toBeLessThan(1000);
    expect.soft(pan.p95,'moving').toBeLessThan(51);
    expect.soft(zoom.p95,'zooming').toBeLessThan(67);
    expect.soft(section,'the section').toBeLessThan(500);
  }finally{await ui.close();await rm(root,{recursive:true,force:true});await rm(cacheDir,{recursive:true,force:true})}
});
