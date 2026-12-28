// Use npm run test:home, or build first and run this file with local Chrome.
const { chromium, expect } = require('playwright/test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { home, preview } = require('../../core/preview.cjs');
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
    if (!isMobile) {
      await button('New project').click();
      await page.locator('.lh-create').getByRole('button', {name:'Architecture'}).click();
      await button('Cancel').click();
      await expect(button('New project')).toBeFocused();
    }
    await button('Blank project').click();
    await page.keyboard.press('Escape');
    await expect(button('Blank project')).toBeFocused();
    await expect(page.getByText('No recent projects')).toBeVisible();
    await create('Blank project', 'Supply chain');
    await page.locator('#emptyAction').click();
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
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath:process.env.CHROMIUM_PATH } : { channel:'chrome' });
    for (const width of [1440,1024,390]) await check(browser, app.url, width);
    await failedSave(browser, app.url);
    await concurrentDrafts(browser,app.url);
    await isolated(browser);
  } finally {
    await browser?.close();
    await app.close();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
