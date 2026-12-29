// Use npm run test:home, or build first and run this file with local Chrome.
const { chromium, expect } = require('playwright/test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { home, preview } = require('../../core/preview.cjs');
const { covers, coverFailures } = require('./covers.cjs');
const { coverPixels } = require('./cover-pixels.cjs');
const example = path.resolve(__dirname, '../../examples/approval');

async function check(browser, url, width) {
  const page = await browser.newPage({ viewport:{width, height:844}, reducedMotion:'reduce' });
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.setDefaultTimeout(4000);
  const button = name=>page.getByRole('button', {name, exact:true});
  const heading = name=>page.getByRole('heading', {name, exact:true});
  const isMobile = width < 768;
  const navigate = async name=>{
    if (isMobile) await button('Open navigation').click();
    await button(name).click();
    await expect(heading(name)).toBeVisible();
  };
  const project = name=>page.getByRole('list', {name:'Projects'}).getByRole('button', {name, exact:true});
  async function returnHome() {
    await button('Home').click();
    await expect(heading('Home')).toBeVisible();
  }
  async function create(starter, name) {
    await button(starter).click();
    await expect(page.getByLabel('Project name')).toBeFocused();
    await page.getByLabel('Project name').fill(name);
    await button('Create project').click();
    await expect(page.locator('#projectName')).toHaveText(name);
    await expect(page.locator('#viewport')).toBeVisible();
  }
  try {
    await page.goto(url);
    await expect(heading('Home')).toBeVisible();
    await expect(page.locator('#viewport')).toBeHidden();
    await expect(page.getByText('No recent projects')).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if (isMobile) {
      await button('Open navigation').click();
      await expect(button('Close navigation')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(button('Open navigation')).toBeFocused();
      await button('Open navigation').click();
      await button('Close navigation').click();
      await expect(button('Open navigation')).toBeFocused();
    } else {
      await button('New project').click();
      await page.locator('.lh-create').getByRole('button', {name:'Architecture'}).click();
      await button('Cancel').click();
      await expect(button('New project')).toBeFocused();
      await button('New project').click();
      await button('UI kit').click();
      await expect(heading('Component catalog')).toBeVisible();
      await page.getByRole('link',{name:'Home',exact:true}).click();
      await expect(heading('Home')).toBeVisible();
      await expect(page.getByText('No recent projects')).toBeVisible();
    }
    await button('Blank project').click();
    await page.keyboard.press('Escape');
    await expect(button('Blank project')).toBeFocused();
    await expect(page.getByText('No recent projects')).toBeVisible();
    await create('Blank project', 'Supply chain');
    await page.locator('#emptyAction').click();
    await expect(page.getByRole('dialog').getByRole('textbox',{name:'Color'})).toHaveValue(/^#[0-9a-f]{6}$/i);
    await page.locator('#dialog [name=name]').fill('Products');
    await page.locator('#dialog [name=single]').fill('Product');
    await page.locator('#dialog [type=submit]').click();
    await page.keyboard.press('Escape');
    await returnHome();
    await expect(project('Supply chain')).toBeVisible();
    await button('Star Supply chain').click();
    await create('Database', 'Щука');
    await expect(page.locator('#emptyBoard')).toBeHidden();
    await returnHome();
    await button('Grid view').click();
    await page.reload();
    await expect(button('Grid view')).toHaveAttribute('aria-pressed', 'true');
    await expect(project('Щука')).toBeVisible();
    await expect(page.getByRole('listitem').first()).toContainText('Щука');
    await navigate('Starred');
    await expect(project('Supply chain')).toBeVisible();
    await expect(project('Щука')).toHaveCount(0);
    await navigate('Browse');
    await expect(page.getByRole('listitem')).toHaveCount(2);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.getByRole('searchbox').fill('щУк');
    await expect(project('Supply chain')).toHaveCount(0);
    await project('Щука').click();
    await expect(page.locator('#projectName')).toHaveText('Щука');
    await returnHome();
    await button('List view').click();
    await project('Supply chain').click();
    await expect(page.locator('#projectName')).toHaveText('Supply chain');
    await expect(page.locator('#viewport')).toContainText('Products');
    await page.locator('#emptyAction').click();
    const drawer = page.getByRole('dialog',{name:'Create entity'});
    await expect(drawer.getByRole('combobox',{name:'Category'})).toHaveText('Products');
    await drawer.getByRole('textbox',{name:'Name',exact:true}).fill('Compass');
    await drawer.getByRole('button',{name:'Create',exact:true}).click();
    await page.locator('#projectButton').click();
    await button('Project files').click();
    const md = page.locator('#md');
    const entity = await md.inputValue();
    expect(entity).toContain('# Compass');
    for (const invalid of [entity.replace(/^.*\n/,''), entity.replace('LORE','LOR')]) {
      await md.fill(invalid);
      await page.locator('[data-path="project.md"]').click();
      await button('Apply').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('alert')).toContainText(/objects\/.*\.md/i);
      await page.locator('[data-path*="/objects/"]').click();
      expect(await md.inputValue()).toBe(invalid);
    }
    await button('Cancel').click();
    await returnHome();
    await page.reload();
    await project('Supply chain').click();
    await expect(page.locator('#viewport')).toContainText('Compass');
    await returnHome();
    await expect(page.getByRole('listitem').first()).toContainText('Supply chain');
    await create('Story', 'Щука');
    await returnHome();
    await expect(project('Щука')).toHaveCount(2);
    await project('Щука').last().click();
    await expect(page.locator('#viewport')).toContainText('users');
    await returnHome();
    const picker = page.waitForEvent('filechooser');
    await button('Open folder').click();
    await (await picker).setFiles(example);
    await expect(page.locator('#projectName')).toHaveText('Согласование закупки');
    await page.locator('#projectButton').click();
    await expect(page.locator('#folderStatus')).toContainText('Browser draft');
    const download = page.waitForEvent('download');
    await button('Download ZIP').click();
    expect((await download).suggestedFilename()).toBe('Согласование закупки.zip');
    await returnHome();
    await expect(project('Согласование закупки')).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Home creation, persistence, navigation and folder import passed at '+width+' px');
  } finally {
    await page.close();
  }
}

async function failedSave(browser, url) {
  const page = await browser.newPage();
  await page.goto(url);
  const button = name=>page.getByRole('button', {name, exact:true});
  await button('Blank project').click();
  await page.getByLabel('Project name').fill('Recovery');
  // Simulate quota failure at the persistence boundary, including on an already open project.
  await page.evaluate(()=>{
    window.put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = ()=>{ throw new DOMException('Storage full', 'QuotaExceededError'); };
  });
  await button('Create project').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Project name')).toHaveValue('Recovery');
  await page.evaluate(()=>{IDBObjectStore.prototype.put=window.put;});
  await button('Create project').click();
  await page.locator('#emptyAction').click();
  await page.locator('#dialog [name=name]').fill('Pieces');
  await page.locator('#dialog [name=single]').fill('Piece');
  await page.evaluate(()=>{IDBObjectStore.prototype.put=()=>{throw Error('Storage full');};});
  await page.locator('#dialog [type=submit]').click();
  await page.keyboard.press('Escape');
  await button('Home').click();
  await expect(page.getByRole('alert')).toContainText(/save/i);
  await expect(page.locator('#projectName')).toHaveText('Recovery');
  await page.evaluate(()=>{IDBObjectStore.prototype.put=window.put;});
  await button('Home').click();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await page.getByRole('listitem').getByRole('button', {name:'Recovery', exact:true}).click();
  await expect(page.locator('#viewport')).toContainText('Pieces');
  await page.close();
  console.log('Failed saves keep new and edited drafts recoverable');
}

async function concurrentDrafts(browser, url) {
  const context = await browser.newContext();
  try {
    const first = await context.newPage(), other = await context.newPage();
    await first.goto(url);
    await first.getByRole('button', {name:'Blank project'}).click();
    await first.getByLabel('Project name').fill('Team notes');
    await first.getByRole('button',{name:'Create project'}).click();
    await expect(first.locator('#projectName')).toHaveText('Team notes');
    await other.goto(url);
    await other.getByRole('listitem').getByRole('button',{name:'Team notes',exact:true}).click();
    await expect(other.locator('#projectName')).toHaveText('Team notes');
    for (const [tab,name] of [[first,'Published'],[other,'Draft']]) {
      await tab.locator('#emptyAction').click();
      await tab.locator('#dialog [name=name]').fill(name);
      await tab.locator('#dialog [name=single]').fill('Note');
      await tab.locator('#dialog [type=submit]').click();
      await tab.keyboard.press('Escape');
      await tab.locator('#goHome').click();
      if (tab===first) await expect(first.getByRole('listitem')).toHaveCount(1);
    }
    await expect(other.getByRole('alert')).toContainText('Another tab');
    await expect(other.locator('#viewport')).toContainText('Draft');
    await first.reload();
    await first.getByRole('listitem').getByRole('button',{name:'Team notes',exact:true}).click();
    await expect(first.locator('#viewport')).toContainText('Published');
    console.log('Concurrent edits never overwrite another tab');
  } finally {await context.close();}
}

async function exportOwnership(browser, url) {
  const page = await browser.newPage();
  const create = async name=>{
    await page.getByRole('button', {name:'Blank project'}).click();
    await page.getByLabel('Project name').fill(name);
    await page.getByRole('button', {name:'Create project'}).click();
    await expect(page.locator('#projectName')).toHaveText(name);
  };
  try {
    await page.goto(url);
    await page.evaluate(async()=>{
      // Keep actual reads and writes in this disposable browser context.
      const root = await navigator.storage.getDirectory();
      const first = await root.getDirectoryHandle('first',{create:true});
      const second = await root.getDirectoryHandle('second',{create:true});
      const values = first.values.bind(first);
      const paused = new Promise(resolve=>{window.resumeExport=resolve;});
      first.values = async function* () {
        window.enumerating = true;
        await paused;
        yield* values();
      };
      window.picks = 0;
      window.showDirectoryPicker = async()=>{
        window.picks++;
        if (window.picks===1) throw new DOMException('Cancelled','AbortError');
        return window.picks===2?first:second;
      };
      window.contents = async dir=>{
        const file = await dir.getFileHandle('project.md');
        return (await file.getFile()).text();
      };
      window.firstFolder = first;
      window.secondFolder = second;
    });
    await create('Alpha');
    await page.locator('#projectButton').click();
    await page.locator('#saveAs').click();
    await expect(page.locator('main')).toHaveJSProperty('inert',false);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.locator('#projectButton').click();
    await page.locator('#saveAs').click();
    await page.waitForFunction(()=>window.enumerating);
    // Exercise the handler guards too, even while the editor is inert.
    await page.evaluate(()=>{
      document.getElementById('saveFile').click();
      document.getElementById('goHome').click();
    });
    expect(await page.evaluate(()=>window.picks)).toBe(2);
    await expect(page.locator('main')).toHaveJSProperty('inert',true);
    await expect(page.locator('#projectName')).toHaveText('Alpha');
    await page.evaluate(()=>window.resumeExport());
    await expect(page.locator('#folderStatus')).toContainText('first');
    await page.locator('#goHome').click();
    await create('Beta');
    await page.locator('#projectButton').click();
    await expect(page.locator('#folderStatus')).toContainText('Browser draft');
    await page.locator('#saveFile').click();
    await expect(page.locator('#folderStatus')).toContainText('second');
    expect(await page.evaluate(()=>window.contents(window.firstFolder))).toContain('# Alpha');
    expect(await page.evaluate(()=>window.contents(window.secondFolder))).toContain('# Beta');
    console.log('Picker cancellation, overlapping exports and folder ownership passed');
  } finally {await page.close();}
}

async function importErrors(browser, url) {
  const page = await browser.newPage();
  try {
    await page.goto(url);
    for (const [kind,error] of [['large',/too large/i],['duplicate',/duplicate.*project\.md/i]]) {
      // Native pickers cannot select duplicate paths. Supply real files to the import callback.
      await page.evaluate(kind=>{
        HTMLInputElement.prototype.click=function(){
          const transfer = new DataTransfer();
          for (let i=0;i<(kind==='large'?1:2);i++) {
            const contents = kind==='large'?new Uint8Array(2000001):'<!-- LORE 1 · project -->\n# First\n';
            const file = new File([contents],'project.md');
            Object.defineProperty(file,'webkitRelativePath',{value:'folder/project.md'});
            transfer.items.add(file);
          }
          Object.defineProperty(this,'files',{configurable:true,value:transfer.files});
          this.dispatchEvent(new Event('change'));
        };
      },kind);
      await page.getByRole('button',{name:'Open folder'}).click();
      await expect(page.getByRole('alert')).toContainText(error);
      await expect(page.getByRole('listitem')).toHaveCount(0);
    }
    console.log('Import errors use English and keep the library intact');
  } finally {await page.close();}
}

async function isolated(browser) {
  const app = await preview(example);
  const page = await browser.newPage();
  try {
    await page.goto(app.url);
    for (const route of ['/studio/', '/studio/index.html']) {
      await page.goto(new URL(route,app.url).href);
      await expect(page.locator('#projectName')).toHaveText('Согласование закупки');
      await page.locator('#projectButton').click();
      for (const id of ['openFile','newProject','saveAs','restoreDemo','importCopy','fileInput']) {
        await expect(page.locator('#'+id)).toBeHidden();
      }
      await expect(page.getByRole('button', {name:'Home'})).toHaveCount(0);
    }
    await page.goto(pathToFileURL(path.resolve(__dirname, '../../prototype/index.html')).href);
    await expect(page.locator('#emptyBoard')).toBeVisible();
    await expect(page.getByRole('button', {name:'Home'})).toHaveCount(0);
    console.log('Direct-file and single-project preview isolation passed');
  } finally {
    await page.close();
    await app.close();
  }
}

(async()=>{
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch({ignoreDefaultArgs:['--hide-scrollbars'],
      ...(process.env.CHROMIUM_PATH ? { executablePath:process.env.CHROMIUM_PATH } : { channel:'chrome' })});
    for (const width of [390,1411]) await covers(browser,app.url,width);
    await coverFailures(browser,app.url);
    await coverPixels(browser,app.url);
    await exportOwnership(browser, app.url);
    await importErrors(browser, app.url);
    for (const width of [390,1024,1440]) await check(browser, app.url, width);
    await failedSave(browser, app.url);
    await concurrentDrafts(browser,app.url);
    await isolated(browser);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
