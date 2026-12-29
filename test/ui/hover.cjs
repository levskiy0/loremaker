// Run after npm run home:build with local Chrome, or set CHROMIUM_PATH.
const { chromium, expect } = require('playwright/test');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { preview } = require('../../core/preview.cjs');
const { writeProject } = require('../../core/project.cjs');
const Lore = require('../../prototype/lore.js');
const Starters = require('../../prototype/starters.js');

function denseProject() {
  const model = Starters.create('Dense', 'architecture');
  model.objects[1].art = '1';
  model.links[2].weight = '1'; // Capacity → Seat ledger is hidden until hover.
  for (let i = 0; i < 32; i++) {
    const id = 'worker-' + i;
    model.objects.push({ id, name:'Worker process ' + i, group:'services' });
    model.links.push({ from:'booking', to:id, verb:'uses', weight:'3' });
    if (i) model.links.push({ from:'worker-' + (i-1), to:id, verb:'calls', weight:'3' });
  }
  return model;
}

async function layout(page) {
  return page.locator('#viewport .node:visible').evaluateAll(nodes => {
    const box = el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y, width, height];
    };
    return nodes.map(el => {
      const name = el.querySelector('.name');
      const style = getComputedStyle(name);
      const portrait = el.querySelector('.portrait');
      return {
        id:el.dataset.entity, node:box(el), portrait:portrait && box(portrait),
        caption:box(name), font:style.font, display:style.display, visibility:style.visibility
      };
    });
  });
}

async function check(browser, url, model, width, reducedMotion) {
  const page = await browser.newPage({ viewport:{width, height:844}, reducedMotion });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(url, {waitUntil:'domcontentloaded'});
    const board = page.locator('#viewport');
    const node = name => board.getByRole('button', {name, exact:true});
    const target = node(model.objects[1].name);
    const selected = board.locator('.node.main:visible');
    await expect(selected).toHaveAccessibleName(model.objects[0].name);
    await expect(board.locator('.node:visible')).toHaveCount(model.objects.length);
    await expect(selected.locator('.name')).toBeVisible();
    if (width >= 1024 && model.title === 'Story') await expect(node('Brass ticket').locator('.name')).toBeVisible();
    const actions = () => board.locator('#edges text').evaluateAll(labels => labels.map(label => {
      const {x,y,width,height} = label.getBoundingClientRect();
      return [label.textContent, x, y, width, height, getComputedStyle(label).font];
    }));
    const before = await layout(page), actionsBefore = await actions();
    const selectedBefore = await selected.getAttribute('data-entity');
    const lines = board.locator('#edges line');
    const lineCount = await lines.count();
    const { x, y, width:size } = await target.boundingBox();
    const cx = x + size/2, cy = y + size/2;
    // Sample the hit area on either side of the button, including its padded rim.
    const hitMap = () => target.evaluate(el => {
      const { x, y, width } = el.getBoundingClientRect();
      return Array.from({length:12}, (_, i) =>
        document.elementFromPoint(x + width + i, y + width/2)?.closest('.node') === el);
    });
    const hits = await hitMap();
    async function unchanged() {
      expect(await layout(page)).toEqual(before);
      expect(await actions()).toEqual(expect.arrayContaining(actionsBefore));
      expect(await selected.getAttribute('data-entity')).toBe(selectedBefore);
      expect(await hitMap()).toEqual(hits);
    }
    async function settled() {
      await page.evaluate(async () => {
        await Promise.all(document.getAnimations().map(a => a.finished));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      await unchanged();
    }
    for (let i = 0; i < 2; i++) {
      await page.mouse.move(cx, cy);
      await unchanged();
      expect(await target.evaluate(el => el.matches(':hover'))).toBe(true);
      const id=model.objects[1].id;
      const adjacent=model.links.filter(l=>l.from===id||l.to===id);
      await expect(board.locator('#edges line[opacity="0.92"]')).toHaveCount(adjacent.length);
      if (model.title === 'Dense') await expect(lines).toHaveCount(lineCount + 1);
      if (model.title === 'Story') {
        await expect(node('Brass ticket')).toHaveClass(/\bfaint\b/);
        await expect(node('North Depot')).not.toHaveClass(/\bfaint\b/);
      }
      await settled();
      for (const offset of [-1, 1, 7, -1]) {
        await page.mouse.move(x + size + offset, cy);
        await unchanged();
      }
      await page.mouse.move(2, 240);
      await expect(lines).toHaveCount(lineCount);
      await expect(board.locator('.node.faint')).toHaveCount(0);
      await settled();
    }
    if (model.title === 'Story') {
      const depot = node('North Depot');
      await expect(depot.locator('.name')).toBeHidden();
      await depot.hover();
      await unchanged();
      const hint = board.locator('.node-hint');
      await expect(hint).toBeVisible();
      await expect(hint).toHaveText('North Depot');
      await expect(hint).toHaveCSS('pointer-events', 'none');
      // Keyboard focus takes over from the pointer, then gives the hint back on Tab.
      await target.focus();
      await page.keyboard.press('Tab');
      await expect(depot).toBeFocused();
      await expect(depot.locator('.name')).toBeVisible();
      await expect(hint).toBeHidden();
      // Changing label visibility while focused must not leave stale hint state.
      await page.keyboard.press('l');
      await page.keyboard.press('l');
      await expect(depot.locator('.name')).toBeVisible();
      await expect(hint).toBeHidden();
      await page.keyboard.press('Tab');
      await expect(depot.locator('.name')).toBeHidden();
      await expect(hint).toBeVisible();
      await page.mouse.move(2, 240);
      await expect(hint).toBeHidden();

      // Pan a hidden caption up against the viewport, including at a non-unit zoom.
      await page.locator('#larger').click();
      const port = await board.boundingBox(), point = await depot.boundingBox();
      await page.mouse.move(point.x + point.width/2, point.y + point.height/2);
      await page.mouse.down({button:'middle'});
      await page.mouse.move(port.x + 8, port.y + 8);
      await page.mouse.up({button:'middle'});
      await page.mouse.move(port.x + 9, port.y + 9);
      await expect(hint).toBeVisible();
      const tip = await hint.boundingBox();
      expect(tip.x).toBeGreaterThanOrEqual(port.x);
      expect(tip.y).toBeGreaterThanOrEqual(port.y);
      expect(tip.x + tip.width).toBeLessThanOrEqual(port.x + port.width);
      expect(tip.y + tip.height).toBeLessThanOrEqual(port.y + port.height);
      await page.locator('#scale').click();
    }
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 28, cy + 24, {steps:4});
    // Drag and highlighted edges paint on the next animation frame.
    await expect(async () => {
      const dragged = await target.boundingBox();
      expect(dragged.x - x).toBeCloseTo(28, 0);
      expect(dragged.y - y).toBeCloseTo(24, 0);
      // The highlighted source line must move with the button all the way to its rim.
      const starts = await board.locator('#edges line[opacity="0.92"]').evaluateAll(lines =>
        lines.map(line => {
          const point = new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(line.getScreenCTM());
          return [point.x, point.y];
        }));
      const nearest = Math.min(...starts.map(([u,v]) =>
        Math.hypot(u - dragged.x - dragged.width/2, v - dragged.y - dragged.height/2)));
      expect(nearest).toBeCloseTo(dragged.width/2, 0);
    }).toPass({timeout:2000});
    await page.mouse.up();
    expect(await selected.getAttribute('data-entity')).toBe(selectedBefore);
    expect(errors).toEqual([]);
    console.log(model.title, width, reducedMotion, 'hover, hit areas and drag passed');
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ?
    { executablePath:process.env.CHROMIUM_PATH } : { channel:'chrome' });
  try {
    for (const model of [Starters.create('Architecture', 'architecture'), Starters.create('Story', 'story'), denseProject()]) {
      const root = await mkdtemp(path.join(os.tmpdir(), 'lore-hover-'));
      let app;
      try {
        await writeProject(root, {files:[...Lore.pack(model)]}, true);
        app = await preview(root);
        for (const [width, motion] of [[1440,'no-preference'], [390,'no-preference'], [1024,'reduce'], [390,'reduce']]) {
          await check(browser, app.url, model, width, motion);
        }
      } finally {
        await app?.close();
        await rm(root, {recursive:true, force:true});
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
