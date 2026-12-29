// Run with npm run test:board using local Chrome, or set CHROMIUM_PATH to a Chromium executable.
const { chromium, expect } = require('playwright/test');
const { mkdtemp, cp, rm, unlink } = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { preview } = require('../../core/preview.cjs');
const { readProject, writeProject } = require('../../core/project.cjs');
const Lore = require('../../prototype/lore.js');
const Starters = require('../../prototype/starters.js');

async function checkZoomSwitch(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lore-zoom-'));
  let app, page;
  try {
    const files = Lore.pack(Starters.create('Services', 'architecture'));
    await writeProject(root, { files:[...files] }, true);
    app = await preview(root);
    page = await browser.newPage({ reducedMotion:'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url, { waitUntil:'domcontentloaded' });
    const settings = page.getByRole('dialog',{name:'Graph view'});
    await page.getByRole('button',{name:'Graph settings'}).click();
    const verbs = settings.getByRole('switch',{name:'Show actions on arrows'});
    const bridges = settings.getByRole('switch',{name:'Links between categories'});
    const lines = page.locator('#viewport svg line');
    const annotations = page.locator('#viewport svg text');
    await expect(annotations.first()).toBeVisible();
    const total = await lines.count();
    await verbs.click();
    await expect(annotations).toHaveCount(0);
    await expect(lines).toHaveCount(total);
    await verbs.click();
    await expect(annotations.first()).toBeVisible();
    await bridges.click();
    await expect.poll(()=>lines.count()).toBeLessThan(total);
    await bridges.click();
    await expect(lines).toHaveCount(total);
    await page.keyboard.press('Escape');
    for (const [view, selector, count] of [['clusters','.heading',3], ['overview','.node',7]]) {
      for (let i=0; i<3; i++) await page.locator('#larger').click();
      await expect(page.locator('#scale')).toHaveText('173%');
      await page.locator('#'+view).click();
      await expect(page.locator('#scale')).toHaveText('100%');
      const displayed = page.locator('#viewport '+selector+':visible');
      await expect(displayed).toHaveCount(count);
      expect(errors).toEqual([]);
      for (const item of await displayed.all()) await expect(item).toBeInViewport();
    }
    console.log('High-zoom switches between categories and entities passed');
    await page.locator('#network').click();
    await page.locator('#categoryButton').click();
    await page.locator('#uncheckAll').press('Enter');
    await page.keyboard.press('Escape');
    await page.locator('#projectButton').click();
    await page.locator('#source').click();
    const md = page.locator('#md');
    await md.fill((await md.inputValue()).replace('- Порядок: 1','- Порядок: 8'));
    await page.locator('dialog [type=submit]').click();
    await expect(page.locator('#viewport .node').last()).toHaveAccessibleName('Booking API');
    await expect(page.locator('#viewport .node:visible')).toHaveCount(1);
    await expect(page.locator('#viewport .node:visible')).toHaveAccessibleName('Booking API');
    expect(errors).toEqual([]);
    console.log('Markdown reordering keeps the focused neighborhood and filters');
    const board = page.locator('#viewport');
    await board.getByRole('button',{name:'Booking API'}).click({button:'right'});
    await page.getByRole('menuitem',{name:'Edit',exact:true}).click();
    await page.getByRole('textbox',{name:'Description'}).fill('Revised description');
    await page.locator('dialog [type=submit]').click();
    await expect(page.locator('dialog')).toBeHidden();
    await expect(page.locator('#categoryCount')).toHaveText('0 / 3');
    await expect(board.locator('.node:visible')).toHaveCount(1);
    await expect(board.locator('.node:visible')).toHaveAccessibleName('Booking API');
    expect(errors).toEqual([]);
    console.log('Editing the focus leaves explicitly cleared categories hidden');
  } finally {
    await page?.close();
    await app?.close();
    await rm(root, { recursive:true, force:true });
  }
}

async function checkRootRefresh(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(),'lore-roots-'));
  let app,page;
  try {
    const model = Starters.create('Services','architecture');
    model.groups.push({id:'jobs',name:'Jobs',single:'Job',color:'#96aaff'});
    const original = await writeProject(root,{files:[...Lore.pack(model)]},true);
    app = await preview(root);
    page = await browser.newPage({reducedMotion:'reduce'});
    await page.goto(app.url,{waitUntil:'domcontentloaded'});
    const board = page.locator('#viewport');
    const node = name=>board.getByRole('button',{name,exact:true});
    await page.locator('#overview').click();
    await expect(page.locator('#categoryCount')).toHaveText('3 / 3');
    model.objects.push({id:'export',group:'jobs',name:'Export',art:'26'},
      {id:'owner',group:'jobs',name:'Owner',art:'4'});
    await writeProject(root,{files:[...Lore.pack(model)],revision:original.revision});
    await expect(board.locator('.node')).toHaveCount(9);
    await expect(page.locator('#categoryCount')).toHaveText('4 / 4');
    await expect(board.locator('.node:visible')).toHaveCount(9);
    await expect(node('Export').locator('use')).toHaveAttribute('href','#i-rosette');
    await expect(node('Owner').locator('.portrait')).toBeVisible();
    await expect(node('Booking API').locator('use')).toHaveAttribute('href','#i-circle-dot');
    await page.locator('#clusters').click();
    await expect(board.locator('.heading use[href="#i-layers-intersect-2"]')).toHaveCount(4);
    console.log('Overview includes newly populated roots and shows neutral icons or authored artwork');
  } finally {
    await page?.close();
    await app?.close();
    await rm(root,{recursive:true,force:true});
  }
}

async function separated(a, b) {
  const A = await a.boundingBox(), B = await b.boundingBox();
  const dx = A.x - B.x + (A.width - B.width) / 2;
  const dy = A.y - B.y + (A.height - B.height) / 2;
  expect(Math.hypot(dx, dy)).toBeGreaterThan((A.width + B.width) / 2);
}

async function checkHiddenPins(browser) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lore-hidden-pins-'));
  let app, page;
  try {
    const files = Lore.pack({
      title:'Hidden placements',
      groups:[{ id:'root', name:'Notes', single:'Note', color:'#80c9b7' }],
      objects:[{ id:'first', group:'root', name:'Center' }],
      fields:[], values:[], links:[], games:[], quests:[], scenes:[], choices:[]
    });
    await writeProject(root, { files:[...files] }, true);
    app = await preview(root);
    page = await browser.newPage({ viewport:{ width:1024, height:844 }, reducedMotion:'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url, { waitUntil:'domcontentloaded' });
    const node = name => page.locator('#viewport').getByRole('button', { name, exact:true });
    async function create(name) {
      await page.getByRole('button', { name:'Create', exact:true }).click();
      await page.getByRole('menuitem', { name:'Create entity' }).click();
      await page.locator('dialog [name=name]').fill(name);
      await page.locator('dialog [type=submit]').click();
      await expect(node(name)).toBeVisible();
    }
    await expect(node('Center')).toBeVisible();
    await create('A');
    await node('Center').click();
    await page.locator('#close').click();
    await expect(node('A')).toBeHidden();
    await create('B');
    await page.locator('#overview').click();
    await expect(node('A')).toBeVisible();
    await expect(node('B')).toBeVisible();
    await separated(node('A'), node('B'));
    console.log('Hidden placements passed at 1024 px');

    await node('A').click();
    await create('C');
    await node('C').click();
    await page.locator('#larger').click();
    await page.mouse.move(16,220);
    await page.mouse.down({ button:'right' });
    await page.mouse.move(40,240);
    await page.mouse.up({ button:'right' });
    const camera = () => page.locator('#scene').evaluate(el => el.style.transform);
    const originalCamera = await camera();
    await create('D');
    const pin = await node('D').boundingBox();
    const action = async id => {
      await page.locator('#projectButton').click();
      await page.locator('#'+id).click();
    };
    async function preserved() {
      await expect(page.locator('#scale')).toHaveText('120%');
      expect(await camera()).toEqual(originalCamera);
      await expect(page.locator('#depth')).toBeVisible();
      await expect(page.locator('#undoLayout')).toBeVisible();
      await expect(node('B')).toBeHidden();
      for (const name of ['A','C','D']) await expect(node(name)).toBeVisible();
      expect(await node('D').boundingBox()).toEqual(pin);
      expect(errors).toEqual([]);
    }
    await action('source');
    await page.locator('[data-path="project.md"]').click();
    await page.locator('#md').fill('<!-- LORE 1 · project -->\n# Revised');
    await page.locator('dialog [type=submit]').click();
    await expect(page.locator('#projectName')).toHaveText('Revised');
    await preserved();
    await action('saveFile');
    await expect(page.locator('#projectButton')).not.toHaveClass(/hasChanges/);
    // Removing an earlier record shifts every surviving node and history index.
    await unlink(path.join(root,'categories/root/objects/first.md'));
    await expect(page.locator('#viewport .node')).toHaveCount(4);
    await preserved();
    await page.locator('#returnNode').click();
    await expect(page.locator('#viewport .node:visible')).toHaveCount(1);
    await expect(node('A')).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Source edits and disk deletions preserve pins, zoom and navigation by ID');
  } finally {
    await page?.close();
    await app?.close();
    await rm(root, { recursive:true, force:true });
  }
}

async function check(browser, width) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lore-board-'));
  let app, page;
  try {
    await cp(path.join(__dirname, '../../examples/approval'), root, { recursive:true });
    const initial = await readProject(root);
    const [first, target] = initial.model.objects;
    app = await preview(root);
    page = await browser.newPage({ viewport:{ width, height:844 }, reducedMotion:'reduce' });
    const errors = [], writes = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.method() === 'POST') writes.push(r.url()); });
    page.setDefaultTimeout(4000);
    await page.goto(app.url, { waitUntil:'domcontentloaded' });
    const board = page.locator('#viewport');
    const menu = page.getByRole('menu');
    const item = name => menu.getByRole('menuitem', { name, exact:true });
    const button = name => page.getByRole('button', { name, exact:true });
    const node = name => board.getByRole('button', { name, exact:true });
    const dialog = page.locator('#dialog');
    const combo = name=>dialog.getByRole('combobox',{name,exact:true});
    const option = name=>dialog.getByRole('option',{name,exact:true});
    const groupName = id=>initial.model.groups.find(g=>g.id===id).name;
    const field = name => dialog.locator('[name="' + name + '"]');
    const submit = async () => {
      await dialog.locator('[type=submit]').click();
      await expect(dialog).toBeHidden();
    };
    const right = { button:'right' };
    const escape = () => page.keyboard.press('Escape');
    const camera = () => page.locator('#scene').evaluate(el => el.style.transform);
    const position = async (el, x, y) => {
      const rect = await el.boundingBox();
      expect(Math.abs(rect.x + rect.width / 2 - x)).toBeLessThan(2);
      expect(Math.abs(rect.y + rect.height / 2 - y)).toBeLessThan(2);
    };
    const checkBounds = async () => {
      await expect(menu).toBeVisible();
      const b = await board.boundingBox(), m = await menu.boundingBox();
      expect(m.x).toBeGreaterThanOrEqual(b.x);
      expect(m.y).toBeGreaterThanOrEqual(b.y);
      expect(m.x + m.width).toBeLessThanOrEqual(b.x + b.width);
      expect(m.y + m.height).toBeLessThanOrEqual(b.y + b.height);
    };

    await expect(node(first.name)).toBeVisible();
    const rail = page.getByRole('group', { name:'Tools', exact:true });
    const railBounds = await rail.boundingBox();
    expect(railBounds.x + railBounds.width).toBeLessThan(75);
    for (const id of ['select','hand','create','nodeActions','overview','clusters','depth','names','settings']) {
      const tool = rail.locator('#'+id);
      await expect(tool).toBeVisible();
      const box = await tool.boundingBox();
      expect(box.y).toBeGreaterThan(100);
      expect(Math.abs(box.x+box.width/2-railBounds.x-railBounds.width/2)).toBeLessThan(1);
    }
    const depth = rail.getByRole('button',{name:'Graph depth'});
    await depth.hover();
    await expect(page.getByRole('tooltip')).toContainText('2 steps');
    await depth.click();
    const list = page.locator('#depthMenu');
    await expect(list).toBeVisible();
    expect((await list.boundingBox()).x).toBeGreaterThan(railBounds.x+railBounds.width);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(rail.locator('#depthValue')).toHaveText('1');
    await expect(depth).toBeFocused();
    await expect(page.getByRole('tooltip')).not.toContainText('2 steps');
    await depth.click();
    await list.locator('[data-depth="2"]').click();
    await button('Entire project').click();
    await button('Back').hover();
    await expect(page.getByRole('tooltip')).toContainText('Back to object');
    await expect(page.getByRole('tooltip')).not.toContainText('Esc');
    await button('Back').click();
    await button('Graph settings').click();
    const settings = page.getByRole('dialog',{name:'Graph view'});
    await expect(settings).toBeVisible();
    await expect(settings.getByRole('switch')).toHaveCount(3);
    const dots = settings.getByRole('switch',{name:'Dot grid'});
    await expect(dots).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(settings.getByRole('button',{name:'Close graph settings'})).toBeFocused();
    const labels = button('Labels');
    const initialLabels = await labels.getAttribute('aria-pressed');
    await page.keyboard.press('l');
    await expect(labels).toHaveAttribute('aria-pressed',initialLabels);
    await page.keyboard.press('Tab');
    await expect(dots).toBeFocused();
    await page.keyboard.press('Space');
    await expect(board).toHaveClass(/bare/);
    const minimum = settings.getByRole('radiogroup',{name:'Minimum weight'});
    await expect(minimum.getByRole('radio',{name:'2'})).toBeChecked();
    await minimum.getByRole('radio',{name:'4'}).click();
    await page.keyboard.press('ArrowRight');
    await expect(minimum.getByRole('radio',{name:'5'})).toBeChecked();
    const bounds = await settings.boundingBox();
    expect(bounds.x).toBeGreaterThan(railBounds.x + railBounds.width);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
    expect(await settings.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(button('Graph settings')).toBeFocused();
    await button('Graph settings').click();
    await expect(dots).not.toBeChecked();
    await expect(minimum.getByRole('radio',{name:'5'})).toBeChecked();
    await dots.click();
    await minimum.getByRole('radio',{name:'2'}).click();
    await settings.getByRole('button',{name:'Close graph settings'}).click();
    await expect(button('Graph settings')).toBeFocused();
    await page.mouse.click(width - 2, 842, right);
    await checkBounds();
    await expect(item('Create entity')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item('Create category')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('Create entity')).toBeFocused();
    await escape();
    await expect(menu).toBeHidden();
    await expect(board).toBeFocused();
    await page.keyboard.press('Shift+F10');
    await expect(item('Create entity')).toBeVisible();
    await page.mouse.click(5, 215);
    await expect(menu).toBeHidden();
    const categories = await page.locator('#types').boundingBox();
    const tools = await page.locator('#author').boundingBox();
    expect(categories.x + categories.width <= tools.x || tools.y + tools.height <= categories.y).toBe(true);
    await button('Create').click();
    await expect(item('Create category')).toBeVisible();
    expect((await menu.boundingBox()).x).toBeGreaterThan(railBounds.x+railBounds.width);
    await escape();
    await expect(button('Create')).toBeFocused();
    await button('Node actions').click();
    await expect(item('View')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#inspector h2')).toHaveText(first.name);
    if (width === 390) await page.locator('#close').click();
    await node(target.name).click(right);
    await item('View').click();
    await expect(page.locator('#inspector h2')).toHaveText(target.name);
    await page.locator('#close').click();
    await node(first.name).click();
    await expect(page.locator('#inspector h2')).toHaveText(first.name);
    await page.locator('#close').click();
    await node(target.name).click(right);
    await item('View').click();
    await page.locator('#categoryButton').click();
    await page.locator('#uncheckAll').press('Enter');
    await expect(page.locator('#inspector h2')).toHaveText(first.name);
    await expect(board.locator('.node:visible')).toHaveCount(1);
    await page.locator('#checkAll').press('Enter');
    await escape();
    await page.locator('#close').click();
    await node(target.name).focus();
    await page.keyboard.press('Shift+F10');
    await expect(item('Edit')).toBeVisible();
    await escape();
    await expect(node(target.name)).toBeFocused();

    await page.locator('#network').click();
    await page.locator('#overview').click();
    await node(target.name).click(right);
    await item('Edit').click();
    await expect(field('name')).toHaveValue(target.name);
    await field('name').fill('Dismiss this draft');
    await escape();
    await expect(dialog).toBeHidden();
    await expect(node(target.name)).toBeVisible();
    await page.mouse.click(6, 205, right);
    await page.locator('#wikiMode').click();
    await expect(menu).toBeHidden();
    await page.locator('#network').click();
    await page.locator('#overview').click();
    await page.keyboard.press('h');
    await expect(board).toHaveClass(/hand/);
    await page.keyboard.press('v');
    await expect(board).not.toHaveClass(/hand/);
    await board.focus();
    await page.keyboard.down('Space');
    await expect(board).toHaveClass(/hand/);
    await page.keyboard.up('Space');
    await expect(board).not.toHaveClass(/hand/);
    await page.mouse.move(12, 198);
    await page.mouse.down(right);
    await board.dispatchEvent('pointercancel', { pointerId:1 });
    await page.mouse.up(right);
    await expect(menu).toBeHidden();
    expect(writes).toHaveLength(0);
    await expect(page.locator('#projectButton')).not.toHaveClass(/hasChanges/);

    await page.locator('#larger').click();
    const beforePan = await camera();
    await page.mouse.move(60, 186);
    await page.mouse.down(right);
    await page.mouse.move(78, 197, { steps:4 });
    await page.mouse.up(right);
    await expect(menu).toBeHidden();
    const transformed = await camera();
    expect(transformed).not.toEqual(beforePan);
    await expect(page.locator('#scale')).toHaveText('120%');
    const x = Math.round(width * .68), y = 218;
    await page.mouse.click(x, y, right);
    await item('Create entity').click();
    await field('name').fill('North ⚓');
    await submit();
    await expect(node('North ⚓')).toBeVisible();
    await position(node('North ⚓'), x, y);
    await expect(node('North ⚓')).toBeFocused();
    expect(await camera()).toEqual(transformed);

    // The inspector shows North. Each subsequent action targets a different clicked entity.
    if (width !== 390) {
      await page.locator('#details').click();
      await expect(page.locator('#inspector h2')).toHaveText('North ⚓');
    }
    await node(target.name).click(right);
    await item('Add child').click();
    await expect(combo('Parent')).toHaveText(target.name);
    await expect(combo('Category')).toHaveText(groupName(target.group));
    await field('name').fill('Owned');
    await combo('Category').click();
    await option(groupName(first.group)).click();
    await submit();
    await expect(board.locator('line[data-owner]')).toHaveCount(1);
    await node(first.name).click(right);
    await item('Add relation').click();
    await expect(field('name')).toHaveValue(first.name);
    const row = dialog.getByRole('group', { name:'Relation' }).last();
    const action = row.getByRole('textbox',{name:'Action'});
    await expect(action).toBeFocused();
    await action.fill('Audits');
    await row.getByRole('combobox',{name:'Target'}).click();
    await option('North ⚓').click();
    await submit();
    await node(target.name).click(right);
    await item('Edit').click();
    await expect(field('name')).toHaveValue(target.name);
    await field('name').fill('Renamed');
    await submit();
    if (await page.locator('#drawer').isVisible()) await page.locator('#close').click();

    const categoryCamera = await camera();
    await page.mouse.click(x, y + 58, right);
    await item('Create category').click();
    await field('name').fill('Ports');
    await field('single').fill('Port');
    await submit();
    const ports = board.locator('.heading').filter({ hasText:'Ports' });
    await expect(ports).toBeVisible();
    await position(ports, x, y + 58);
    await expect(ports).toBeFocused();
    expect(await camera()).toEqual(categoryCamera);
    await ports.click(right);
    await item('Add subcategory').click();
    await expect(combo('Parent')).toHaveText('Ports');
    await field('name').fill('Docks');
    await field('single').fill('Dock');
    await submit();
    await board.locator('.heading').filter({ hasText:'Docks' }).click(right);
    await item('Create entity').click();
    await expect(combo('Category')).toHaveText('Ports › Docks');
    await field('name').fill('Wharf');
    await submit();

    expect(writes).toHaveLength(0);
    expect((await readProject(root)).files).toEqual(initial.files);
    await page.locator('#projectButton').click();
    await page.locator('#saveFile').click();
    await expect(page.locator('#projectButton')).not.toHaveClass(/hasChanges/);
    const { model:saved } = await readProject(root);
    expect(writes).toHaveLength(1);
    const byName = name => saved.objects.find(o => o.name === name);
    expect(byName('Owned')).toMatchObject({ parent:target.id, group:first.group });
    expect(byName('Renamed').id).toEqual(target.id);
    expect(saved.links).toHaveLength(initial.model.links.length + 1);
    expect(saved.links).toContainEqual({ from:first.id, to:byName('North ⚓').id, verb:'Audits', weight:'2' });
    const portsID = saved.groups.find(g => g.name === 'Ports').id;
    expect(saved.groups.find(g => g.name === 'Docks')).toMatchObject({ id:byName('Wharf').group, parent:portsID });
    await page.reload({ waitUntil:'domcontentloaded' });
    await page.locator('#overview').click();
    await expect(node('Wharf')).toBeVisible();
    await expect(board.locator('line[data-owner]')).toHaveCount(1);
    await page.locator('#network').click();
    const anchor = await node(first.name).boundingBox();
    const anchorX = anchor.x + anchor.width / 2, anchorY = anchor.y + anchor.height / 2;
    for (const [name, x] of [['East', 164], ['West', 236]]) {
      await page.mouse.click(x, 199, right);
      await item('Create entity').click();
      await field('name').fill(name);
      await submit();
      await expect(page.locator('#depth')).toBeVisible();
      await position(node(name), x, 199);
      await position(node(first.name), anchorX, anchorY);
    }
    await node('East').click(right);
    await item('Add child').click();
    await field('name').fill('Nested');
    await submit();
    await expect(page.locator('#depth')).toBeVisible();
    await position(node('East'), 164, 199);
    await position(node('West'), 236, 199);
    await expect(node('Nested')).toBeVisible();

    // A same-project schema edit should not dislodge session placements.
    await page.locator('#projectButton').click();
    await page.locator('#schema').click();
    await page.locator('#addField').click();
    await field('name').fill('Board note');
    await dialog.locator('[type=submit]').click();
    await expect(page.locator('#addField')).toBeVisible();
    await escape();
    await position(node('East'), 164, 199);
    await position(node('West'), 236, 199);

    for (const name of ['Automatic A', 'Automatic B']) {
      await button('Create').click();
      await item('Create entity').click();
      await field('name').fill(name);
      await submit();
    }
    await separated(node('Automatic A'), node('Automatic B'));

    await page.mouse.move(anchorX, anchorY);
    await page.mouse.wheel(0, -800);
    await expect(page.locator('#scale')).toHaveText('350%');
    const ownership = board.locator('line[data-owner]');
    const previous = await ownership.count();
    for (const name of ['Child A', 'Child B']) {
      await node(first.name).press('Shift+F10');
      await item('Add child').click();
      await field('name').fill(name);
      await submit();
      await separated(node(first.name), node(name));
      await expect(node(name)).toBeInViewport();
    }
    await separated(node('Child A'), node('Child B'));
    await expect(ownership).toHaveCount(previous + 2);

    // Reveal a weak edge, follow it to a node that also has a strong edge, then remount.
    await page.locator('#network').click();
    await page.locator('#query').fill(first.name);
    await page.locator('#query').press('Enter');
    await node(first.name).press('Shift+F10');
    await item('Edit').click();
    const director = initial.model.objects.find(o => o.id === 'director');
    const weak = dialog.getByRole('group',{name:'Relation'}).filter({hasText:director.name});
    await weak.getByRole('radio',{name:'1'}).check();
    await submit();
    await page.locator('#network').click();
    await page.locator('#toggleMinor').click();
    await node(director.name).click();
    await page.mouse.move(6, 210);
    await expect(page.locator('#toggleMinor')).toBeHidden();
    const lines = board.locator('#edges line');
    const beforeChild = await lines.count();
    await node(director.name).press('Shift+F10');
    await item('Add child').click();
    await field('name').fill('With weak history');
    await submit();
    await expect(page.locator('#toggleMinor')).toBeHidden();
    await expect(lines).toHaveCount(beforeChild + 1);
    expect(writes).toHaveLength(1);
    expect(errors).toEqual([]);
    console.log('Board passed at ' + width + ' px');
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
    await checkRootRefresh(browser);
    await checkZoomSwitch(browser);
    await checkHiddenPins(browser);
    for (const width of [390, 1024, 1440]) await check(browser, width);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
