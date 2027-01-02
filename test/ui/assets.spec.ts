import {test,expect,visit,find,stored,readSaved} from './session';
import type {Page} from 'playwright/test';
import {deflateSync,crc32} from 'node:zlib';
import {readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
const {parseDoc}=require('../../core/v2/document.cjs');

function png(side:number,color:number[]){
  const chunk=(type:string,body:Buffer)=>{
    const head=Buffer.alloc(4),tail=Buffer.alloc(4),data=Buffer.concat([Buffer.from(type),body]);
    head.writeUInt32BE(body.length);tail.writeUInt32BE(crc32(data)>>>0);
    return Buffer.concat([head,data,tail]);
  };
  const size=Buffer.alloc(13);
  size.writeUInt32BE(side);size.writeUInt32BE(side,4);size.set([8,2],8);
  const row=Buffer.concat([Buffer.alloc(1),...Array(side).fill(Buffer.from(color))]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',size),chunk('IDAT',deflateSync(Buffer.concat(Array(side).fill(row)))),chunk('IEND',Buffer.alloc(0))]);
}
const portrait={name:'Captain.png',mimeType:'image/png',buffer:png(48,[230,90,70])};
const docker={name:'Docker.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#2496ed" d="M2 8h20v10H2z"/></svg>')};
async function collections(root:string){
  const files=(await readdir(join(root,'assets'),{recursive:true}).catch(()=>[])) as string[];
  const docs=await Promise.all(files.filter(file=>file.endsWith('collection.md')).map(async file=>parseDoc('assets/'+file,await readSaved(join(root,'assets',file)))));
  return {images:files.filter(file=>/\.(png|svg|jpg|webp)$/.test(file)),items:docs.flatMap(doc=>doc.items??[])};
}
const inspector=(page:Page)=>page.locator('.li-inspector');
async function pictures(page:Page){
  await inspector(page).getByRole('button',{name:'Change image'}).first().click();
  await inspector(page).getByRole('button',{name:'Images',exact:true}).click();
}
const upload=(page:Page,...files:(typeof portrait)[])=>page.locator('input[type=file]').setInputFiles(files);
const images=(page:Page)=>page.getByRole('listbox',{name:'Images'});

test('one picker for a service and a character',async({example})=>{
  const {page,root}=await example('ferry');
  const outside:string[]=[];
  page.on('request',request=>{if(!/^(http:\/\/(127\.0\.0\.1|localhost)|blob:|data:|file:.*\/dist\/studio\/)/.test(request.url()))outside.push(request.url())});
  await visit(page,'Booking API');
  await pictures(page);
  await upload(page,portrait);
  await expect(images(page).getByRole('option',{name:'Captain',selected:true})).toBeVisible();
  await expect(inspector(page).locator('.li-picture img')).toBeVisible();
  await upload(page,docker);
  await expect(images(page).getByRole('option',{name:'Docker',selected:true})).toBeVisible();
  // The same bytes are stored once, whoever uses them.
  await visit(page,'Capacity');
  await pictures(page);
  await upload(page,{...portrait,name:'Another name.png'});
  await expect(images(page).getByRole('option',{name:'Captain',selected:true})).toBeVisible();
  await expect.poll(async()=>(await collections(root)).images.length).toBe(2);
  // An image in use says where, and is not deleted from under a record.
  await expect(inspector(page).getByText('Used in 1 place')).toBeVisible();
  await inspector(page).getByRole('button',{name:'Delete Captain'}).click();
  await page.getByRole('button',{name:'Delete image'}).click();
  await expect(inspector(page).getByRole('alert')).toContainText('still used');
  // Files that lie about themselves never reach the project.
  await upload(page,{name:'Script.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')});
  await expect(inspector(page).getByRole('alert')).toContainText('scripts');
  await upload(page,{name:'Photo.png',mimeType:'image/png',buffer:Buffer.from('not a picture at all')});
  await expect(inspector(page).getByRole('alert')).toContainText('not a PNG');
  await upload(page,{name:'Huge.png',mimeType:'image/png',buffer:Buffer.alloc(8*1024*1024+1)});
  await expect(inspector(page).getByRole('alert')).toContainText('too large');
  expect((await collections(root)).images).toHaveLength(2);
  expect(outside).toEqual([]);
});

test('a picture that comes before the list of images joins the set that is there',async({example},info)=>{
  test.skip(info.project.name!=='browser','Only the browser lets the test hold an answer back.');
  const {page,root}=await example('ferry');
  await visit(page,'Booking API');
  await pictures(page);
  await upload(page,portrait);
  await expect(images(page).getByRole('option',{name:'Captain',selected:true})).toBeVisible();
  await page.route('**/api/v2/query',async route=>{
    const query=route.request().postDataJSON();
    if(JSON.stringify(query).includes('"assets"')&&JSON.stringify(query).includes('"limit":60'))await new Promise(done=>setTimeout(done,2500));
    await route.continue();
  });
  await visit(page,'Capacity');
  await pictures(page);
  await upload(page,{...portrait,name:'Another name.png'});
  await expect(images(page).getByRole('option',{name:'Captain',selected:true})).toBeVisible();
  const {images:files,items}=await collections(root);
  expect(files).toHaveLength(1);expect(items).toHaveLength(1);
  await page.unrouteAll({behavior:'ignoreErrors'});
});

test('a record without its own picture shows the one of its category',async({example})=>{
  const {page,root}=await example('ferry');
  await visit(page,'Notifier');
  await pictures(page);
  await upload(page,docker);
  await expect(images(page).getByRole('option',{name:'Docker',selected:true})).toBeVisible();
  await page.getByRole('treeitem',{name:'Data model'}).click();
  await page.getByRole('region',{name:'Data model'}).getByRole('button',{name:/^Category Services/}).click();
  const editor=page.getByRole('complementary',{name:'Category Services'});
  await editor.getByRole('button',{name:'Picture',exact:true}).click();
  await editor.getByRole('button',{name:'Images',exact:true}).click();
  await editor.getByRole('option',{name:'Docker'}).click();
  await expect(editor.getByRole('button',{name:'Remove image'})).toBeVisible();
  await expect.poll(async()=>(await stored(root,{kind:'category',id:'cat-service'})).asset).toBeTruthy();
  await visit(page,'Notifier');
  await pictures(page);
  await inspector(page).getByRole('button',{name:'Remove image'}).click();
  await expect(images(page).getByRole('option',{selected:true})).toHaveCount(0);
  await expect(inspector(page).locator('.li-picture img')).toBeVisible();
  // A file deleted by someone else leaves the ordinary symbol, not a hole.
  for(const file of (await collections(root)).images)await rm(join(root,'assets',file));
  await page.reload();
  await visit(page,'Notifier');
  await expect(inspector(page).locator('.li-picture [data-state=missing] svg').first()).toBeVisible();
  await expect(inspector(page).locator('.li-picture img')).toHaveCount(0);
});

test('a board gives a record a picture of its own and takes it back',async({example})=>{
  const {page}=await example('ferry');
  await visit(page,'Capacity');
  await pictures(page);
  await upload(page,portrait);
  await expect(images(page).getByRole('option',{name:'Captain',selected:true})).toBeVisible();
  await images(page).getByRole('option',{name:'Captain'}).click();
  await expect(images(page).getByRole('option',{selected:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Add to project'}).click();
  await page.getByRole('menuitem',{name:'Board',exact:true}).click();
  await page.getByRole('button',{name:'Add records'}).first().click();
  const dialog=page.getByRole('dialog',{name:'Add records'});
  await dialog.getByRole('searchbox').fill('Capacity');
  await dialog.getByRole('option',{name:/^Capacity/}).first().click();
  await dialog.getByRole('button',{name:'Add 1'}).click();
  const node=page.locator('.la-board').getByRole('button',{name:/^Capacity/}).first();
  await expect(node).toBeVisible();
  await expect(node.locator('img')).toHaveCount(0);
  await node.click({button:'right'});
  await page.getByRole('menuitem',{name:'Picture on this page'}).click();
  await page.getByRole('dialog').getByRole('option',{name:'Captain'}).click();
  await expect(page.getByRole('dialog').getByRole('option',{name:'Captain',selected:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(node.locator('img')).toBeVisible();
  await find(page,'Capacity');
  await expect(inspector(page).locator('.li-picture img')).toHaveCount(0);
});
