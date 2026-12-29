const { chromium, expect } = require('playwright/test');
const { mkdtemp, rm, writeFile, readdir, unlink } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const os = require('node:os');
const { preview } = require('../../core/preview.cjs');
const { readProject } = require('../../core/project.cjs');
const Lore = require('../../prototype/lore.js');
const Starters = require('../../prototype/starters.js');

const button = (scope, name) => scope.getByRole('button', { name, exact:true });
async function projectAction(page, id) {
  await page.locator('#projectButton').click();
  await page.locator('#projectMenu #' + id).click();
}

async function browserDraft(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../../prototype/index.html')).href);
    await expect(page.locator('#viewport .node')).toHaveCount(0);
    await expect(button(page, 'Create category')).toBeVisible();
    await projectAction(page, 'newProject');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('textbox')).toHaveCount(1);
    await dialog.getByLabel('Project name').fill('New draft 📘');
    await dialog.locator('[type=submit]').click();
    await button(dialog, 'Open').click();
    await page.reload();
    await expect(page.locator('#projectName')).toHaveText('New draft 📘');
    await expect(button(page, 'Create category')).toBeVisible();
    await projectAction(page, 'schema');
    await expect(dialog.getByRole('heading')).toHaveText('Create category');
    await expect(dialog.locator('input[type=color]')).toHaveCount(1);
    await button(dialog, 'Cancel').click();
    await button(page,'Create category').click();
    await dialog.getByLabel('Name',{exact:true}).fill('Notes');
    await dialog.getByLabel('Singular name').fill('Note');
    await button(dialog,'Create').click();
    await button(page,'Create entity').click();
    await expect(dialog.locator('select[name=group] option:checked')).toHaveText('Notes');
    await expect(dialog.locator('#addLink')).toBeDisabled();
    await dialog.getByLabel('Name',{exact:true}).fill('Direct file');
    await button(dialog,'Create').click();
    await page.reload();
    await expect(button(page.locator('#viewport'),'Direct file')).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Standalone blank draft and named project passed');
  } finally { await page.close(); }
}

async function directNumbers(browser) {
  const page = await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(4000);
  try {
    const model = Starters.create('Ranks','architecture');
    const field = {group:'services',type:'число',kind:'Property',unit:'',min:'0.5',max:'5',
      options:'',initial:'1',cost:'1',needs:'',rank:'',ref:'',description:''};
    model.fields.push({...field,key:'score',name:'Score',cost:''},{...field,key:'rank',name:'Rank'});
    const apiValues=[...model.values];
    model.values.unshift({owner:'booking',key:'score',value:'+2'},{owner:'booking',key:'rank',value:'2'});
    await page.goto(pathToFileURL(path.resolve(__dirname,'../../prototype/index.html')).href);
    await page.evaluate(files=>localStorage.setItem('lore.folders.v1',JSON.stringify({files})),[...Lore.pack(model)]);
    await page.reload();
    const dialog = page.getByRole('dialog');
    const edit = async ()=>{
      await button(page.locator('#viewport'),'Booking API').click({button:'right'});
      await page.getByRole('menuitem',{name:'Edit',exact:true}).click();
    };
    const saved = async ()=>Lore.unpack(new Map(await page.evaluate(()=>JSON.parse(localStorage.getItem('lore.folders.v1')).files)));
    await edit();
    const score = dialog.getByRole('spinbutton',{name:/Score/});
    const rank = dialog.getByRole('spinbutton',{name:/Rank/});
    expect({score:await score.inputValue(),rankValid:await rank.evaluate(el=>el.validity.valid)})
      .toEqual({score:'2',rankValid:true});
    await dialog.getByLabel('Description').fill('Only the description changed.');
    await button(dialog,'Save').click();
    await expect(dialog).toBeHidden();
    const result = await saved();
    expect(result.objects[0].description).toBe('Only the description changed.');
    expect(result.values).toEqual(model.values);
    await page.reload();
    await edit();
    await rank.fill('2.5');
    await button(dialog,'Save').click();
    await expect(dialog.getByRole('alert')).toContainText(/invalid value.*Rank/i);
    await rank.fill('3');
    await score.clear();
    await button(dialog,'Save').click();
    await expect(dialog).toBeHidden();
    expect((await saved()).values).toEqual([{owner:'booking',key:'rank',value:'3'},...apiValues]);
    console.log('Direct file keeps explicit numeric spelling and validates integer ranks with fractional minima');
  } finally { await page.close(); }
}

async function checkErrors(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lore-draft-errors-'));
  const manifest = name => '<!-- LORE 1 · project -->\n# ' + name + '\n';
  const project = path.join(root, 'project.md');
  let app, page;
  try {
    await writeFile(project, manifest('Original'));
    app = await preview(root);
    page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(app.url, { waitUntil:'domcontentloaded' });
    const dialog = page.locator('#dialog');
    const markdown = dialog.getByLabel('Markdown');
    await button(page, 'Create category').click();
    await dialog.locator('[name=name]').fill('Ships');
    await dialog.locator('[name=single]').fill('Ship');
    await button(dialog, 'Create').click();
    await projectAction(page, 'source');
    await dialog.locator('#paths').getByRole('button', { name:/Ships/ }).click();
    const cycle = [
      '', '## Атрибуты', '',
      '| Ключ | Название | Раздел | Тип | Ед. | Мин. | Макс. | По умолчанию | Варианты | Статья | Цена | Требует | Ранг | Описание |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      '| speed | Speed | Property | число | | 0 | 10 | 0 | | | 1 | range | 1 | |',
      '| range | Range | Property | число | | 0 | 10 | 0 | | | 1 | speed | 1 | |'
    ].join('\n');
    await markdown.fill(await markdown.inputValue() + cycle);
    await button(dialog, 'Apply').click();
    const cycleError = await dialog.getByRole('alert').innerText();
    await button(dialog, 'Cancel').click();
    await writeFile(project, manifest('External change'));
    await projectAction(page, 'saveFile');
    await expect(dialog).toHaveAccessibleName('Project folder');
    const conflict = await dialog.locator('p').first().innerText();
    expect({ cycleError, conflict }).toEqual({
      cycleError:expect.stringMatching(/dependency cycle.*speed/i),
      conflict:expect.stringMatching(/changed on disk.*reload/i)
    });
    expect((await readProject(root)).model.title).toBe('External change');
    await button(dialog, 'Close').click();
    await expect(page.locator('#projectButton')).toHaveClass(/hasChanges/);
    await expect(page.locator('#viewport .heading')).toContainText('Ships');
    console.log('Cyclic attributes and stale saves preserve the draft and report errors in English');
  } finally {
    await page?.close();
    await app?.close();
    await rm(root, { recursive:true, force:true });
  }
}

async function check(browser, width) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lore-blank-'));
  let app, page;
  try {
    await writeFile(path.join(root, 'project.md'), '<!-- LORE 1 · project -->\n# Notebook\n');
    app = await preview(root);
    page = await browser.newPage({ viewport:{ width, height:844 }, reducedMotion:'reduce' });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // Observe real D3 calls, with the first category as a positive control.
    await page.route('**/vendor/force.min.js', async route => {
      const response = await route.fetch();
      const body = await response.text() + `
        ;window.simulationSizes=[];
        const simulate=d3.forceSimulation;
        d3={...d3,forceSimulation(particles){
          simulationSizes.push(particles.length);
          return simulate(particles);
        }};
      `;
      await route.fulfill({ response, body });
    });
    await page.goto(app.url, { waitUntil:'domcontentloaded' });
    const board = page.locator('#viewport');
    const dialog = page.locator('#dialog');
    const menu = page.getByRole('menu');
    const item = name => menu.getByRole('menuitem', { name, exact:true });
    const field = name => dialog.locator('[name="' + name + '"]');
    const submit = async () => {
      await dialog.locator('[type=submit]').click();
      await expect(dialog).toBeHidden();
    };
    const save = async () => {
      await projectAction(page, 'saveFile');
      await expect(page.locator('#projectButton')).not.toHaveClass(/hasChanges/);
    };
    await expect(page.locator('#projectName')).toHaveText('Notebook');
    await expect(board.locator('.node,.heading')).toHaveCount(0);
    expect(await page.evaluate(() => window.simulationSizes)).toEqual([]);
    for (const id of ['questsMode','skillsMode','details','nodeActions']) {
      await expect(page.locator('#' + id)).toBeHidden();
    }
    await page.locator('#query').fill('missing');
    await expect(page.locator('#matches')).toHaveText('No matches');
    await page.keyboard.press('Escape');
    await page.keyboard.press('f');
    await projectAction(page, 'source');
    await expect(dialog.locator('#currentPath')).toHaveText('project.md');
    await expect(dialog.locator('#paths button')).toHaveCount(1);
    await field('source').fill('<!-- LORE 1 · project -->\n# ');
    await button(dialog, 'Apply').click();
    await expect(dialog.getByRole('alert')).toHaveText(/title|name|heading/i);
    await field('source').fill('<!-- LORE 1 · project -->\n# Coast ⚓');
    await submit();
    expect((await readProject(root)).model.title).toBe('Notebook');
    await save();
    expect(await readdir(root)).toEqual(['project.md']);
    await projectAction(page, 'reloadProject');
    await expect(page.locator('#projectName')).toHaveText('Coast ⚓');
    await button(page.locator('#author'), 'Create').click();
    await expect(item('Create category')).toBeFocused();
    await item('Create category').click();
    await button(dialog, 'Cancel').click();
    await page.mouse.click(70, 210, { button:'right' });
    await item('Create category').click();
    await button(dialog, 'Cancel').click();
    await button(page, 'Create category').click();
    await expect(dialog.getByRole('radiogroup',{name:'Color presets'})).toBeVisible();
    await field('name').fill('Ships');
    await field('single').fill('Ship');
    await submit();
    await expect(button(page, 'Create entity')).toBeInViewport();
    await expect(board.locator('.heading')).toContainText('Ships');
    const simulations = await page.evaluate(() => window.simulationSizes);
    expect(simulations).not.toContain(0);
    expect(simulations).toContain(1);
    await save();
    expect((await readProject(root)).model.objects).toEqual([]);
    await page.reload({ waitUntil:'domcontentloaded' });
    await expect(button(page, 'Create entity')).toBeVisible();
    await page.mouse.click(75, 260, { button:'right' });
    await item('Create entity').click();
    await expect(dialog.getByRole('combobox',{name:'Category'})).toHaveText('Ships');
    await button(dialog, 'Cancel').click();
    await button(page, 'Create entity').click();
    await expect(button(dialog,'Add relation')).toBeDisabled();
    await field('name').fill('Gull');
    await field('description').fill('A retired ferry.');
    await submit();
    await expect(button(board, 'Gull')).toBeInViewport();
    await page.locator('#details').click();
    await expect(page.locator('#inspector h2')).toHaveText('Gull');
    await page.locator('#close').click();
    await save();
    const { model } = await readProject(root);
    expect(model.objects).toHaveLength(1);
    expect(model.objects[0]).toMatchObject({ name:'Gull', group:model.groups[0].id, description:'A retired ferry.' });
    await page.reload({ waitUntil:'domcontentloaded' });
    await expect(button(board, 'Gull')).toBeVisible();
    await button(page, 'Wiki').click();
    await expect(page.locator('#article h2')).toHaveText('Gull');
    // The last entity can disappear on disk while its article is open.
    const entity = model.objects[0];
    await unlink(path.join(root, 'categories', entity.group, 'objects', entity.id + '.md'));
    await projectAction(page, 'reloadProject');
    await expect(button(page, 'Create entity')).toBeVisible();
    await expect(page.locator('#wiki')).toBeHidden();
    await expect(board).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Blank board to folder passed at ' + width + ' px');
  } finally {
    await page?.close();
    await app?.close();
    await rm(root, { recursive:true, force:true });
  }
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ?
    { executablePath:process.env.CHROMIUM_PATH } : { channel:'chrome' });
  try {
    await checkErrors(browser);
    await browserDraft(browser);
    await directNumbers(browser);
    for (const width of [390, 1024, 1440]) await check(browser, width);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
