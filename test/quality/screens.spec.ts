import {test,expect,find,openRecords} from '../ui/session';
import type {Page} from 'playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const {PNG}=require('pngjs');

// Every main screen of the editor on the bundled demos, compared with a
// reviewed picture. SCREENS=update writes new pictures instead.
const folder=resolve('test/quality/baselines/screens-'+process.platform+'-'+process.arch);
const update=process.env.SCREENS==='update';
const visible=48,allowed=40;
function changed(before:Buffer,after:Buffer){
  const a=PNG.sync.read(before),b=PNG.sync.read(after);
  if(a.width!==b.width||a.height!==b.height)return {count:Infinity,diff:after};
  const diff=new PNG({width:a.width,height:a.height});
  let count=0;
  for(let i=0;i<a.data.length;i+=4){
    const far=Math.max(...[0,1,2].map(c=>Math.abs(a.data[i+c]-b.data[i+c])))>visible;
    if(far)count++;
    diff.data.set(far?[255,40,96,255]:[b.data[i]/3,b.data[i+1]/3,b.data[i+2]/3,255],i);
  }
  return {count,diff:PNG.sync.write(diff)};
}
const openPage=(page:Page,name:string)=>page.getByRole('region',{name:'Pages'}).getByRole('button',{name,exact:true}).or(page.getByRole('treeitem',{name,exact:true})).first().click();
const view=(page:Page,name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true}).click();
const record=(name:string,mode:string)=>async(page:Page)=>{await find(page,name);await view(page,mode)};
const onPage=(name:string)=>(page:Page)=>openPage(page,name);

const still=(page:Page)=>page.addStyleTag({content:'.la-canvas :is(.la-world,.la-paint,.la-zoom){visibility:hidden}'});

const screens:Record<string,Record<string,(page:Page)=>Promise<unknown>>>={
  emberfall:{
    'game-overview':onPage('Overview'),'game-graph':page=>view(page,'Graph'),'game-map':onPage('World map'),'game-quest':onPage('The dark lighthouse'),'game-skills':onPage('Ash’s skills'),
    'game-constellation':async page=>{
      await onPage('Lantern constellation')(page);
      await page.getByRole('button',{name:'Builder',exact:true}).click();
      await page.getByRole('button',{name:/^Honest light,/}).click();
    },
    'game-dialogue':async page=>{
      await onPage('Quests')(page);
      await page.getByRole('button',{name:'Play The dark lighthouse'}).click();
      await page.getByRole('button',{name:'Run up the broken stairs'}).click();
    },
    'game-character':record('Ash','Wiki'),'game-panel':async page=>{
      await record('Ash','Graph')(page);
      // The live graph comes to rest a little differently every time and has a picture of its own.
      await still(page);
    },'game-plan':onPage('Demo in spring'),
    'draw-world':onPage('The world'),'draw-plan':onPage('The Last Lamp'),'draw-section':async page=>{
      await onPage('The Last Lamp')(page);
      await page.locator('.dw-sheets').getByText('Section A',{exact:true}).click();
    },'draw-blade':onPage('Keeper’s blade')},
  market:{
    'data-schema':onPage('Schema'),'data-table':record('orders','Wiki'),'data-changes':onPage('Migrations')},
  northlight:{
    'work-money':onPage('Money'),'work-team':onPage('Team'),'work-kanban':onPage('Work this month'),'work-calendar':onPage('Calendar'),
    'work-process':onPage('Pay a supplier'),'work-records':page=>openRecords(page)},
  ferry:{
    'app-model':onPage('Data model'),'app-search':async page=>{await still(page);await page.getByRole('button',{name:'Search and commands'}).click()}}
};
async function shoot(page:Page){
  await page.mouse.move(2,2);
  await page.evaluate(()=>document.fonts.ready);
  const capture=()=>page.screenshot({animations:'disabled',scale:'css',caret:'hide'});
  let last=await capture(),calm=0;
  // Three equal frames in a row: nothing is loading, sliding or settling.
  for(let left=60;calm<3&&left;left--){
    await page.waitForTimeout(80);
    const next=await capture();
    calm=next.equals(last)?calm+1:0;last=next;
  }
  expect(calm,'the screen never came to rest').toBe(3);
  return last;
}
for(const [demo,list] of Object.entries(screens))for(const [size,viewport] of Object.entries({desktop:{width:1440,height:900},phone:{width:390,height:844}}))
  test(demo+' looks the same · '+size,async({example},info)=>{
    test.skip(info.project.name!=='browser','one renderer is enough to see a changed style');
    test.setTimeout(90000);
    const {page}=await example(demo);
    await page.clock.setFixedTime(new Date('2026-12-30T12:00:00Z'));
    const actual=info.outputPath('.');
    await mkdir(folder,{recursive:true});await mkdir(actual,{recursive:true});
    for(const [name,open] of Object.entries(list)){
      // Each screen starts from a fresh page, so an earlier one cannot leak in.
      await page.setViewportSize({width:1440,height:900});
      await page.reload();
      await page.locator('.ls-modes').waitFor();
      await open(page);
      // A board places itself for the window it opened in. Let it finish first.
      if(size==='phone')await shoot(page);
      await page.setViewportSize(viewport);
      const image=await shoot(page),file=name+'-'+size+'.png';
      if(update){await writeFile(join(folder,file),image);continue}
      const before=await readFile(join(folder,file)).catch(()=>undefined);
      expect.soft(before,file+' has no reviewed picture').toBeDefined();
      if(!before)continue;
      const {count,diff}=changed(before,image);
      if(count>allowed){await writeFile(join(actual,file),image);await writeFile(join(actual,file.replace('.png','-diff.png')),diff)}
      expect.soft(count,file+' · pixels that visibly changed').toBeLessThanOrEqual(allowed);
    }
  });
