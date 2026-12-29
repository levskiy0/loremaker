const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { PNG } = require('pngjs');
const { chromium, expect } = require('playwright/test');
const { home } = require('../../core/preview.cjs');

function compare(expected,actual,dir) {
  const a = PNG.sync.read(expected), b = PNG.sync.read(actual);
  const width = Math.max(a.width,b.width), height = Math.max(a.height,b.height);
  const diff = new PNG({width,height});
  let diffPixels = 0, maxDelta = 0;
  for (let y=0;y<height;y++) {
    for (let x=0;x<width;x++) {
      const i = (y*width+x)*4, j = (y*a.width+x)*4, k = (y*b.width+x)*4;
      const missing = x>=a.width || x>=b.width || y>=a.height || y>=b.height;
      if (missing || a.data.readUInt32BE(j)!==b.data.readUInt32BE(k)) {
        if (missing) maxDelta = 255;
        else for (let c=0;c<4;c++) maxDelta = Math.max(maxDelta,Math.abs(a.data[j+c]-b.data[k+c]));
        diff.data.writeUInt32BE(0xff2860ff,i);
        diffPixels++;
      } else {
        diff.data[i] = diff.data[i+1] = diff.data[i+2] = a.data[j+1]/2;
        diff.data[i+3] = 255;
      }
    }
  }
  // Chrome may round a few antialiased border pixels by one channel step.
  const passed = diffPixels<=8 && maxDelta<=1;
  if (!passed) {
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'expected.png'),expected);
    fs.writeFileSync(path.join(dir,'actual.png'),actual);
    fs.writeFileSync(path.join(dir,'diff.png'),PNG.sync.write(diff));
  }
  return {passed,diffPixels,maxDelta};
}

async function journey(browser,url,width,record,probe) {
  const height = 844;
  const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1,
    reducedMotion:'reduce',locale:'en-US',timezoneId:'UTC',colorScheme:'dark'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{if (!response.ok()) errors.push(response.url());});
  const drawer = page.locator('#dialog');
  const role = (scope,type,name)=>scope.getByRole(type,{name,exact:true});
  const text = name=>role(drawer,'textbox',name);
  const number = name=>role(drawer,'spinbutton',name);
  const combo = name=>role(drawer,'combobox',name);
  const button = name=>role(drawer,'button',name);
  const save = button('Save');
  // A partial raster can change the rounding of tile borders and small
  // SVG icons. Repaint the assembled screen once before comparing it.
  async function repaint() {
    await page.evaluate(async ()=>{
      await document.fonts.ready;
      const {style} = document.documentElement;
      const opacity = style.opacity;
      style.opacity = '0';
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      style.opacity = opacity;
    });
  }
  async function shot(name) {
    await page.mouse.move(1,1);
    await page.evaluate(async ()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if (await drawer.isVisible() && name!=='related') {
      expect(await drawer.boundingBox()).toEqual({x:Math.max(0,width-456),y:0,width:Math.min(width,456),height});
      expect(await drawer.locator('.lk-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
      await expect(save).toBeInViewport({ratio:1});
    }
    expect(errors).toEqual([]);
    record(name+'-'+width,await page.screenshot({animations:'disabled',caret:'hide'}));
  }
  async function grid(scope) {
    await expect(role(scope,'table','columns')).toBeInViewport();
    for (const box of [scope,scope.locator('.lk-grid-scroll')]) {
      expect(await box.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    }
  }
  try {
    await page.goto(url+'?kit');
    const catalog = page.getByRole('main');
    await expect(role(catalog,'spinbutton','Decimal')).toHaveValue('3.75');
    await grid(catalog);
    if (probe && width===390) await page.addStyleTag({content:'#table th { background: red !important }'});
    await shot('catalog');
    await page.goto(url);
    await expect(page.getByText('No recent projects')).toBeVisible();
    await page.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('.lh img, .lh image'),async el=>{
      const image = new Image();
      image.src = el.getAttribute('src') || el.getAttribute('href');
      await image.decode();
    })));
    await repaint();
    await shot('home');
    await role(page,'button','Architecture').click();
    await page.getByLabel('Project name').fill('Reservations');
    await role(page,'button','Create project').click();
    const board = page.locator('#viewport');
    const node = role(board,'button','Capacity service');
    await expect(node).toBeInViewport();
    await expect(board.locator('.node:visible')).toHaveCount(7);
    await shot('graph');

    async function edit() {
      await node.click({button:'right'});
      await role(page,'menuitem','Edit').click();
      await expect(text('Name')).toBeFocused();
      await expect(text('Name')).toHaveValue('Capacity service');
    }
    await edit();
    await button('Edit category attributes').click();
    await expect(combo('Category')).toHaveText('Services');
    await button('Add attribute').click();
    await expect(text('Name')).toBeFocused();
    await text('Name').fill('Timeout');
    await text('Description').fill('Maximum wait for a response.');
    await combo('Value type').click();
    await role(drawer,'option','Number').click();
    await expect(combo('Value type')).toBeFocused();
    await number('Minimum').fill('10');
    await number('Maximum').fill('5000');
    await number('Default').fill('300');
    await text('Unit').fill('ms');
    await expect(text('Unit')).toBeFocused();
    await shot('fields');
    await save.click();
    await expect(button('Edit Timeout')).toBeFocused();
    await button('Back').click();
    await expect(button('Edit category attributes')).toBeFocused();
    await combo('Parent').click();
    await role(drawer,'option','Booking API').click();
    await expect(combo('Parent')).toBeFocused();
    await text('Tags').fill('core, internal');
    await text('Tags').press('Enter');
    await number('Timeout · ms').fill('250');
    await role(drawer,'radio','5').check();
    await save.click();
    await expect(drawer).toBeHidden();
    await edit();
    await expect(button('Remove tag core')).toBeInViewport();
    await expect(button('Remove tag internal')).toBeInViewport();
    await expect(number('Timeout · ms')).toHaveValue('250');
    await expect(combo('Parent')).toHaveText('Booking API');
    await expect(role(drawer,'radio','5')).toBeChecked();
    const change = probe && width===1440 && await page.addStyleTag({content:'.lk-tag { background: red !important }'});
    await shot('entity');
    if (change) await change.evaluate(el=>el.remove());

    await combo('Parent').press('Enter');
    const search = drawer.getByRole('searchbox');
    await expect(search).toBeFocused();
    await expect(drawer.getByRole('option',{selected:true})).toHaveText('Booking API');
    await expect(drawer.locator('.lk-menu')).toBeInViewport({ratio:1});
    await shot('picker');
    await search.press('Escape');
    await expect(combo('Parent')).toBeFocused();
    const footer = await save.boundingBox();
    await button('History').click();
    await text('History').fill('Introduced a shorter timeout for peak hours.');
    await text('History').scrollIntoViewIfNeeded();
    await expect(text('History')).toBeInViewport({ratio:1});
    expect(await drawer.locator('.lk-body').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    expect(await save.boundingBox()).toEqual(footer);
    await repaint();
    await expect(text('History')).toBeFocused();
    await shot('history');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await role(page,'button','Home').click();

    await role(page,'button','Database').click();
    await page.getByLabel('Project name').fill('Orders');
    await role(page,'button','Create project').click();
    const panel = page.locator('#drawer'), article = page.locator('#article');
    const query = page.locator('#query');
    await query.fill('orders.user_id');
    await query.press('Enter');
    await page.locator('#details').click();
    await expect(role(panel,'heading','orders.user_id')).toBeInViewport();
    const relation = panel.getByRole('button',{name:/users\.id/});
    await expect(relation).toContainText('Weight 3');
    await expect(relation).toBeInViewport();
    await shot('inspector');

    await role(panel,'button','orders').click();
    const column = scope=>role(scope.locator('[data-row="orders-user"]'),'combobox','Type for orders.user_id');
    await expect(column(panel)).toHaveValue('BIGINT');
    await column(panel).click();
    await expect(role(page,'listbox','SQL types')).toBeInViewport({ratio:1});
    await expect(role(page,'option','VARCHAR')).toBeVisible();
    await shot('sql-types');
    await column(panel).press('Escape');
    await expect(column(panel)).toHaveValue('BIGINT');
    await panel.getByTitle('Details for orders.user_id').click();
    await column(panel).fill('INTEGER');
    await column(panel).press('Enter');
    await expect(role(panel,'combobox','Reference for orders.user_id')).toHaveText('users.id');
    await expect(role(panel,'button','Undo')).toBeEnabled();
    await grid(panel);
    await expect(column(panel)).toBeFocused();
    await page.mouse.move(1,1);
    await repaint();
    await expect(column(panel)).toBeFocused();
    await shot('compact');

    await role(panel,'button','Open in Wiki').click();
    await expect(role(article,'heading','orders')).toBeInViewport();
    await expect(column(article)).toHaveValue('INTEGER');
    if (width===390) await article.getByTitle('Details for orders.user_id').click();
    await expect(role(article,'combobox','Reference for orders.user_id')).toHaveText('users.id');
    await grid(article);
    await shot('wiki');
    await page.goto(url+'?kit=api#method-create-booking');
    await expect(article.locator('.la-request pre')).toContainText('sl_82');
    await expect(role(article,'button','Edit')).toBeInViewport({ratio:1});
    await repaint();
    await shot('method');
    await role(article,'button','Edit').click();
    const form=page.locator('#wikiEditor');
    await expect(form.locator('.cm-content')).toHaveCount(3);
    await expect(role(form,'button','Save')).toBeInViewport({ratio:1});
    expect(await form.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    await shot('article-edit');
    await role(form,'button','Cancel').click();
    await role(article,'button','View as table').click();
    await expect(drawer.locator('.lc-root')).toBeVisible();
    await expect(role(drawer,'button','Save')).toBeInViewport({ratio:1});
    await shot('related');
    await page.goto(url+'?kit=appearance');
    await role(panel,'button','Change image').click();
    await button('Hexagon').click();
    await expect(save).toBeEnabled();
    await repaint();
    await shot('appearance');
    await button('Icons').click();
    await button('Docker').click();
    await expect(drawer.locator('.ln-preview use')).toHaveAttribute('href','#i-docker');
    await repaint();
    await shot('icons');
  } finally {
    await page.close();
  }
}

async function main({update,probe}) {
  if (update && probe) throw Error('A control change cannot be approved.');
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch({
      // Include both axes of the kit's scrollbars in the visual contract.
      ignoreDefaultArgs:['--hide-scrollbars'],
      // Partial rasterization can round the same border differently after scrolling.
      args:['--disable-gpu','--disable-partial-raster','--force-color-profile=srgb'],
      ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'})
    });
    const platform = process.platform+'-'+process.arch+'-chrome-'+browser.version().split('.')[0];
    const dir = path.join(__dirname,'baselines',platform);
    const artifacts = path.join('.cache','quality',probe?'probe':'visual',platform);
    const images = new Map();
    console.log('Chrome',browser.version(),dir);
    for (const width of [1440,390,1024]) {
      await journey(browser,app.url,width,(name,image)=>images.set(name,image),probe);
    }
    const results = [];
    for (const [name,image] of images) {
      const file = path.join(dir,name+'.png');
      if (update) {
        fs.mkdirSync(dir,{recursive:true});
        fs.writeFileSync(file,image);
        console.log('Updated',name);
        continue;
      }
      const output = path.join(artifacts,name);
      if (!fs.existsSync(file)) {
        fs.mkdirSync(output,{recursive:true});
        fs.writeFileSync(path.join(output,'actual.png'),image);
        results.push({name,passed:false,missing:true});
        console.error('No approved baseline at '+file+'. Review '+output+'/actual.png. See test/quality/README.md.');
        continue;
      }
      const result = compare(fs.readFileSync(file),image,output);
      results.push({name,...result});
      console.log(name,result.diffPixels,'different pixels',result.passed?'':output);
    }
    if (!update) {
      fs.mkdirSync(artifacts,{recursive:true});
      fs.writeFileSync(path.join(artifacts,'report.json'),JSON.stringify(results,null,2)+'\n');
      if (results.some(result=>!result.passed)) process.exitCode = 1;
    }
  } finally {
    await browser?.close();
    await app.close();
  }
}

if (require.main===module) {
  const {values} = parseArgs({options:{update:{type:'boolean'},probe:{type:'boolean'}}});
  main(values).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports = {compare};
