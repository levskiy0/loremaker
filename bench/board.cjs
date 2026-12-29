const { chromium, expect } = require('playwright/test');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { preview } = require('../core/preview.cjs');
const { writeProject } = require('../core/project.cjs');
const Lore = require('../prototype/lore.js');
const Starters = require('../prototype/starters.js');
const { summarize } = require('./stats.cjs');

function fixture(portraits) {
  const model = Starters.create('Harbor', 'architecture');
  // The synthetic entities replace all API methods and their property values.
  model.values = [];
  if (portraits) {
    model.groups.find(g=>g.id==='services').shape='hexagon';
    model.groups.find(g=>g.id==='stores').shape='diamond';
  }
  model.objects = Array.from({ length:200 }, (_, i) => ({
    id:'app'+i, name:'API '+(i+1), group:i%4 ? 'services' : 'stores',
    art:portraits?String(i%24):''
  }));
  model.links = model.objects.flatMap(({id}, i) => [1,17].map(offset => ({
    from:id, to:model.objects[(i+offset)%model.objects.length].id, verb:'reads', weight:'3'
  })));
  return model;
}

// Observe trusted events and animation frames without reading layout on every frame.
function startSampling() {
  if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) throw Error('Long Task API unavailable');
  const samples = [], tasks = [], warnings = [];
  const observer = new PerformanceObserver(list => tasks.push(...list.getEntries()));
  observer.observe({type:'longtask'});
  const alerts = new MutationObserver(records => {
    for (const {target} of records) if (!target.hidden) warnings.push(target.textContent);
  });
  for (const el of document.querySelectorAll('#feedback, [role=alert]')) {
    alerts.observe(el, {attributes:true, childList:true});
  }
  let dragMoves = 0, wheels = 0, maxZoom = 100, dragFrames = 0, zoomFrames = 0;
  addEventListener('pointermove', e => {
    if (e.isTrusted && e.buttons === 1 && e.target.closest('.node.held')) dragMoves++;
  });
  addEventListener('wheel', e => { if (e.isTrusted) wheels++; });
  let first, last, frame;
  const scene = document.querySelector('#scene');
  function measure(t) {
    if (last !== undefined) samples.push(t - last);
    first ??= t;
    last = t;
    if (wheels) {
      zoomFrames++;
      maxZoom = Math.max(maxZoom, new DOMMatrix(scene.style.transform).a * 100);
    } else if (dragMoves) dragFrames++;
    frame = requestAnimationFrame(measure);
  }
  window.finishSampling = () => new Promise(resolve => requestAnimationFrame(() => {
    cancelAnimationFrame(frame);
    tasks.push(...observer.takeRecords());
    observer.disconnect();
    alerts.disconnect();
    resolve({samples, tasks:tasks.map(t => t.duration), warnings, durationMs:last-first,
      dragMoves, wheels, maxZoom, dragFrames, zoomFrames});
  }));
  return new Promise(resolve => requestAnimationFrame(t => { measure(t); resolve(); }));
}

async function gesture(page) {
  const nodes = page.locator('#viewport .node:visible');
  const edges = page.locator('#edges line:visible');
  await expect(nodes).toHaveCount(200);
  await expect(edges).toHaveCount(400);
  await page.evaluate(() => document.fonts.ready);
  const target = await nodes.evaluateAll(elements => {
    for (const el of elements) {
      const box = el.getBoundingClientRect();
      const x = box.x + box.width/2, y = box.y + box.height/2;
      if (x > 550 && x < 920 && y > 290 && y < 650 &&
          document.elementFromPoint(x,y)?.closest('.node') === el) return {id:el.dataset.entity, x, y};
    }
  });
  if (!target) throw Error('No accessible drag target in the center of the graph');
  const {id, x, y} = target;
  const node = page.locator('.node[data-entity="'+id+'"]');
  await page.mouse.move(x,y);
  await expect(page.locator('.node:hover')).toHaveAttribute('data-entity',id);
  await page.evaluate(startSampling);
  const start = performance.now();
  await page.mouse.down();
  let t;
  while ((t = performance.now()-start) < 7500) {
    await page.mouse.move(x+120*Math.sin(t/450), y+80*Math.sin(t/270));
  }
  await expect(node).toHaveClass(/\bheld\b/);
  const duringDrag = await page.evaluate(() => {
    const count = selector => [...document.querySelectorAll(selector)].filter(el =>
      el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true})).length;
    return {nodes:count('#dots .node'), edges:count('#edges line')};
  });
  const box = await node.boundingBox();
  const dragDistance = Math.hypot(box.x+box.width/2-x, box.y+box.height/2-y);
  await page.mouse.up();
  let step = 0;
  while (performance.now()-start < 10000) {
    await page.mouse.wheel(0, Math.floor(step++/6)%2 ? 25 : -25);
  }
  const data = await page.evaluate(() => window.finishSampling());
  return {nodes:await nodes.count(), edges:await edges.count(), duringDrag, dragDistance, ...data};
}

async function measureBoard({portraits=false}={}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lore-board-bench-'));
  let app, browser;
  try {
    await writeProject(root, {files:[...Lore.pack(fixture(portraits))]}, true);
    app = await preview(root);
    browser = await chromium.launch(process.env.CHROMIUM_PATH ?
      {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
    const viewport = {width:1440, height:900};
    const page = await browser.newPage({viewport, reducedMotion:'no-preference'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(app.url);
    // The template includes Overview before the asynchronous project read mounts the graph.
    await expect(page.locator('#viewport .node:visible').first()).toBeVisible();
    await page.locator('#overview').click();
    const {samples,tasks,warnings,...interaction} = await gesture(page);
    errors.push(...warnings, ...await page.locator('[role=alert]:visible, #feedback:visible').allTextContents());
    const {count,p50,p95,p99} = summarize(samples, 0, errors.length);
    return {os:os.platform()+' '+os.release(), cpu:os.cpus()[0].model, node:process.version,
      chrome:browser.version(), viewport, ...interaction, frames:count,
      frameP50:p50, frameP95:p95, frameP99:p99, longTasks:tasks.length,
      longestTaskMs:Math.max(0,...tasks), errors};
  } finally {
    await browser?.close();
    await app?.close();
    await rm(root, {recursive:true, force:true});
  }
}

module.exports = { measureBoard };
if (require.main === module) measureBoard().then(result => {
  console.log(JSON.stringify(result));
  if (result.errors.length) process.exitCode = 1;
}).catch(error => { console.error(error); process.exitCode = 1; });
