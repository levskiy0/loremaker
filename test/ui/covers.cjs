const { expect } = require('playwright/test');

async function sample(page,type='png'){
  const bytes=await page.evaluate(type=>{
    const canvas=document.createElement('canvas');
    canvas.width=480;
    canvas.height=960;
    const brush=canvas.getContext('2d');
    for(const [index,color] of ['#0000ff','#00ff00','#ff0000'].entries()){
      brush.fillStyle=color;
      brush.fillRect(0,index*320,480,320);
    }
    return canvas.toDataURL('image/'+type).split(',')[1];
  },type);
  return {name:'Portrait.'+type,mimeType:'image/'+type,buffer:Buffer.from(bytes,'base64')};
}

async function covers(browser,url,width){
  const page=await browser.newPage({viewport:{width,height:844}});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{
    if(req.method()!=='GET'||!['blob:',new URL(url).protocol].includes(new URL(req.url()).protocol))errors.push(req.method());
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const card=name=>page.getByRole('listitem').filter({has:button(name)});
  const cover=name=>button('Change cover for '+name);
  const modal=page.getByRole('dialog',{name:'Project cover'});
  const upload=modal.locator('input[type=file]');
  const picture=card('North').locator('.lh-preview img');
  const southHash=()=>card('South').locator('.lh-preview img').evaluate(async img=>{
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
    const brush=canvas.getContext('2d');
    brush.drawImage(img,0,0);
    const data=brush.getImageData(0,0,canvas.width,canvas.height).data;
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));
  });
  const color=async()=>picture.evaluate(async img=>{
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,img.naturalWidth/2,img.naturalHeight/2,1,1,0,0,1,1);
    return [img.naturalWidth,img.naturalHeight,...Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3)).map(n=>n>200)];
  });
  try{
    await page.goto(url);
    for(const name of ['North','South']){
      await button('Story').click();
      await page.getByLabel('Project name').fill(name);
      await button('Create project').click();
      await expect(page.locator('#projectName')).toHaveText(name);
      await button('Home').click();
    }
    await button('Grid view').click();
    await cover('North').click();
    await expect(modal).toBeVisible();
    await expect(button('Save cover')).toBeDisabled();
    await upload.setInputFiles({name:'bad.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
    await expect(modal.getByRole('alert')).toContainText('PNG');
    await expect(button('Save cover')).toBeDisabled();
    await upload.setInputFiles(await sample(page));
    await expect(modal.locator('canvas')).toBeVisible();
    expect(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth)).toBe(true);
    await button('Save cover').click();
    await expect(modal).toHaveCount(0);
    await expect(cover('North')).toBeFocused();
    expect(await color()).toEqual([768,384,false,true,false]);
    await expect(card('South').locator('.lh-art')).toHaveCount(1);
    await expect(button('Story').locator('.lh-art')).toHaveCount(1);
    await cover('South').click();
    await upload.setInputFiles(await sample(page,'webp'));
    await modal.locator('canvas').press('Home');
    await button('Save cover').click();
    await expect(modal).toHaveCount(0);
    const south=await southHash();
    await button('Star North').click();
    await expect(button('Unstar North')).toBeVisible();
    await page.reload();
    await button('List view').click();
    expect(await color()).toEqual([768,384,false,true,false]);
    expect(await southHash()).toEqual(south);
    await cover('North').click();
    await page.keyboard.press('Control+k');
    await button('Use default').press('Enter');
    await expect(button('Upload image')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'Recent projects'})).toBeVisible();
    await cover('North').click();
    await expect(modal.locator('img')).toBeVisible();
    await upload.setInputFiles(await sample(page,'jpeg'));
    await modal.locator('canvas').press('End');
    await button('Save cover').click();
    await expect(modal).toHaveCount(0);
    await card('North').getByRole('button',{name:'North',exact:true}).click();
    await expect(page.locator('#projectName')).toHaveText('North');
    await button('Home').click();
    await expect(button('Unstar North')).toBeVisible();
    expect(await color()).toEqual([768,384,true,false,false]);
    expect(await southHash()).toEqual(south);
    await cover('North').click();
    await button('Use default').click();
    await button('Save cover').click();
    await expect(modal).toHaveCount(0);
    await expect(card('North').locator('.lh-art')).toHaveCount(1);
    expect(await southHash()).toEqual(south);
    await page.reload();
    await expect(card('North').locator('.lh-art')).toHaveCount(1);
    await expect(picture).toHaveCount(0);
    expect(await southHash()).toEqual(south);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    console.log('Custom covers, crop, persistence, cancel and reset passed at '+width+' px');
  }finally{await page.close()}
}

// Keep pixels and storage checks independent of the app's image helpers.
async function coverFailures(browser,url){
  const context=await browser.newContext({viewport:{width:1180,height:800}});
  const errors=[];
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  context.on('request',r=>{
    if(r.method()!=='GET'||r.postDataBuffer()||!['blob:',new URL(url).origin].some(prefix=>r.url().startsWith(prefix)))errors.push(r.method());
  });
  const page=await context.newPage();
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  const input=p=>p.getByLabel('Cover image file');
  const picture=p=>p.locator('.lh-rows .lh-preview img');
  const open=p=>button(p,'Change cover for Twin').first().click();
  const save=async p=>{
    await button(p,'Save cover').click();
    await expect(p.getByRole('dialog')).toHaveCount(0);
  };
  const hash=()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{
      const r=indexedDB.open('lore.projects');
      r.onsuccess=()=>resolve(r.result);
    });
    const result=await new Promise(resolve=>{
      const req=db.transaction('files').objectStore('files').getAll();
      req.onsuccess=()=>resolve(req.result.map(m=>[...m]));
    });
    db.close();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(result))))).join('.');
  });
  const stored=()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{
      const r=indexedDB.open('lore.covers');
      r.onsuccess=()=>resolve(r.result);
    });
    const files=await new Promise(resolve=>{
      const r=db.transaction('thumbnails').objectStore('thumbnails').getAll();
      r.onsuccess=()=>resolve(r.result);
    });
    db.close();
    return Promise.all(files.map(async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).join('.')));
  });
  const colors=p=>picture(p).evaluate(async img=>{
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=768;canvas.height=384;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0);
    return [80,384,670].map(x=>Array.from(ctx.getImageData(x,185,1,1).data));
  });
  try{
    await page.goto(url);
    for(let i=0;i<2;i++){
      await button(page,'Story').click();
      await page.getByLabel('Project name').fill('Twin');
      await button(page,'Create project').click();
      await expect(page.locator('#projectName')).toHaveText('Twin');
      await button(page,'Home').click();
    }
    const before=await hash();
    await open(page);
    const photo=await sample(page,'jpeg');
    // EXIF orientation 6 rotates the upright red band to the left.
    const orientation=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex');
    photo.buffer=Buffer.concat([photo.buffer.subarray(0,2),orientation,photo.buffer.subarray(2)]);
    await input(page).setInputFiles(photo);
    const preview=page.getByRole('dialog').locator('canvas');
    await expect(preview).toBeVisible();
    const expected=await preview.evaluate(c=>[80,384,670].map(x=>Array.from(c.getContext('2d').getImageData(x,185,1,1).data)));
    expect(expected.map(r=>r.map(n=>n>200))).toEqual([[true,false,false,true],[false,true,false,true],[false,false,true,true]]);
    await save(page);
    for(const view of ['Grid view','List view']){
      await button(page,view).click();
      await expect(picture(page)).toHaveCount(1);
      const pixels=await colors(page);
      expect(pixels.flat().every((n,i)=>Math.abs(n-expected.flat()[i])<=12)).toBe(true);
      const ratio=await picture(page).evaluate(img=>img.clientWidth/img.clientHeight);
      expect(Math.abs(ratio-2)).toBeLessThan(.06);
    }
    const initial=await stored();
    expect(initial.length).toBe(1);
    await open(page);
    const padded=await sample(page);
    const incomplete={...padded,buffer:padded.buffer.subarray(0,56)};
    padded.buffer=Buffer.concat([padded.buffer],10*1024*1024+1);
    for(const [file,reason] of [
      [padded,'10 MB'],
      [{name:'wrong.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')},'PNG, JPEG or WebP'],
      [{name:'truncated.png',mimeType:'image/png',buffer:Buffer.from('89504e470d0a1a0a0000000d494844520000001000000010','hex')},'Cannot read'],
      [{name:'too-large.png',mimeType:'image/png',buffer:Buffer.from('89504e470d0a1a0a0000000d494844520000271000002710','hex')},'40 megapixels'],
      [incomplete,'Cannot read']
    ]){
      await input(page).setInputFiles(file);
      await expect(page.getByRole('alert')).toContainText(reason);
      await expect(button(page,'Save cover')).toBeDisabled();
    }
    await button(page,'Cancel').click();
    await open(page);
    await page.evaluate(()=>{
      const read=window.createImageBitmap;
      window.createImageBitmap=(...args)=>new Promise(resolve=>{
        window.resumeDecode=()=>{window.createImageBitmap=read;resolve(read(...args));};
      });
    });
    await input(page).setInputFiles(await sample(page));
    await expect(button(page,'Preparing…')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!!window.resumeDecode);
    await page.evaluate(()=>window.resumeDecode());
    expect(await stored()).toEqual(initial);
    await open(page);
    await input(page).setInputFiles(await sample(page));
    await expect(preview).toBeVisible();
    await page.keyboard.press('Escape');
    expect(await stored()).toEqual(initial);
    await open(page);
    const webp=await sample(page,'webp');
    await input(page).setInputFiles(webp);
    await page.evaluate(()=>{
      const canvas=HTMLCanvasElement.prototype;
      const encode=canvas.toBlob;
      canvas.toBlob=function(cb){
        canvas.toBlob=encode;
        window.finishSave=()=>cb(null);
      };
    });
    await button(page,'Save cover').click();
    await page.keyboard.press('Escape');
    await expect(button(page,'Saving…')).toBeVisible();
    await page.evaluate(()=>window.finishSave());
    await expect(page.getByRole('alert')).toContainText('create a cover');
    expect(await stored()).toEqual(initial);
    await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==='thumbnails'){
          IDBObjectStore.prototype.put=put;
          throw new DOMException('Out of space','QuotaExceededError');
        }
        return put.apply(this,args);
      };
    });
    await button(page,'Save cover').click();
    await expect(page.getByRole('alert')).toContainText('Could not save');
    expect(await stored()).toEqual(initial);
    await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        const req=put.apply(this,args);
        if(this.name==='thumbnails'){
          IDBObjectStore.prototype.put=put;
          req.addEventListener('success',()=>this.transaction.abort());
        }
        return req;
      };
    });
    await button(page,'Save cover').click();
    await expect(page.getByRole('alert')).toContainText('Could not save');
    expect(await stored()).toEqual(initial);
    await save(page);
    expect(await stored()).not.toEqual(initial);

    const other=await context.newPage();
    await other.goto(url);
    await open(other);
    await input(other).setInputFiles(webp);
    await open(page);
    await input(page).setInputFiles(await sample(page));
    await preview.press('End');
    await save(page);
    const middle=await stored();
    expect(middle).not.toEqual(initial);
    expect(middle.length).toBe(1);
    await save(other);
    // Even a background tab must not keep displaying the losing save.
    await expect.poll(async()=> (await colors(page))[1][1]).toBeGreaterThan(240);
    expect(await stored()).not.toEqual(middle);
    // Exercise the focus fallback separately, without a channel notification.
    await other.evaluate(()=>{BroadcastChannel.prototype.postMessage=()=>{};});
    await open(other);
    await input(other).setInputFiles(webp);
    await other.getByRole('dialog').locator('canvas').press('Home');
    await save(other);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect.poll(async()=> (await colors(page))[1][2]).toBeGreaterThan(240);
    await other.close();

    const wide=await page.evaluate(()=>{
      const c=document.createElement('canvas');
      c.width=3200;c.height=32;
      c.getContext('2d').fillRect(0,0,24,32);
      return c.toDataURL().split(',')[1];
    });
    await open(page);
    await input(page).setInputFiles({name:'wide.png',mimeType:'image/png',buffer:Buffer.from(wide,'base64')});
    await preview.press('Home');
    await save(page);
    await expect.poll(async()=>(await colors(page)).map(c=>c[3])).toEqual([255,0,0]);
    expect((await stored()).length).toBe(1);
    await open(page);
    await button(page,'Use default').click();
    await save(page);
    expect(await stored()).toEqual([]);
    await open(page);
    await input(page).setInputFiles(webp);
    await save(page);
    expect((await stored()).length).toBe(1);
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const request=indexedDB.deleteDatabase('lore.covers');
      request.onsuccess=()=>resolve(true);
      request.onerror=request.onblocked=()=>reject(Error('Cover database still in use'));
    }));
    await page.reload();
    await expect(page.locator('.lh-rows .lh-art')).toHaveCount(2);
    expect(await hash()).toBe(before);
    expect(errors).toEqual([]);
    console.log('EXIF, transparency, quota failure, cancel, duplicate names, racing tabs and independent project bytes passed');
  }finally{await context.close();}
}
module.exports={covers,coverFailures};
