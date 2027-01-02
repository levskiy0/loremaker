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
const inPanel=(page:Page)=>page.getByRole('complementary',{name:'Inspector'}).getByRole('textbox',{name:'Article'});
const article=(page:Page)=>page.getByRole('article').getByRole('textbox',{name:'Article'});

test('the article is written where it is read and saved as Markdown',async({fixture})=>{
  const {page}=fixture,{saved}=await setup(fixture,'* old\n* list\n\nLast line');
  await expect(inPanel(page).getByRole('listitem')).toHaveText(['old','list']);
  const top=(await inPanel(page).boundingBox())!;
  await inPanel(page).getByText('Last line').click();
  // Nothing moves when the caret appears.
  expect((await inPanel(page).boundingBox())!).toEqual(top);
  await page.keyboard.press('End');
  await page.keyboard.type(' of the **strong** port, 5 < 6');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Tides');
  await expect(inPanel(page).getByRole('heading',{name:'Tides'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(()=>saved()).toBe('* old\n* list\n\nLast line of the **strong** port, 5 < 6\n\n## Tides');
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(inPanel(page)).not.toContainText('Tides');
  await expect.poll(()=>saved()).toBe('* old\n* list\n\nLast line');
});
test('selected words get their format from the bar beside them',async({fixture})=>{
  const {page}=fixture,{saved}=await setup(fixture,'Quiet port');
  await inPanel(page).getByText('Quiet port').dblclick({position:{x:10,y:10}});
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
  await expect(inPanel(page)).toHaveText('First');
  await put({...port,body:'From the agent'});
  await expect(inPanel(page)).toHaveText('From the agent');
  await inPanel(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(', mine');
  await put({...port,body:'Agent again'});
  await expect(page.getByRole('alert')).toContainText('changed somewhere else',{timeout:9000});
  await expect(inPanel(page)).toHaveText('From the agent, mine');
  expect(await saved()).toBe('Agent again');
  await page.getByRole('button',{name:'Keep mine'}).click();
  await expect.poll(()=>saved()).toBe('From the agent, mine');
});
test('text the editor cannot keep opens as its source and is saved exactly',async({fixture})=>{
  const {page}=fixture,body='![map](assets/map.png)\n\n<!-- agent: keep -->\n\nText',{saved}=await setup(fixture,body);
  await page.locator('.ld-reading').click();
  await expect(inPanel(page)).toHaveValue(body);
  await inPanel(page).fill(body+' more');
  await page.getByRole('treeitem',{name:'Reef'}).click();
  await expect(inPanel(page)).toHaveText('Glass.');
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
        for(const node of document.querySelectorAll('.ld-reading,.lrt-text:not([data-line])')){
          const first=node.querySelector('p')?.getBoundingClientRect(),all=node.getBoundingClientRect();
          const next=(node.closest('.li-section')??node).nextElementSibling?.getBoundingClientRect();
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
    await visit(page,'Ключ отлива',view);
    await expect(page.locator('.lrt-text:not([data-line])').first()).toBeVisible();
    await page.waitForTimeout(500);
    const places=await page.evaluate(()=>(window as any).places() as Record<string,string[]>);
    for(const [name,list] of Object.entries(places))expect(new Set(list.map(row=>row.split(' ')[1])).size,name+' '+list.join(' | ')).toBe(1);
  }
});

test('a record opens with a short description, and longer texts are there only when wanted',async({fixture})=>{
  const {page,root}=fixture,{saved}=await setup(fixture,'');
  const read=async()=>await stored(root,{kind:'entity',id:'port',category:'places'} as {id:string}) as Doc;
  await expect(description(page)).toBeVisible();
  await expect(page.getByRole('region',{name:'Article'})).toHaveCount(0);
  // The plain field carries its own padding, the editor stands inside of one. Words are compared, not frames.
  const words=()=>description(page).evaluate(node=>{const box=node.getBoundingClientRect(),style=getComputedStyle(node),side=(name:string)=>parseFloat(style.getPropertyValue('padding-'+name));
    return {x:box.x+side('left'),y:box.y+side('top'),width:box.width-side('left')-side('right'),height:box.height-side('top')-side('bottom'),font:style.fontSize+' '+style.lineHeight}});
  // The record may be read once more while it opens.
  let box=await words();
  await expect.poll(async()=>(box=await words()).width).toBeGreaterThan(0);
  await description(page).click();
  await page.keyboard.type('A quiet harbour');
  // The caret, the first letters and saving move nothing.
  expect(await words()).toEqual(box);
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await read()).description).toBe('A quiet harbour');
  expect(await saved()).toBe('');
  // As a person does it: a selection made by a script in the same moment is lost to the editor.
  await description(page).click();await page.keyboard.press('ControlOrMeta+a');await page.keyboard.press('Backspace');await page.keyboard.press('Enter');
  await expect.poll(async()=>'description' in await read()).toBe(false);
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(description(page)).toHaveText('A quiet harbour');
  // Esc takes back what was typed.
  await description(page).click();await page.keyboard.press('End');await page.keyboard.type(' no');await page.keyboard.press('Escape');
  await expect(description(page)).toHaveText('A quiet harbour');
  // The article starts where the person asked for it, ready for typing.
  await page.getByRole('button',{name:'Article',exact:true}).click();
  await expect(inPanel(page)).toBeFocused();
  await page.keyboard.type('Long story');
  await page.keyboard.press('Escape');
  await expect.poll(()=>saved()).toBe('Long story');
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  await expect(description(page)).toHaveText('A quiet harbour');
  await expect(article(page)).toHaveText('Long story');
  // The buttons of the page never cover the words, on a phone either.
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:844});
    const tools=(await page.locator('.la-article .li-actions').boundingBox())!;
    for(const item of [description(page),page.getByRole('textbox',{name:'Entity name'})])expect((await item.boundingBox())!.y).toBeGreaterThanOrEqual(tools.y+tools.height-3);
  }
});
test('any number of articles are added to a record, named, written, moved and deleted',async({fixture})=>{
  const {page}=fixture,{saved}=await setup(fixture,'Story');
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  const wiki=page.getByRole('article'),titles=()=>wiki.locator('section.la-prose h3').allTextContents();
  await wiki.getByRole('button',{name:'Article',exact:true}).last().click();
  await expect(page.getByRole('textbox',{name:'Article name'})).toBeFocused();
  await page.keyboard.type('Tides');await page.keyboard.press('Enter');
  // The name is given, the text comes next without another click.
  const tides=wiki.getByRole('textbox',{name:'Tides'});
  await expect(tides).toBeFocused();
  await page.keyboard.type('High at noon ');
  await expect.poll(()=>saved()).toBe('Story\n\n<!-- document: Tides -->\n\nHigh at noon\n');
  // A pause saves the text, and typing goes on from the same place.
  await page.waitForTimeout(400);
  await page.keyboard.type('and midnight');
  await page.keyboard.press('Escape');
  await expect.poll(()=>saved()).toBe('Story\n\n<!-- document: Tides -->\n\nHigh at noon and midnight\n');
  await wiki.getByRole('button',{name:'Article',exact:true}).last().dblclick();
  await expect(page.getByRole('textbox',{name:'Article name'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(wiki.getByRole('textbox',{name:'Article 2',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');
  expect(await titles()).toEqual(['Article','Tides','Article 2']);
  const act=async(name:string,item:string)=>{await wiki.getByRole('button',{name:'Actions for '+name}).click();await page.getByRole('menuitem',{name:item}).click();await expect(page.getByRole('menu')).toHaveCount(0)};
  await act('Article 2','Move up');
  await expect.poll(titles).toEqual(['Article','Article 2','Tides']);
  // A taken name gets a number, so two articles are never mixed up.
  await act('Article 2','Rename');await expect(page.getByRole('textbox',{name:'Article name'})).toBeFocused();await page.keyboard.type('tides');await page.keyboard.press('Enter');
  await expect.poll(titles).toEqual(['Article','tides 2','Tides']);
  await act('tides 2','Delete');
  await expect.poll(titles).toEqual(['Article','Tides']);
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect.poll(titles).toEqual(['Article','tides 2','Tides']);
  await expect(article(page)).toHaveText('Story');
  // The side panel shows the same articles folded, and opens them in place.
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Graph'}).click();
  const panel=page.getByRole('complementary',{name:'Inspector'});
  await expect(panel.getByRole('button',{name:'Tides',exact:true})).toHaveAttribute('aria-expanded','false');
  await panel.getByRole('button',{name:'Tides',exact:true}).click();
  await panel.getByRole('textbox',{name:'Tides',exact:true}).click();
  await page.keyboard.press('End');await page.keyboard.type('!');await page.keyboard.press('Escape');
  await expect.poll(()=>saved()).toContain('High at noon and midnight!');
  expect(await saved()).toMatch(/^Story\n\n<!-- document: tides 2 -->\n/);
  // The first article is one of them: it gets a name and a place as well.
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  await act('Article','Rename');
  await expect(page.getByRole('textbox',{name:'Article name'})).toBeFocused();
  await page.keyboard.type('Origins');await page.keyboard.press('Enter');
  await expect.poll(titles).toEqual(['Origins','tides 2','Tides']);
  expect(await saved()).toMatch(/^<!-- document: Origins -->\n\nStory\n/);
  await act('Origins','Move down');
  await expect.poll(titles).toEqual(['tides 2','Origins','Tides']);
  await expect(wiki.getByRole('textbox',{name:'Origins',exact:true})).toHaveText('Story');
});
test('an edit that meets a project being read is saved once, without asking again',async({fixture},info)=>{
  test.skip(info.project.name!=='browser','The answers of the host are replaced in the browser only.');
  const {page}=fixture,{saved}=await setup(fixture,'Story\n\n<!-- document: Tides -->\n\nHigh\n');
  await page.getByRole('button',{name:'Open in Wiki'}).click();
  const wiki=page.getByRole('article'),titles=()=>wiki.locator('section.la-prose h3').allTextContents();
  await expect.poll(titles).toEqual(['Article','Tides']);
  let refused=0,commits=0;
  await page.route('**/api/v2/preview',route=>refused++<3?route.fulfill({status:409,json:{error:'INDEX_PENDING'}}):route.continue());
  await page.route('**/api/v2/commit',route=>{commits++;return route.continue()});
  const act=async(name:string,item:string)=>{await wiki.getByRole('button',{name:'Actions for '+name}).click();await page.getByRole('menuitem',{name:item}).click()};
  await act('Tides','Move up');
  await expect.poll(titles).toEqual(['Tides','Article']);
  expect(await saved()).toContain('High');
  expect(commits).toBe(1);
  // Once it is sent nobody knows whether it was written, so it is never sent twice.
  await page.unroute('**/api/v2/commit');
  await page.route('**/api/v2/commit',route=>{commits++;return route.fulfill({status:409,json:{error:'INDEX_PENDING'}})});
  await act('Tides','Move down');
  await expect(page.getByText(/^Not saved\./)).toBeVisible();
  expect(commits).toBe(2);
});
test('a very long article keeps its documents within reach',async({fixture})=>{
  const long='Word and word again.\n\n'.repeat(5000).trim(),{page}=fixture,{saved}=await setup(fixture,long+'\n\n<!-- document: Notes -->\n\nShort\n');
  const panel=page.getByRole('complementary',{name:'Inspector'});
  await panel.getByRole('button',{name:'Notes',exact:true}).click();
  await panel.getByRole('textbox',{name:'Notes'}).click();
  await page.keyboard.press('End');await page.keyboard.type(' one');await page.keyboard.press('Escape');
  await expect.poll(async()=>(await saved()).slice(long.length)).toBe('\n\n<!-- document: Notes -->\n\nShort one\n');
  expect((await saved()).startsWith(long)).toBe(true);
});

test('an article keeps its height when it becomes editable and is clicked',async({example})=>{
  const {page}=await example('emberfall');
  await visit(page,'Ash','Wiki');
  const tiptap=page.getByRole('article').getByRole('textbox',{name:'Voice'}),height=async()=>(await tiptap.boundingBox())!.height;
  // A list at the end gets no empty line below it, before or after a click.
  await expect(tiptap.locator('>:last-child')).toHaveJSProperty('tagName','UL');
  const before=await height();
  await tiptap.locator('li').last().click();
  await expect(tiptap).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  expect(await height()).toBe(before);
  await expect(tiptap.locator('>:last-child')).toHaveJSProperty('tagName','UL');
});

test('words of a description take a format where they stand, and cards show them plain',async({fixture})=>{
  const {page,root}=fixture;await setup(fixture,'Quiet port');
  const kept=async()=>(await stored(root,{id:'port',kind:'entity',category:'places'} as never)).description as string;
  await description(page).click();
  await page.keyboard.type('A quiet harbour');
  await page.keyboard.press('Enter');
  await expect.poll(kept).toBe('A quiet harbour');
  await description(page).getByText('A quiet harbour').dblclick({position:{x:24,y:10}});
  const bar=page.getByRole('toolbar',{name:'Formatting'});
  await expect(bar.getByRole('button')).toHaveCount(4);
  await bar.getByRole('button',{name:'Bold'}).click();
  await page.keyboard.press('Enter');
  await expect.poll(kept).toBe('A **quiet** harbour');
  await expect(description(page).locator('strong')).toHaveText('quiet');
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Wiki'}).click();
  await expect(description(page).locator('strong')).toHaveText('quiet');
  await page.getByRole('navigation',{name:'Breadcrumb'}).getByRole('button',{name:'Places'}).click();
  await expect(page.getByRole('button',{name:/^Port/}).last()).toContainText('A quiet harbour');
});
