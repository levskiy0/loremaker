import {test,expect,stored,openRecords} from './session';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import type {Page} from 'playwright/test';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function put(root:string,docs:Doc[]){for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}}
const people=make('category','people',{name:'People',attributes:[{key:'art',name:'Art',type:'image'},{key:'script',name:'Script',type:'file'}]});
const mara=make('entity','mara',{name:'Mara',category:'people'}) as Doc & {id:string};
const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="#c06050"/><circle cx="200" cy="150" r="90" fill="#f0c060"/></svg>');
const panel=(page:Page)=>page.locator('.li-inspector');

test('art and a script are added, seen, saved to disk and taken off right in the panel',async({fixture:{page,root,app}},info)=>{
  await put(root,[people,mara]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  const art=panel(page).getByRole('group',{name:'Art'}),script=panel(page).getByRole('group',{name:'Script'});
  // The button leads straight to the file, without a dialog in between.
  const chooser=page.waitForEvent('filechooser');
  await art.getByRole('button',{name:'Add image to Art'}).click();
  await (await chooser).setFiles({name:'Mara at sea.svg',mimeType:'image/svg+xml',buffer:svg});
  await expect(art.locator('img')).toBeVisible();
  const preview=(await art.locator('img').boundingBox())!;
  expect(preview.height).toBeGreaterThan(90);expect(preview.height).toBeLessThanOrEqual(220);
  expect(Math.abs(preview.width/preview.height-4/3)).toBeLessThan(.05);
  await script.getByLabel('File for Script').setInputFiles({name:'Scene one.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 scene')});
  await expect(script.getByRole('button',{name:'Download Scene one.pdf'})).toContainText('14 B');
  await expect.poll(async()=>Object.keys((await stored(root,mara)).attributes??{}).sort()).toEqual(['art','script']);
  // The picture opens in full, and the file comes back byte for byte.
  await art.getByRole('button',{name:'View Mara at sea'}).click();
  await expect(page.getByRole('dialog').getByRole('img',{name:'Mara at sea'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const target=info.outputPath('saved.pdf'),save=script.getByRole('button',{name:'Download Scene one.pdf'});
  if(app){
    // The desktop asks where to put it. The test answers for the person.
    await app.evaluate(({session},path)=>session.defaultSession.once('will-download',(_,item)=>{(globalThis as any).savedAs=item.getFilename();item.setSavePath(path)}),target);
    await save.click();
    await expect.poll(()=>app.evaluate(()=>(globalThis as any).savedAs)).toBe('Scene one.pdf');
  }else{
    const download=page.waitForEvent('download');
    await save.click();
    const file=await download;
    expect(file.suggestedFilename()).toBe('Scene one.pdf');
    await file.saveAs(target);
  }
  await expect.poll(()=>readFile(target,'utf8').catch(()=>'')).toBe('%PDF-1.4 scene');
  // Taking the art off keeps the file, so undo shows it again at once.
  await art.hover();await art.getByRole('button',{name:'Remove image of Art'}).click();
  await expect(art.getByRole('button',{name:'Add image to Art'})).toBeVisible();
  await expect.poll(async()=>(await stored(root,mara)).attributes?.art).toBeUndefined();
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(art.locator('img')).toBeVisible();
  // The table shows the same two values in cells of the usual height.
  await openRecords(page);
  const row=page.getByRole('row').filter({has:page.getByRole('gridcell',{name:'Mara · Name'})});
  await expect(row.getByRole('gridcell',{name:'Mara · Art'}).locator('img')).toBeVisible();
  await expect(row.getByRole('gridcell',{name:'Mara · Script'})).toContainText('Scene one.pdf');
  expect((await row.boundingBox())!.height).toBeLessThan(48);
});
test('a wrong picture is explained, and a dropped one lands in its field',async({fixture:{page,root}})=>{
  await put(root,[people,mara]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  const art=panel(page).getByRole('group',{name:'Art'});
  await art.getByLabel('File for Art').setInputFiles({name:'notes.png',mimeType:'image/png',buffer:Buffer.from('not a picture')});
  await expect(page.getByRole('status').filter({hasText:'not a PNG'})).toBeVisible();
  expect((await readdir(root)).includes('assets')).toBe(false);
  const data=await page.evaluateHandle(text=>{const data=new DataTransfer();data.items.add(new File([text],'Storm.svg',{type:'image/svg+xml'}));return data},svg.toString());
  await art.dispatchEvent('dragover',{dataTransfer:data});
  await expect(art).toContainText('Drop it here');
  await art.dispatchEvent('drop',{dataTransfer:data});
  await expect(art.getByRole('button',{name:'View Storm'})).toBeVisible();
  await expect.poll(async()=>(await stored(root,mara)).attributes?.art?.id).toBeTruthy();
});
test('a field for art is made in the category without leaving its panel',async({fixture:{page,root}})=>{
  const category=make('category','people',{name:'People',attributes:[]}) as Doc & {id:string};
  await put(root,[category,mara]);
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  await page.getByRole('region',{name:'Data model',exact:true}).getByRole('button',{name:/^Category People/}).click();
  const side=page.locator('.la-side');
  await side.getByRole('textbox',{name:'New field'}).fill('Portrait');
  await page.keyboard.press('Enter');
  await side.getByRole('combobox',{name:'Type of Portrait'}).click();
  await page.getByRole('option',{name:'Image',exact:true}).click();
  await expect.poll(async()=>(await stored(root,category)).attributes).toEqual([{key:'portrait',name:'Portrait',type:'image'}]);
  await page.getByRole('treeitem',{name:'Mara'}).click();
  await expect(panel(page).getByRole('button',{name:'Add image to Portrait'})).toBeVisible();
});
test('a file goes into a table cell at once, and undo still knows the edit before it',async({fixture:{page,root}})=>{
  await put(root,[people,mara]);
  await openRecords(page);
  const row=page.getByRole('row').filter({has:page.getByRole('gridcell',{name:/^Mara.* · Name$/})}),cell=row.getByRole('gridcell',{name:/· Art$/});
  await cell.getByLabel('File for').setInputFiles({name:'Mara at sea.svg',mimeType:'image/svg+xml',buffer:svg});
  await expect(cell.locator('img')).toBeVisible();
  await expect.poll(async()=>(await stored(root,mara)).attributes?.art?.id).toBeTruthy();
  await expect(cell.getByRole('alert')).toHaveCount(0);
  // A second upload adds a file to the project between two edits.
  const script=row.getByRole('gridcell',{name:/· Script$/}),undo=page.getByRole('button',{name:'Undo last change'});
  await script.getByLabel('File for').setInputFiles({name:'Scene.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 one')});
  await expect(script).toContainText('Scene.pdf');
  await undo.click();
  await expect.poll(async()=>Object.keys((await stored(root,mara)).attributes??{})).toEqual(['art']);
  await undo.click();
  await expect.poll(async()=>Object.keys((await stored(root,mara)).attributes??{})).toEqual([]);
});
