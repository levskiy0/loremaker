'use strict';
// Compare the same synthetic Markdown and query results on real IPC and HTTP transports.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const base = fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()), 'lore-hosts-'));
function dir(name) {
  const p = path.join(base, name);
  fs.mkdirSync(p);
  return p;
}
const root = dir('root'), profile = dir('electron'), chrome = dir('chrome');
Object.assign(process.env, {HOME:dir('home'), TMPDIR:dir('tmp'), XDG_CONFIG_HOME:dir('config'),
  XDG_CACHE_HOME:dir('cache'), LORE_STATE_DIR:dir('web-state')});
const { _electron, chromium } = require('playwright/test');
const { formatDoc, pathFor } = require('../../core/v2/document.cjs');
const { preview } = require('../../core/preview.cjs');
const { revisionFor } = require('../../core/v2/commit.cjs');
const project = 'shop';
const ref = id => ({project, id});
const seq = (n, fn) => Array.from({length:n}, (_, i) => fn(String(i).padStart(3,'0'), i));
const leaves = seq(202, s => 'leaf-'+s);
const directed = seq(401, (s,i) => ({id:'edge-'+s, weight:i===400?2:3, type:'uses', target:ref('target')}));
const fan = seq(leaves.length,(s,i)=>({id:'fan-'+s,weight:3,type:'uses',target:ref(leaves[i])}));
function fixture() {
  function write(kind, id, data={}, raw) {
    const doc = {lore:2, kind, id, name:id, body:'', ...data};
    const file = path.join(root,pathFor(doc));
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,raw ?? formatDoc(doc),{flag:'wx'});
  }
  write('project',project);
  write('category','items');
  write('category','hubs');
  write('relation','uses');
  for (const id of leaves) write('entity',id,{category:'items'});
  write('entity','hub',{category:'hubs',relations:directed});
  write('entity','target',{category:'hubs'});
  write('entity','star',{category:'hubs',relations:fan});
  write('sheet','dest');
  // As in test/index-graph.test.cjs. Unmounted references consume visits but no local nodes.
  write('sheet','source',{},'---\nlore: 2\nkind: sheet\nid: source\nname: Sheet\nlinks: [' +
    '{to: {project: r, id: x}},'.repeat(4001) + '{to: {project: shop, id: dest}}]\n---\n');
}
function revision() {
  return revisionFor(fs.readdirSync(root,{recursive:true}).filter(p=>p.endsWith('.md')).map(p=>
    [p,createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex')]));
}
const networkFlags = ['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run',
  '--no-default-browser-check','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'];
async function electron(run) {
  const app = await _electron.launch({executablePath:require('electron'),
    args:[path.resolve('test/ui/home-electron.cjs'),'--user-data-dir='+profile,'--project',root,...networkFlags],
    env:{...process.env,LORE_TEST_PROFILE:profile,LORE_STATE_DIR:dir('native-state')}});
  try {
    const [data,storage,version] = await app.evaluate(({app})=>[app.getPath('userData'),app.getPath('sessionData'),process.versions.electron]);
    assert.deepEqual([data,storage],[profile,profile]);
    const page = await app.firstWindow(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.waitForURL(pathToFileURL(path.resolve('dist/studio/index.html')).href,{timeout:30000});
    const initial = await page.evaluate(()=>window.loreDesktop.load());
    assert.equal(initial.version,2);
    assert.equal(initial.files,undefined);
    console.log('Electron',version,'real v2 preload and IPC');
    const results = await run('ipc', q=>page.evaluate(input=>window.loreDesktop.v2.query(input),q));
    assert.deepEqual(await app.evaluate(()=>globalThis.unexpectedNetwork),[]);
    assert.deepEqual(errors,[]);
    return results;
  } finally {
    await app.close();
  }
}
async function browser(run) {
  const server = await preview(root,0,undefined,{cacheDir:dir('web-index')});
  let ctx;
  try {
    const url = new URL(server.url);
    assert.equal(url.hostname,'127.0.0.1');
    assert.equal(url.protocol,'http:');
    assert.ok(url.port);
    assert.ok(url.hash.length>25);
    ctx = await chromium.launchPersistentContext(chrome,{...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel:'chrome' }), headless:true,
      args:networkFlags,env:{...process.env},serviceWorkers:'block'});
    const errors = [];
    await ctx.route('**/*', route=>{
      const req = route.request(), target = new URL(req.url());
      if (target.origin!==url.origin || req.headers().authorization!==
          (target.pathname.startsWith('/api/')?'Bearer '+url.hash.slice(1):undefined)) {
        errors.push('unexpected destination or authorization');
        return route.abort();
      }
      return route.continue();
    });
    const page = ctx.pages()[0] || await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(server.url);
    await page.waitForFunction(()=>!location.hash && Boolean(sessionStorage.getItem('lore.v2')));
    assert.equal(new URL(page.url()).origin,url.origin);
    const version = await page.evaluate(()=>navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1]);
    assert.ok(version);
    console.log('Chrome',version,'loopback',url.origin);
    const results = await run('http',q=>page.evaluate(async input=>{
      const response = await fetch('/api/v2/query',{method:'POST',
        headers:{authorization:'Bearer '+sessionStorage.getItem('lore.v2'),'content-type':'application/json'},
        body:JSON.stringify(input),redirect:'error',credentials:'omit'});
      const result = await response.json();
      if (!response.ok) throw Error(response.status+' '+result.error);
      return result;
    },q));
    assert.deepEqual(errors,[]);
    return results;
  } finally {
    try { await ctx?.close(); } finally { await server.close(); }
  }
}
async function check(label, ask) {
  const end=Date.now()+30000;
  let manifest;
  do {
    manifest=await ask({type:'manifest'});
    if (manifest.complete && !manifest.stale) break;
    assert.ok(Date.now()<end,'manifest timed out in state '+manifest.state);
    await delay(50);
  } while(true);
  assert.equal(manifest.project,project);
  assert.equal(manifest.version,2);
  assert.equal(manifest.revision,revision());
  const results={};
  async function collect(name,q) {
    const responses=[];
    let cursor;
    do {
      assert.ok(responses.length<8,name+' failed to advance');
      const requestId='parity-'+name+'-'+responses.length;
      const r=await ask({...q,fresh:true,requestId,...(cursor?{cursor}:{})});
      assert.equal(r.requestId,requestId);
      assert.equal(r.revision,manifest.revision);
      assert.equal(r.stale,false);
      if (r.complete) assert.equal(r.next,null);
      else {
        assert.equal(r.complete,false);
        assert.equal(typeof r.next,'string');
        assert.ok(r.next.length>0);
      }
      if (q.type==='neighbors') {
        assert.ok(r.nodes.length<=200 && r.edges.length<=400 && r.visits<=4000);
        assert.ok(Buffer.byteLength(JSON.stringify(r))<=256*1024);
        const present=new Set(r.nodes.map(n=>n.ref.id));
        assert.equal(present.size,r.nodes.length);
        for (const e of r.edges) assert.ok(present.has(e.source.id) && present.has(e.target.id));
        if (!r.complete) assert.equal(r.total,null);
      }
      // Only the opaque cursor token is host-specific. Follow it before checking parity.
      cursor=r.next;
      responses.push({...r,next:cursor?'opaque':null});
    } while (cursor);
    results[name]=responses;
    return responses;
  }
  for (const [name,opts,sizes] of [['default',{},[50,50,50,50,2]],['max',{limit:1000},[100,100,2]]]) {
    const pages=await collect(name,{type:'page',category:'items',...opts});
    assert.deepEqual(pages.map(p=>p.items.length),sizes);
    assert.ok(pages.every(p=>p.total===leaves.length));
    assert.deepEqual(pages.flatMap(p=>p.items.map(item=>item.ref)),leaves.map(ref));
    console.log(label,name,'pages',sizes.join('+'));
  }
  const graph=(id,options={})=>({type:'neighbors',ref:ref(id),direction:'out',depth:1,...options});
  const tuples=pages=>pages.map(p=>[p.nodes.length,p.edges.length,p.reason,p.complete]);
  const allEdges=pages=>pages.flatMap(p=>p.edges);
  const expected=directed.map(e=>({family:'relation',source:ref('hub'),...e}));
  for (const [name,q] of [['out',graph('hub')],['in',graph('target',{direction:'in'})]]) {
    const pages=await collect(name,q);
    assert.deepEqual(tuples(pages),[[2,400,'edge_limit',false],[2,1,null,true]]);
    assert.deepEqual(allEdges(pages),expected);
    assert.equal(pages.at(-1).total,2);
    console.log(label,name,'directed edges',JSON.stringify(tuples(pages)));
  }
  const exact=await collect('exact',graph('hub',{minWeight:3}));
  assert.deepEqual(tuples(exact),[[2,400,null,true]]);
  assert.deepEqual(allEdges(exact),expected.slice(0,400));
  const reverse=await collect('reverse',graph('target'));
  assert.deepEqual(tuples(reverse),[[1,0,null,true]]);
  const star=await collect('star',graph('star'));
  assert.deepEqual(tuples(star),[[200,199,'node_limit',false],[4,3,null,true]]);
  assert.equal(star.at(-1).total,203);
  assert.deepEqual(allEdges(star),fan.map(e=>({family:'relation',source:ref('star'),...e})));
  const visits=await collect('visits',graph('source',{includeNavigation:true}));
  assert.deepEqual(tuples(visits),[[1,0,'visit_limit',false],[2,1,null,true]]);
  assert.equal(visits[0].visits,4000);
  assert.deepEqual(visits[1].nodes.map(n=>n.ref),['source','dest'].map(ref));
  console.log(label,'exact 400 complete, reverse empty, star',JSON.stringify(tuples(star)),'visits',visits.map(p=>p.visits).join('+'));
  await assert.rejects(ask({type:'page',scope:{}}),/ACCESS_DENIED/);
  await assert.rejects(ask({...graph('hub'),depth:4}),/INVALID_QUERY/);
  return results;
}
(async()=>{
  try {
    fixture();
    const snapshot=revision();
    console.log('Node',process.version,'Markdown revision',snapshot);
    const ipc=await electron(check);
    assert.equal(revision(),snapshot);
    const http=await browser(check);
    assert.equal(revision(),snapshot);
    assert.deepEqual(ipc,http);
    console.log('PASS',Object.values(ipc).flat().length,'pages/windows per host. Full parity except opaque next tokens. Forged scope and depth 4 denied. Markdown unchanged.');
  } finally {
    fs.rmSync(base,{recursive:true,force:true,maxRetries:3});
  }
})().catch(e=>{ console.error(e.stack?.slice(0,3500));process.exitCode=1; });
