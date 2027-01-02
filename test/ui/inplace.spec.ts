import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {Locator,Page} from '@playwright/test';
import {test,expect,find,onGraph,openRecords,shown,unfold} from './session';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

// Text is edited where it is read. Starting to type changes no size, no font
// and no place: not of the words, not of what holds them, not of what is near.
const look=(box:Element)=>{
  const at=(node:Element)=>{const {x,y,width,height}=node.getBoundingClientRect();return [x,y,width,height]};
  const typed=[...box.querySelectorAll('input,textarea,[contenteditable]')].find(node=>node===document.activeElement||node.contains(document.activeElement));
  let words:number[],holder:Element;
  if(typed instanceof HTMLInputElement||typed instanceof HTMLTextAreaElement){
    const {x,y}=typed.getBoundingClientRect(),style=getComputedStyle(typed);
    holder=typed;words=[x+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth),y+typed.offsetHeight/2];
  }else{
    const walk=document.createTreeWalker(typed??box.querySelector('[data-words]')??box,NodeFilter.SHOW_TEXT,{acceptNode:node=>node.textContent!.trim()?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP}),text=walk.nextNode(),range=document.createRange();
    if(!text)throw new Error('No words in '+(typed??box).outerHTML.slice(0,300));
    range.selectNodeContents(text);
    const {x,y,height}=range.getBoundingClientRect();
    holder=text.parentElement!;words=[x,y+height/2];
  }
  const style=getComputedStyle(holder);
  return {words,box:at(box),near:[...box.parentElement!.children].map(at),font:[style.fontSize,style.fontWeight,style.fontFamily,style.letterSpacing,style.color]};
};
const near=(now:number[],before:number[],what:string)=>now.forEach((value,index)=>expect(Math.abs(value-before[index]),what+' '+index+': '+before.join()+' → '+now.join()).toBeLessThan(1.5));
async function still(box:Locator,start:()=>Promise<unknown>,name:string){
  const page=box.page();
  await expect(box).toBeVisible();
  // What appears under a pointer is there before and after.
  await box.hover();
  await page.waitForTimeout(250);
  const before=await box.evaluate(look),said=await box.evaluate(node=>node.textContent);
  await start();
  await expect.poll(()=>page.evaluate(()=>document.activeElement?.matches('input,textarea,[contenteditable]')),name+' is being typed').toBe(true);
  const now=await box.evaluate(look);
  near(now.words,before.words,name+', words');
  near(now.box,before.box,name+', box');
  expect(now.near.length,name+', neighbours').toBe(before.near.length);
  now.near.forEach((item,index)=>near(item,before.near[index],name+', neighbour '+index));
  expect(now.font,name+', font').toEqual(before.font);
  // Longer words make the box longer at most, never taller.
  const height=(await box.boundingBox())!.height;
  await page.keyboard.press('End');// A single sign: more of them may rightly begin a new line where letters are wider.
  await page.keyboard.type('!');
  expect(Math.abs((await box.boundingBox())!.height-height),name+' keeps its height').toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect.poll(()=>box.evaluate(node=>node.textContent),name+' takes the typing back').toBe(said);
  const back=(await box.evaluate(look)).box;
  expect(back.slice(2).map(Math.round),name+' after Escape').toEqual(before.box.slice(2).map(Math.round));
}
const head=(page:Page)=>page.locator('.lp-head');

test('the name of a page is typed in its heading and nothing around it moves',async({example})=>{
  const {page}=await example('emberfall');
  for(const name of ['The dark lighthouse','Ash’s skills']){
    await find(page,name);
    const bar=head(page).first();
    await expect(bar).toContainText(name);
    await still(bar,()=>bar.locator('h1 button').click(),name);
    await expect(bar.getByRole('heading',{level:1})).toHaveText(name);
  }
  // Enter keeps the name.
  const bar=head(page).first();
  await bar.locator('h1 button').click();
  await page.keyboard.type('Path of the warden');await page.keyboard.press('Enter');
  await expect(bar.getByRole('heading',{level:1})).toHaveText('Path of the warden');
  await expect(await shown(page,'Path of the warden')).toBeVisible();
});

test('a row of the structure and the name of an article are typed in place',async({example})=>{
  const {page}=await example('emberfall');
  await unfold(page,'Knowledge base');
  for(const name of ['Characters','Kestrel']){
    const row=await shown(page,name);
    await row.focus();
    await still(row,()=>row.press('F2'),name);
    await expect(row).toHaveAttribute('aria-label',name);
  }
  await find(page,'Ash');
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  const wiki=page.getByRole('article'),title=wiki.locator('.la-prose>.le-heading').first();
  await still(title,async()=>{await wiki.getByRole('button',{name:/^Actions for /}).first().click();await page.getByRole('menuitem',{name:'Rename'}).click()},'article');
});

test('the facts of a record and of an endpoint are typed in place',async({example})=>{
  const {page}=await example('ferry');
  await find(page,'Create booking');
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  const facts=page.getByRole('article').locator('button.lp-inline:not(:has(.lp-verb,.lp-blank))');
  await expect(facts.first()).toBeVisible();
  const count=await facts.count();
  expect(count).toBeGreaterThan(1);
  for(let at=0;at<count;at++){
    // A choice opens its list and types nothing.
    if(!await facts.nth(at).evaluate(node=>node.textContent!.trim()&&!node.closest('.lp-statuses')))continue;
    const label=await facts.nth(at).getAttribute('aria-label'),box=facts.nth(at).locator('..'),handle=await box.elementHandle();
    await handle!.evaluate((node,id)=>node.setAttribute('data-probe',String(id)),at);
    await facts.nth(at).evaluate(node=>node.setAttribute('data-words',''));
    await still(page.locator(`[data-probe="${at}"]`),()=>facts.nth(at).click(),label!);
  }
});

// The editor looks like the text it replaces everywhere, so it cannot be told
// from a field that was forgotten. Its own mark says which is which.
const edited=(page:Page)=>page.evaluate(()=>!!document.activeElement?.closest('.tiptap'));
test('the words of a step are typed in the text editor, and Escape takes them back',async({example})=>{
  const {page}=await example('emberfall');
  await find(page,'The dark lighthouse');
  await page.getByRole('region',{name:/^Process /}).getByRole('button',{name:/^How do you go up\?, /}).click();
  const panel=page.locator('.la-side'),field=(name:string)=>panel.getByRole('textbox',{name,exact:true});
  for(const name of ['Name','Answer 1 text','Answer 2 text']){
    const box=field(name).locator('xpath=ancestor::*[contains(@class,"lk-plain")][1]');
    await still(box,()=>field(name).click(),name);
  }
  // What is said has bold words and links, like any description.
  const line=field('Line'),size=await line.boundingBox();
  await line.click();
  expect(await edited(page)).toBe(true);
  expect(await line.boundingBox()).toEqual(size);
  await page.keyboard.press('ControlOrMeta+b');await page.keyboard.type('Hold on');
  await expect(line.locator('strong')).toHaveText('Hold on');
  expect((await line.boundingBox())!.height).toBe(size!.height);
});

test('a text cell is typed in the text editor, and Escape takes it back',async({example})=>{
  const {page}=await example('emberfall');
  await openRecords(page);
  const cell=page.getByRole('gridcell',{name:'Ash · Name',exact:true}),words=await cell.locator('.lr-value').textContent();
  const size=await cell.boundingBox();
  await cell.dblclick();
  await expect.poll(()=>edited(page)).toBe(true);
  expect(await cell.boundingBox()).toEqual(size);
  await page.keyboard.type(' the Unfinished');
  // A double click inside chooses a word and starts nothing over.
  await cell.locator('.tiptap').dblclick({position:{x:5,y:5}});
  await expect(cell.locator('.tiptap')).toContainText('the Unfinished');
  await page.keyboard.press('Escape');
  await expect(cell.locator('.tiptap')).toHaveCount(0);
  await expect(cell.locator('.lr-value')).toHaveText(words!);
});

test('a click in the structure never leaves the graph or the table',async({fixture:{page,root}})=>{
  const put=async(doc:{id:string})=>{const path=join(root,pathFor(doc));await mkdir(join(path,'..'),{recursive:true});await writeFile(path,formatDoc(doc))};
  const category=(id:string,name:string)=>({lore:2,kind:'category',id,name,body:''}),record=(id:string,name:string,of:string)=>({lore:2,kind:'entity',id,name,category:of,body:''});
  for(const doc of [category('skills','Skills'),category('places','Places'),record('swim','Swim','skills'),record('port','Port','places')])await put(doc);
  await onGraph(page);
  const view=(name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true}),click=async(name:string)=>(await shown(page,name)).locator('.lb-name').click();
  const nodes=page.locator('.la-node[data-entity]');
  await expect(nodes).toHaveCount(2);
  await click('Skills');
  await expect(view('Graph')).toHaveAttribute('aria-pressed','true');
  await expect(nodes).toHaveCount(1);
  await click('Swim');
  await expect(view('Graph')).toHaveAttribute('aria-pressed','true');
  await expect(nodes).toHaveCount(1);
  await expect(page.locator('.li-inspector').getByRole('heading',{name:'Swim',level:2})).toBeVisible();
  await view('Table').click();
  await click('Places');
  await expect(view('Table')).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('gridcell',{name:'Port · Name'})).toBeVisible();
  await click('Port');
  await expect(view('Table')).toHaveAttribute('aria-pressed','true');
});

test('quests and skill trees are opened as themselves from any place, and what was read last is kept for the lore',async({example})=>{
  const {page}=await example('emberfall');
  const views=page.getByRole('group',{name:'Project view'}).getByRole('button'),view=(name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true});
  await find(page,'Mira Holt');
  await view('Wiki').click();
  // From the wiki of the lore a tree opens as a tree, and offers only its own ways to look.
  await (await shown(page,'Ash’s skills')).locator('.lb-name').click();
  await expect(view('Tree')).toHaveAttribute('aria-pressed','true');
  await expect(views).toHaveText(['Tree','Wiki']);
  await (await shown(page,'The dark lighthouse')).locator('.lb-name').click();
  await expect(view('Diagram')).toHaveAttribute('aria-pressed','true');
  await expect(views).toHaveText(['Diagram','Wiki']);
  await (await shown(page,'Quests')).locator('.lb-name').click();
  await expect(view('Cards')).toHaveAttribute('aria-pressed','true');
  await expect(views).toHaveText(['Cards','Graph','Table']);
  // The same from the graph, where the click would only have chosen a node.
  await (await shown(page,'Characters')).locator('.lb-name').click();
  await view('Graph').click();
  await (await shown(page,'Ash’s skills')).locator('.lb-name').click();
  await expect(views).toHaveText(['Tree','Wiki']);
  // A table is never opened by itself: back in the lore there is the graph.
  await (await shown(page,'Characters')).locator('.lb-name').click();
  await expect(view('Graph')).toHaveAttribute('aria-pressed','true');
  await view('Table').click();
  await page.getByRole('treeitem',{name:'Overview'}).click();
  await (await shown(page,'Characters')).locator('.lb-name').click();
  await expect(view('Graph')).toHaveAttribute('aria-pressed','true');
});

test('a click on the graph only chooses: nothing appears, grows, moves or comes closer',async({example})=>{
  for(const project of ['emberfall','sea-of-glass']){
    const {page}=await example(project);
    await onGraph(page);
    const board=page.getByRole('region',{name:'Neighborhood'}),nodes=board.locator('.la-node[data-entity]');
    const state=()=>board.evaluate(box=>({count:[box.getAttribute('data-nodes'),box.getAttribute('data-edges')],scale:document.querySelector('.la-zoom')?.textContent,
      sizes:Object.fromEntries([...box.querySelectorAll('.la-node[data-entity]')].map(node=>{const {width,height}=(node.querySelector('.la-frame')??node).getBoundingClientRect();return [node.getAttribute('data-entity'),[Math.round(width),Math.round(height)]]}))}));
    // The board comes to rest first.
    await expect(async()=>{const one=await state();await page.waitForTimeout(700);expect(await state()).toEqual(one);expect(Number(one.count[0])).toBeGreaterThan(20)}).toPass({timeout:40000});
    const first=await state();
    for(const at of [0,3,7]){
      await nodes.nth(at).dispatchEvent('click');
      await expect(page.locator('.li-inspector h2')).toBeVisible();
      await page.waitForTimeout(900);
      const now=await state();
      expect(now.count,project+', click '+at).toEqual(first.count);
      for(const [id,size] of Object.entries(now.sizes))if(first.sizes[id])expect(size,id).toEqual(first.sizes[id]);
    }
    await page.getByRole('button',{name:'Close inspector'}).click();
    await page.waitForTimeout(600);
    expect((await state()).count,project+', closed').toEqual(first.count);
    // All of the project is there at once. There are no pages to turn.
    await expect(page.getByRole('button',{name:/page$/i})).toHaveCount(0);
  }
});

test('an editor on the right takes its own column instead of covering the page',async({example})=>{
  const {page}=await example('emberfall');
  await onGraph(page);
  await page.getByRole('button',{name:'Rename project'}).click();
  const drawer=page.getByRole('dialog',{name:'Rename project'}),main=page.locator('.la-main');
  await expect(drawer).toBeVisible();
  await expect.poll(async()=>{const [a,b]=[(await main.boundingBox())!,(await drawer.boundingBox())!];return Math.round(a.x+a.width-b.x)}).toBeLessThanOrEqual(1);
});
