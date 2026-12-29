const {chromium,expect}=require('playwright/test');
const {home,preview}=require('../../core/preview.cjs');
const {writeProject,readProject}=require('../../core/project.cjs');
const {importV1}=require('../../core/v2/import.cjs');
const {parseDoc}=require('../../core/v2/document.cjs');
const {mkdtemp,rm,readFile}=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {create}=require('../../prototype/starters.js');
const Lore=require('../../prototype/lore.js');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const {PNG}=require('pngjs');
const assert=require('node:assert/strict');

async function checkHeader(page) {
  const views=page.locator('.board .layout');
  await expect(views).toBeVisible();
  const [v,p,s]=await Promise.all([views,page.locator('#projectButton'),page.locator('.top-right')].map(el=>el.boundingBox()));
  expect(p.x+p.width).toBeLessThan(s.x);
  expect(v.x+v.width).toBeLessThanOrEqual(page.viewportSize().width);
  if(v.y<p.y+p.height){
    expect(v.x).toBeGreaterThan(p.x+p.width);
    expect(v.x+v.width).toBeLessThan(s.x);
  }else expect(v.x).toBeLessThan(p.x);
  expect(await views.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
}
async function gallery(browser,url,width){
  const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(4500);
  try{
    await page.goto(url+'?kit=appearance');
    const d=page.locator('#dialog'),panel=page.locator('#drawer');
    await button(panel,'Change image').click();
    await button(d,'People').click();
    await button(d,'Nera').click();
    await button(d,'Diamond').click();
    await button(d,'Cancel').click();
    await button(panel,'Appearance').click();
    await expect(button(d,'Save')).toBeDisabled();
    await button(d,'Nera').click();
    await button(d,'Hexagon').click();
    await button(d,'Save').click();
    await expect(page.locator('#dots .node[data-shape="hexagon"]')).toHaveCount(2);
    await expect(page.locator('#dots .main .portrait')).toBeVisible();
    await button(panel,'Open in Wiki').click();
    await checkHeader(page);
    await expect(page.locator('#article .lead .portrait')).toBeVisible();
    await button(page.locator('#article'),'Edit').click();
    const form=page.locator('#wikiEditor');
    await button(form,'Change image').click();
    await button(form,'Icons').click();
    const results=form.locator('.ln-results');
    const thumb=await results.evaluate(el=>{
      const style=getComputedStyle(el,'::-webkit-scrollbar-thumb');
      return {color:style.backgroundColor, radius:parseFloat(style.borderRadius),
        track:getComputedStyle(el,'::-webkit-scrollbar-track').backgroundColor,
        fits:el.scrollWidth===el.clientWidth, overflows:el.scrollHeight>el.clientHeight};
    });
    expect(thumb.fits&&thumb.overflows).toBe(true);
    expect(thumb.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(thumb.radius).toBeGreaterThan(0);
    expect(thumb.track).toBe('rgba(0, 0, 0, 0)');
    if(width===1328){
      await results.scrollIntoViewIfNeeded();
      const box=await results.boundingBox();
      await page.mouse.move(box.x+box.width-6,box.y+12);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width-6,box.y+90,{steps:6});
      await page.mouse.up();
      await expect.poll(()=>results.evaluate(el=>el.scrollTop)).toBeGreaterThan(100);
      await results.evaluate(el=>el.scrollTop=0);
      await page.emulateMedia({forcedColors:'active'});
      expect(await results.evaluate(el=>getComputedStyle(el,'::-webkit-scrollbar-thumb').borderRadius)).toBe('0px');
      await page.emulateMedia({forcedColors:'none'});
    }
    const lookup=form.getByRole('searchbox',{name:'Search icons'});
    await lookup.press('Enter');
    await expect(form.locator('.ln-preview .portrait')).toBeVisible();
    for(const key of ['git','go','database']){
      await lookup.fill(key);
      await lookup.press('Enter');
      await expect(form.locator('.ln-preview use')).toHaveAttribute('href','#i-'+key);
    }
    await lookup.fill('    ');
    await lookup.press('Enter');
    await expect(form.locator('.ln-preview use')).toHaveAttribute('href','#i-database');
    await lookup.fill('');
    await lookup.press('ArrowDown');
    await expect(button(form,'Docker')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(button(form,'Kubernetes')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(form.locator('.ln-symbols button:focus')).toHaveCount(0);
    await lookup.fill('cloud');
    await lookup.press('ArrowDown');
    await expect(button(form,'Cloud')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(button(form,'Cloudflare')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(button(form,'Cloud')).toBeFocused();
    await lookup.fill('k8s');
    await expect(button(form,'Kubernetes')).toBeVisible();
    await lookup.fill('nonexistent!');
    await expect(form.getByRole('status').filter({hasText:'No icons found'})).toBeVisible();
    await lookup.press('Escape');
    await form.getByRole('combobox',{name:'Icon group'}).click();
    await page.getByRole('option',{name:'Data & API',exact:true}).click();
    await expect(button(form,'Webhook')).toBeVisible();
    await expect(button(form,'Docker')).toHaveCount(0);
    await form.getByRole('combobox',{name:'Icon group'}).click();
    await page.getByRole('option',{name:'All icons',exact:true}).click();
    await lookup.fill('postgres');
    await lookup.press('Enter');
    await expect(form.locator('.ln-preview use')).toHaveAttribute('href','#i-postgresql');
    await lookup.fill('anchor');
    await button(form,'Anchor').click();
    await button(form,'Save').click();
    await expect(page.locator('#article .lead use')).toHaveAttribute('href','#i-anchor');
    await button(page.locator('#article'),'Appearance').click();
    await expect(button(d,'Anchor')).toBeInViewport({ratio:1});
    await button(d,'Cancel').click();
    await page.locator('#network').click();
    await expect(page.locator('.node[data-entity="0"] use')).toHaveAttribute('href','#i-anchor');
    if(await panel.isVisible())await button(panel,'Close panel').click();
    await checkHeader(page);
    await page.locator('#projectButton').click();
    await page.locator('#schema').click();
    await button(d,'Add subcategory').click();
    await expect(button(d,'Inherit')).toHaveAttribute('aria-pressed','true');
    await d.getByRole('textbox',{name:'Name',exact:true}).fill('Conductors');
    await d.getByRole('textbox',{name:'Singular name'}).fill('Conductor');
    await button(d,'Square').click();
    await button(d,'Create').click();
    await expect(button(d,'Square')).toHaveAttribute('aria-pressed','true');
    await button(d,'Inherit').click();
    await expect(d).toContainText('Inherited · hexagon');
    await button(d,'Close').click();
    expect(errors).toEqual([]);
    console.log('Header, presets, cancel, shape inheritance, Wiki, icons passed at',width);
  } finally {await page.close()}
}
async function disk(browser){
  const dir=await mkdtemp(path.join(os.tmpdir(),'lore-appearance-'));
  const root=path.join(dir,'source'),copy=path.join(dir,'copy');
  let app,page;
  try{
    const model=create('Night train','story');
    model.groups.push({...model.groups[0],id:'drivers',parent:'characters',name:'Drivers'});
    model.objects[1].group='drivers';
    await require('node:fs/promises').mkdir(root);
    await writeProject(root,{files:[...Lore.pack(model)]},true);
    app=await preview(root);
    page=await browser.newPage({reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(app.url);
    const d=page.locator('#dialog'),a=page.locator('#article');
    await page.locator('#wikiMode').click();
    await button(a,'Appearance').click();
    const input=d.locator('input[type=file]');
    await input.setInputFiles({name:'bad.png',mimeType:'image/png',buffer:Buffer.from('<svg/>')});
    await expect(d.getByRole('alert')).toContainText('Choose a PNG');
    const oversized=Buffer.alloc(24);
    Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(oversized);
    oversized.writeUInt32BE(8500,16);
    oversized.writeUInt32BE(5000,20);
    await input.setInputFiles({name:'huge.png',mimeType:'image/png',buffer:oversized});
    await expect(d.getByRole('alert')).toContainText('40 megapixels');
    const image=new PNG({width:260,height:200});
    for(let i=0;i<image.data.length;i+=4)image.data.writeUInt32BE(0xf06830ff,i);
    const file={name:'Ticket.png',mimeType:'image/png',buffer:PNG.sync.write(image)};
    for(const format of ['jpeg','webp']){
      const data=await page.evaluate(format=>{
        const canvas=document.createElement('canvas');
        canvas.width=170;canvas.height=300;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#3366ee';ctx.fillRect(50,130,50,80);
        return canvas.toDataURL('image/'+format).split(',')[1];
      },format);
      await input.setInputFiles({name:'Sample.'+format,mimeType:'image/'+format,buffer:Buffer.from(data,'base64')});
      await expect(d.locator('.ln-preview img')).toBeVisible();
      await expect.poll(()=>d.locator('.ln-preview img').evaluate(el=>el.naturalWidth)).toBe(256);
      await button(d,'Remove').click();
    }
    await input.setInputFiles(file);
    await expect(d.locator('.ln-preview img')).toBeVisible();
    await button(d,'Square').click();
    await button(d,'Save').click();
    await expect(d).toBeHidden();
    await page.locator('#tree summary').filter({hasText:'Drivers'}).click();
    await button(page.locator('#tree'),'Ori').click();
    await button(a,'Appearance').click();
    await button(d,'Project').click();
    await button(d,'Ticket').click();
    await expect(button(d,'Inherit')).toHaveAttribute('aria-pressed','true');
    await button(d,'Save').click();
    await expect(d).toBeHidden();
    const saved=page.waitForResponse(r=>r.request().method()==='POST');
    await page.keyboard.press('Control+s');
    expect((await saved).status()).toBe(200);
    await expect(page.locator('#projectButton.hasChanges')).toHaveCount(0);
    const result=await readProject(root);
    assert.equal(result.model.images.length,1);
    const [img]=result.model.images;
    const corrupted=structuredClone(result.model);
    const bytes=Buffer.from(img.webp,'base64');
    const frame=bytes.indexOf('VP8 ');
    assert.ok(frame>=12);
    bytes[frame+11]=0;
    corrupted.images[0].webp=bytes.toString('base64');
    assert.throws(()=>Lore.pack(corrupted),/WebP/);
    for(const obj of result.model.objects.slice(0,2))assert.equal(obj.image,img.id);
    assert.equal(result.model.groups[0].shape,'square');
    assert.equal(result.model.groups.at(-1).shape,undefined);
    assert.ok(result.files.has('images/'+img.id+'.md'));
    await page.reload();
    await page.locator('#wikiMode').click();
    await expect(a.locator('img.portrait')).toBeVisible();
    await expect.poll(()=>a.locator('img.portrait').evaluate(el=>el.naturalWidth)).toBe(256);
    await button(a,'Appearance').click();
    await input.setInputFiles(file);
    await expect(d.locator('.ln-preview img')).toBeVisible();
    await expect(button(d,'Save')).toBeDisabled();
    await button(d,'Remove').click();
    await button(d,'Save').click();
    await expect(a.locator('img.portrait')).toHaveCount(0);
    await page.locator('#network').click();
    await expect(page.locator('#dots .node[data-shape="square"]')).toHaveCount(2);
    await expect(page.locator('#dots [data-entity="1"] img')).toBeVisible();
    const {idMap}=await importV1(root,copy);
    async function read(key){return parseDoc(key,await readFile(path.join(copy,key)))}
    const manifest=await read('assets/portraits/collection.md');
    assert.equal(manifest.items.length,1);
    const item=manifest.items[0];
    assert.deepEqual(await readFile(path.join(copy,'assets','portraits',item.path)),Buffer.from(img.webp,'base64'));
    const category='categories/'+idMap.groups.characters+'/';
    assert.equal((await read(category+'category.md')).shape,'square');
    const doc=await read(category+'objects/'+idMap.objects.tess+'.md');
    assert.equal(doc.asset.id,item.id);
    await page.locator('#wikiMode').click();
    await button(a,'Appearance').click();
    await button(d,'Icons').click();
    await d.getByRole('searchbox',{name:'Search icons'}).fill('docker');
    await button(d,'Docker').click();
    await button(d,'Save').click();
    const saveIcon=page.waitForResponse(r=>r.request().method()==='POST');
    await page.keyboard.press('Control+s');
    expect((await saveIcon).status()).toBe(200);
    await page.reload();
    await expect(page.locator('#dots .main use')).toHaveAttribute('href','#i-docker');
    await page.locator('#details').click();
    await expect(page.locator('#inspector use[href="#i-docker"]').first()).toBeVisible();
    await page.locator('#wikiMode').click();
    await expect(a.locator('.lead use')).toHaveAttribute('href','#i-docker');
    const imported=path.join(dir,'symbol');
    await importV1(root,imported);
    const savedIcon=category+'objects/'+idMap.objects.tess+'.md';
    assert.equal(parseDoc(savedIcon,await readFile(path.join(imported,savedIcon))).symbol,'docker');
    const large=structuredClone(result.model);
    for(let i=2;i<=97;i++)large.images.push({...img,id:'image'+i,name:'Portrait '+i});
    large.objects[0].image='image97';
    const many=path.join(dir,'many'),migrated=path.join(dir,'migrated');
    await require('node:fs/promises').mkdir(many);
    await writeProject(many,{files:[...Lore.pack(large)]},true);
    await importV1(many,migrated);
    const key=category+'objects/'+idMap.objects.tess+'.md';
    const {asset}=parseDoc(key,await readFile(path.join(migrated,key)));
    assert.equal(asset.collection,'portraits-2');
    assert.deepEqual(await readFile(path.join(migrated,'assets',asset.collection,asset.id+'.webp')),Buffer.from(img.webp,'base64'));
    expect(errors).toEqual([]);
    console.log('Image validation, reuse, removal, folder round trip and v2 import passed');
  } finally {
    await page?.close();await app?.close();await rm(dir,{recursive:true,force:true});
  }
}
(async()=>{
  const app=await home(0);
  let browser;
  try{
    browser=await chromium.launch({ignoreDefaultArgs:['--hide-scrollbars'],
      ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'})});
    for(const width of [1328,1024,390,320])await gallery(browser,app.url,width);
    await disk(browser);
  } finally {await browser?.close();await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
