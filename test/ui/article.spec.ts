import {test,expect,stored,visit,type Page} from './session';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
async function setup({page,root}:{page:Page,root:string},body:string){
  const docs:Doc[]=[{lore:2,kind:'category',id:'places',name:'Places',body:''},{lore:2,kind:'entity',id:'port',name:'Port',category:'places',body},{lore:2,kind:'entity',id:'reef',name:'Reef',category:'places',body:'Glass.'}];
  const put=async(doc:Doc)=>{const path=join(root,pathFor(doc));await mkdir(dirname(path),{recursive:true});await writeFile(path,formatDoc(doc))};
  for(const doc of docs)await put(doc);
  await page.getByRole('treeitem',{name:'Port'}).click();
  return {put,port:docs[1],saved:async(id='port')=>(await stored(root,docs.find(doc=>doc.id===id) as {id:string})).body as string};
}
const description=(page:Page)=>page.getByRole('textbox',{name:'Description'});
const article=(page:Page)=>page.getByRole('article').getByRole('textbox',{name:'Article'});

test('the description is written where it is read and saved as Markdown',async({fixture})=>{
  const {page}=fixture,{saved}=await setup(fixture,'* old\n* list\n\nLast line');
  await expect(description(page).getByRole('listitem')).toHaveText(['old','list']);
  const top=(await description(page).boundingBox())!;
  await description(page).getByText('Last line').click();
  // Nothing moves when the caret appears.
  expect((await description(page).boundingBox())!).toEqual(top);
  await page.keyboard.press('End');
  await page.keyboard.type(' of the **strong** port, 5 < 6');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Tides');
  await expect(description(page).getByRole('heading',{name:'Tides'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(()=>saved()).toBe('* old\n* list\n\nLast line of the **strong** port, 5 < 6\n\n## Tides');
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(description(page)).not.toContainText('Tides');
  await expect.poll(()=>saved()).toBe('* old\n* list\n\nLast line');
});
test('selected words get their format from the bar beside them',async({fixture})=>{
  const {page}=fixture,{saved}=await setup(fixture,'Quiet port');
  await description(page).getByText('Quiet port').dblclick({position:{x:10,y:10}});
  const bar=page.getByRole('toolbar',{name:'Formatting'});
  await expect(bar).toBeInViewport({ratio:1});
  await bar.getByRole('button',{name:'Bold'}).click();
  await expect(bar.getByRole('button',{name:'Bold'})).toHaveAttribute('aria-pressed','true');
  await bar.getByRole('button',{name:'Link'}).click();
  await page.getByRole('textbox',{name:'Link address'}).fill('example.com/port');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(()=>saved()).toBe('[**Quiet**](https://example.com/port) port');
});
test('the article has a contents list, tables and tools that keep the text in place',async({fixture})=>{
  const {page}=fixture,{saved}=await setup(fixture,'# Port\n\nText\n\n## Tides\n\nHigh');
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  await expect(page.getByRole('navigation',{name:'Contents'}).getByRole('link')).toHaveText(['Port','Tides']);
  const top=(await article(page).boundingBox())!.y;
  const word=article(page).getByText('High'),bar=page.getByRole('toolbar',{name:'Formatting'});
  await word.click();
  // A caret alone asks for no tools. They come to the words that are selected.
  await expect(bar).toHaveCount(0);
  await word.dblclick({position:{x:8,y:10}});
  await expect(bar).toBeInViewport({ratio:1});
  const tools=(await bar.boundingBox())!,line=(await word.boundingBox())!;
  expect(tools.y+tools.height).toBeLessThanOrEqual(line.y+4);
  expect(line.y-tools.y-tools.height).toBeLessThan(24);
  expect((await article(page).boundingBox())!.y).toBe(top);
  // The word is the whole line, so stepping right leaves the caret at its end.
  await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
  await expect(bar).toHaveCount(0);
  await page.getByRole('button',{name:'Add a block'}).click();
  await page.getByRole('group',{name:'Blocks'}).getByRole('button',{name:'Table'}).click();
  await page.keyboard.type('Hour');await page.keyboard.press('Tab');await page.keyboard.type('Level');
  const table=page.getByRole('toolbar',{name:'Table'});
  await expect(table.getByRole('button',{name:'+ Row'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(table).toHaveCount(0);
  await expect.poll(()=>saved()).toMatch(/^# Port\n\nText\n\n## Tides\n\nHigh\n\n\| Hour +\| Level +\|/);
});
test('an outside change shows up, and never replaces words being typed',async({fixture})=>{
  const {page}=fixture,{put,port,saved}=await setup(fixture,'First');
  await expect(description(page)).toHaveText('First');
  await put({...port,body:'From the agent'});
  await expect(description(page)).toHaveText('From the agent');
  await description(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(', mine');
  await put({...port,body:'Agent again'});
  await expect(page.getByRole('alert')).toContainText('changed somewhere else',{timeout:9000});
  await expect(description(page)).toHaveText('From the agent, mine');
  expect(await saved()).toBe('Agent again');
  await page.getByRole('button',{name:'Keep mine'}).click();
  await expect.poll(()=>saved()).toBe('From the agent, mine');
});
test('text the editor cannot keep opens as its source and is saved exactly',async({fixture})=>{
  const {page}=fixture,body='![map](assets/map.png)\n\n<!-- agent: keep -->\n\nText',{saved}=await setup(fixture,body);
  await page.locator('.ld-reading').click();
  await expect(description(page)).toHaveValue(body);
  await description(page).fill(body+' more');
  await page.getByRole('treeitem',{name:'Reef'}).click();
  await expect(description(page)).toHaveText('Glass.');
  await expect.poll(()=>saved()).toBe(body+' more');
  expect(await saved('reef')).toBe('Glass.');
});

test('a text keeps its place when the editor takes over from the plain one',async({example})=>{
  const {page}=await example('sea-of-glass');
  // The plain text is drawn first and the editor replaces it a moment later.
  for(const view of ['Graph','Wiki'] as const){
    await page.reload();
    await expect(page.locator('.ls-shell')).toBeVisible();
    await page.evaluate(()=>{
      const seen:Record<string,string[]>={};
      (window as any).places=()=>seen;
      const look=()=>{
        for(const node of document.querySelectorAll('.ld-reading,.lrt-text')){
          const first=node.querySelector('p')?.getBoundingClientRect(),all=node.getBoundingClientRect();
          const next=(node.closest('.le-intro')??node).nextElementSibling?.getBoundingClientRect();
          if(!first||!all.height)continue;
          const place=[first.left,first.top-(node.parentElement!.getBoundingClientRect().top),first.width,first.height,next?next.top-node.parentElement!.getBoundingClientRect().top:0].map(Math.round).join();
          const list=seen[document.querySelector('.ls-shell')!.getAttribute('data-view')!]??=[];
          const row=(node.matches('.lrt-text')?'editor ':'plain ')+place;
          if(!list.includes(row))list.push(row);
        }
        requestAnimationFrame(look);
      };
      look();
    });
    await visit(page,'Адмирал Роан',view);
    await expect(page.locator('.lrt-text').first()).toBeVisible();
    await page.waitForTimeout(500);
    const places=await page.evaluate(()=>(window as any).places() as Record<string,string[]>);
    for(const [name,list] of Object.entries(places))expect(new Set(list.map(row=>row.split(' ')[1])).size,name+' '+list.join(' | ')).toBe(1);
  }
});
