const { expect } = require('playwright/test');

// Three flat bands along the long axis. Sample well inside each band after cropping.
async function bands(page,width,height,edges,type,colors){
  const bytes=await page.evaluate(({width,height,edges,type,colors})=>{
    const canvas=document.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    const ctx=canvas.getContext('2d');
    const stops=[0,...edges,Math.max(width,height)];
    colors.forEach(([r,g,b,a],i)=>{
      ctx.fillStyle=`rgba(${r},${g},${b},${a/255})`;
      const size=stops[i+1]-stops[i];
      if(width>height)ctx.fillRect(stops[i],0,size,height);
      else ctx.fillRect(0,stops[i],width,size);
    });
    return canvas.toDataURL('image/'+type).split(',')[1];
  },{width,height,edges,type,colors});
  return {name:'Bands.'+type,mimeType:'image/'+type,buffer:Buffer.from(bytes,'base64')};
}

async function pixels(target){
  return target.evaluate(async element=>{
    let canvas=element;
    if(element instanceof HTMLImageElement){
      await element.decode();
      canvas=document.createElement('canvas');
      canvas.width=element.naturalWidth;
      canvas.height=element.naturalHeight;
      canvas.getContext('2d').drawImage(element,0,0);
    }
    const ctx=canvas.getContext('2d');
    return [1,2,3].map(i=>Array.from(ctx.getImageData(i*192,i*96,1,1).data));
  });
}

function compare(actual,expected,label){
  expected.forEach((pixel,i)=>pixel.forEach((value,c)=>{
    expect(Math.abs(actual[i][c]-value),`${label} landmark ${i+1} ${'RGBA'[c]}`).toBeLessThanOrEqual(12);
  }));
}

async function coverPixels(browser,url){
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog',{name:'Project cover'});
  const frame=dialog.locator('.lh-frame');
  const canvas=frame.locator('canvas');
  const thumbnail=page.locator('.lh-rows .lh-preview');
  const image=thumbnail.locator('img');
  const background=target=>target.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.backgroundColor,style.backgroundImage];
  });
  const opaque=[[255,0,0,255],[0,255,0,255],[0,0,255,255]];
  async function open(width,height,edges,type='png',colors=opaque){
    await button('Change cover for Bands').click();
    await frame.drop({files:await bands(page,width,height,edges,type,colors)});
    await expect(canvas).toBeVisible();
  }
  async function save(label,expected=opaque){
    const preview=await pixels(canvas);
    compare(preview,expected,label+' preview');
    const backdrop=await background(frame);
    await button('Save cover').click();
    await expect(dialog).toHaveCount(0);
    await page.reload();
    for(const view of ['Grid view','List view']){
      await button(view).click();
      await expect(image).toBeVisible();
      compare(await pixels(image),preview,label+' '+view);
      expect(await image.evaluate(img=>[img.naturalWidth,img.naturalHeight])).toEqual([768,384]);
      const box=await image.boundingBox();
      expect(Math.abs(box.width/box.height-2)).toBeLessThan(.06);
      expect(box).toEqual(await thumbnail.boundingBox());
      expect(await background(thumbnail)).toEqual(backdrop);
    }
  }
  try{
    await page.goto(url);
    await button('Story').click();
    await page.getByLabel('Project name').fill('Bands');
    await button('Create project').click();
    await expect(page.locator('#projectName')).toHaveText('Bands');
    await button('Home').click();

    // A 5% step moves the 240px crop by 36px, from center y=480 to y=516.
    await open(480,960,[498,534]);
    for(const [key,value] of [['ArrowDown','55'],['ArrowUp','50'],['ArrowDown','55']]){
      await canvas.press(key);
      await expect(canvas).toHaveAttribute('aria-valuenow',value);
      expect((await pixels(canvas))[1]).toEqual(value==='55'?opaque[1]:opaque[0]);
    }
    await save('Portrait PNG');

    // Drag a quarter frame left, shifting the source center from x=480 to x=600.
    const reversed=opaque.toReversed();
    await open(960,240,[540,660],'webp',reversed);
    const {x,y,width,height}=await canvas.boundingBox();
    await page.mouse.move(x+width*.75,y+height/2);
    await page.mouse.down();
    await page.mouse.move(x+width*.5,y+height/2,{steps:5});
    await page.mouse.up();
    await expect(canvas).toHaveAttribute('aria-valuenow','75');
    await save('Dragged WebP',reversed);

    const transparent=[[0,0,0,0],[0,255,0,128],[0,0,255,255]];
    await open(768,384,[256,512],'png',transparent);
    await save('Transparency',transparent);

    await open(48,4800,[4784,4792]);
    await canvas.press('End');
    await save('Last 24 pixels of a tall PNG');
    expect(errors).toEqual([]);
    console.log('Cover drops, arrow steps, drag and encoded landmarks passed in both views at 390 px');
  }finally{await page.close();}
}
module.exports={coverPixels};
