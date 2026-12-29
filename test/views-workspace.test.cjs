const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { identify, localSession, openSession } = require('../core/session.cjs');

const ref = (project, id = project) => ({ project, id });
const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
function fixture(t) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-workspace-'));
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const opened = [];
  t.after(async () => {
    await Promise.all(opened.map(s => s.close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const roots = {};
  const scope = { principal: 'human', roots, operations: ['read','preview','commit'], epoch: 1,
    allowedCategories: '*', allowedFields: '*', audiences: '*' };
  function write(project, data) {
    const file = path.join(roots[project], pathFor(data));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(data));
  }
  const seat = name => doc('entity', 'seat', { category: 'items', name, body: 'Private article', audience: 'team' });
  const refs = [ref('b', 'seat'), ref('b'), ref('c','seat')];
  for (const project of ['a','b','c']) {
    roots[project] = path.join(base, project);
    write(project, doc('project', project, { name: 'Project '+project, links: project === 'a' ? [ref('b')] : [] }));
    write(project, doc('category', 'items'));
    write(project, doc('relation', 'link', { source: 'entity', target: ['project', 'entity'] }));
    write(project, { ...seat('Seat '+project), relations: project === 'a' ?
      refs.map((target,i) => ({id: 'edge-'+i, type: 'link', weight: 1, target})) : [] });
  }
  return { base, roots, scope, write, opened, seat };
}

test('move, update, duplicate and revoke', async t => {
  const { base, roots, scope, write, opened, seat } = fixture(t);
  const registry = require('../core/workspace/registry.cjs').createRegistry();
  opened.push(registry);
  await registry.attach(roots.a, scope);
  const handle = await registry.attach(roots.b, scope);
  const source = await openSession(roots.a, scope);
  opened.push(source);
  await source.ready();
  const manifest = await source.query({ type: 'get', ref: ref('a') });
  const entity = await source.query({ type: 'get', ref: ref('a','seat') });
  const [toEntity, toProject, offline] = entity.header.relations.map(edge => edge.target);
  assert.equal((await registry.resolve(manifest.header.links[0], scope)).name, 'Project b');
  assert.equal((await registry.resolve(toProject, scope)).kind, 'project');
  const original = await registry.resolve(toEntity, scope);
  assert.equal(original.name, 'Seat b');
  assert.equal((await registry.resolve(offline, scope)).state, 'unavailable');
  write('b', seat('New target name'));
  const refreshed = await registry.resolve(toEntity, scope);
  assert.equal(refreshed.name,'New target name');
  const absoluteRoot = roots.b;
  const serializedView = JSON.stringify([handle, refreshed, manifest.header.links, toEntity]);
  assert.equal(serializedView.includes(absoluteRoot),false);
  assert.equal(serializedView.includes('revision'), false);
  roots.b = path.join(base,'moved');
  fs.renameSync(absoluteRoot, roots.b);
  assert.equal((await registry.resolve(toEntity, scope)).state, 'unavailable');
  await registry.relink('b', roots.b, scope);
  const moved = await registry.resolve(toEntity, scope);
  assert.equal(moved.ref.id,original.ref.id);
  assert.equal(moved.name,'New target name');
  const clone = path.join(base,'copy');
  fs.cpSync(roots.b, clone, { recursive: true });
  await registry.attach(clone, { ...scope, roots: { b: clone } });
  const duplicate = await registry.resolve(toEntity, scope);
  assert.equal(duplicate.state,'ambiguous');
  await assert.rejects(registry.relink('b', roots.c, scope), /IDENTITY_MISMATCH/);
  assert.equal((await registry.resolve(toEntity, scope)).state, 'ambiguous');
  await registry.relink('b', roots.b, scope);
  assert.equal((await registry.resolve(toEntity, scope)).name, 'New target name');
  scope.allowedDocuments = { a: '*', b: ['b'] };
  scope.epoch++;
  const denied = await registry.resolve(toEntity, scope);
  assert.deepEqual(denied,{state:'denied'});
  await registry.detach('b');
  const detached = await registry.resolve(toEntity, scope);
  assert.equal(detached.state,'unavailable');
});

test('remote scopes guard names, article, categories, audiences and in-flight reads', async t => {
  const { roots, scope, opened } = fixture(t);
  const session = await openSession(roots.a, () => scope);
  opened.push(session);
  await session.ready();
  await session.attach(roots.b);
  const query = { type: 'workspaceResolve', ref: ref('b','seat'), article: true };
  const resolve = async () => (await session.query(query)).resolved;
  assert.equal((await resolve()).body, 'Private article');
  scope.allowedFields = ['attributes.name','attributes.body','attributes.category'];
  const masked = await resolve();
  assert.deepEqual(masked, { state:'ready', kind:'entity', ref: ref('b','seat') });
  const page = await session.query({ type:'workspacePage', project:'b' });
  assert.deepEqual(page.items, [{ ref: ref('b','seat') }]);
  assert.equal((await session.query({ type:'workspacePage', project:'b', text:'Private' })).items.length, 0);
  scope.allowedFields = ['name'];
  assert.deepEqual(await resolve(), { ...masked, name: 'Seat b', projectName: 'Project b' });
  scope.audiences = ['other'];
  assert.deepEqual(await resolve(), { state: 'denied' });
  scope.audiences = '*';
  scope.allowedCategories = ['other'];
  assert.deepEqual(await resolve(), { state: 'denied' });
  scope.allowedCategories = '*';
  const pending = resolve();
  delete scope.roots.b;
  await assert.rejects(pending, /ACCESS_DENIED/);
  assert.deepEqual(await resolve(), { state: 'denied' });
  assert.deepEqual((await session.query({ type: 'workspace' })).items, []);
});

test('workspace preview stays confined to CLI-selected roots and never changes the primary root', async t => {
  const { roots, opened } = fixture(t);
  const { preview } = require('../core/preview.cjs');
  async function connect(workspace) {
    const server = await preview(roots.a, 0, undefined, { workspace });
    opened.push(server);
    const {origin,hash} = new URL(server.url);
    return query => fetch(origin + '/api/v2/query', {method:'POST', headers:{
      Authorization:'Bearer '+hash.slice(1), 'Content-Type':'application/json', Origin:origin
    },body:JSON.stringify(query)});
  }
  const remote = { type:'workspaceResolve', ref:ref('b','seat') };
  const plain = await connect();
  const granted = await connect([roots.b, roots.c]);
  for (const send of [plain, granted]) {
    await (async () => {
      for (let n=0; n<200; n++) {
        if ((await (await send({type:'manifest'})).json()).complete) return;
        await new Promise(resolve=>setTimeout(resolve,30));
      }
      assert.fail('Index unavailable');
    })();
    assert.equal((await send({...remote,root:roots.b})).status,403);
    assert.equal((await send({type:'workspaceAttach',root:roots.b})).status,403);
    assert.equal((await send({...remote,ref:{...remote.ref,path:roots.b}})).status,400);
  }
  const query = async (payload, send=granted) => (await send(payload)).json();
  assert.equal((await query(remote,plain)).resolved.state,'unavailable');
  for(const project of ['b','c','b']){
    const response = await query({...remote,ref:ref(project,'seat')});
    assert.equal(response.resolved.name,'Seat '+project);
    assert.equal(JSON.stringify(response).includes(roots[project]),false);
  }
  assert.deepEqual((await query({...remote,ref:ref('b','items')})).resolved,{state:'unavailable',reason:'unsupported'});
  assert.equal((await query({type:'get',ref:ref('b','seat')})).error,'ACCESS_DENIED');
  assert.equal((await query({type:'manifest'})).project,'a');
  assert.equal((await query({type:'get',ref:ref('a','seat')})).item.name,'Seat a');
  await query({type:'workspaceDetach',project:'b'});
  assert.equal((await query(remote)).resolved.state,'unavailable');
  assert.equal((await query({...remote,ref:ref('c','seat')})).resolved.name,'Seat c');
});

test('a folder replacement never inherits a workspace attachment and detach retires in-flight reads', async t => {
  const { roots, base, opened } = fixture(t);
  const source = await localSession(await identify(roots.a));
  opened.push(source);
  await source.ready();
  await source.attach(roots.b);
  const query = {type:'workspaceResolve',ref:ref('b','seat')};
  const pending = source.query(query);
  await source.query({type:'workspaceDetach',project:'b'});
  assert.equal((await pending).resolved.state,'unavailable');
  await source.attach(roots.b);
  const old = path.join(base,'old');
  fs.renameSync(roots.b,old);
  fs.cpSync(old, roots.b,{recursive:true});
  assert.equal((await source.query(query)).resolved.state,'unavailable');
  await source.attach(roots.b,'b');
  assert.equal((await source.query(query)).resolved.name,'Seat b');
});

test('CLI workspace grants are repeatable, scoped and absent from the launch URL', async t => {
  const { roots } = fixture(t);
  const { spawn } = require('node:child_process');
  const { once } = require('node:events');
  const proc = spawn(process.execPath, ['bin/lore.cjs','preview',roots.a,'--workspace',roots.b,
    '--workspace',roots.c,'--no-open','--json'], {stdio:['ignore','pipe','pipe']});
  const ended = once(proc,'exit');
  t.after(async () => { if (proc.exitCode === null) proc.kill(); await ended; });
  const data = await Promise.race([once(proc.stdout,'data'), ended.then(()=>[])]);
  assert.ok(data[0], 'CLI must start a workspace preview');
  assert.equal(String(data[0]).includes(roots.b),false);
  const {urlFile} = JSON.parse(data[0]);
  const {origin,hash} = new URL(fs.readFileSync(urlFile,'utf8').trim());
  const query = body => fetch(origin + '/api/v2/query', {method:'POST', headers:{
    Authorization:'Bearer '+hash.slice(1), 'Content-Type':'application/json', Origin:origin
  },body:JSON.stringify(body)}).then(response=>response.json());
  for (let n=0; n<200 && !(await query({type:'manifest'})).complete; n++)
    await new Promise(resolve=>setTimeout(resolve,30));
  const result = await query({type:'workspace'});
  assert.deepEqual(result.items.map(item=>item.ref.project),['b','c']);
  assert.equal(JSON.stringify(result).includes(roots.c),false);
});

test('workspace labels preserve colliding IDs and page order, and remote picks obey the target constraint', async t => {
  const { roots, opened } = fixture(t);
  const source = await localSession(await identify(roots.a),undefined,{workspace:[roots.b,roots.c]});
  opened.push(source);
  await source.ready();
  const refs = [ref('b','seat'),ref('c','seat'),ref('b'),ref('c','seat'),ref('b','seat')];
  const page = await source.query({ type: 'workspaceLabels', refs });
  assert.deepEqual(page.items.map(i=>i.name), ['Seat b','Seat c','Project b','Seat c','Seat b']);
  await assert.rejects(source.query({ type:'workspaceLabels', refs:Array(51).fill(refs[0]) }),/INVALID_QUERY/);
  const pick = targets => source.query({type:'workspacePage',project:'b',targets});
  assert.deepEqual((await pick(['items'])).items,[{ref:ref('b','seat'),name:'Seat b'}]);
  assert.deepEqual((await pick(['other'])).items,[]);
});

test('target constraints precede paging and ranking even after a full page of unrelated entities', async t => {
  const {roots,write,opened,scope}=fixture(t);
  write('b',doc('category','columns'));
  write('b',doc('category','children',{parent:'columns'}));
  for(let i=0;i<55;i++) write('b',doc('entity','a-'+i,{category:'items',name:'Common'}));
  write('b',doc('entity','z',{category:'children',name:'Common'}));
  const source=await openSession(roots.a,scope,{workspace:[roots.b]});
  opened.push(source);
  await source.ready();
  for (const text of ['', 'Common']) {
    const page=await source.query({type:'workspacePage',project:'b',targets:['project','columns'],text,limit:2});
    assert.deepEqual(page.items,[{ref:ref('b','z'),name:'Common'}]);
    assert.equal(page.next,null);
  }
  scope.allowedFields=['attributes.category','name'];
  assert.deepEqual((await source.query({type:'workspacePage',project:'b',targets:['columns']})).items,[]);
});

test('project names in linked labels and articles require a separate manifest grant', async t => {
  const { roots, opened, scope } = fixture(t);
  const session = await openSession(roots.a,scope,{workspace:[roots.b]});
  opened.push(session);
  await session.ready();
  const labels = async ()=>(await session.query({type:'workspaceLabels',refs:[ref('b','seat')]})).items[0];
  const article = async ()=>(await session.query({type:'workspaceResolve',ref:ref('b','seat'),article:true})).resolved;
  assert.equal((await labels()).projectName,'Project b');
  assert.equal((await article()).projectName,'Project b');
  scope.allowedDocuments={a:'*',b:['seat']};
  assert.equal((await labels()).name,'Seat b');
  assert.equal((await labels()).projectName,undefined);
  assert.equal((await article()).projectName,undefined);
  scope.allowedDocuments.b=['b'];
  assert.deepEqual(await labels(),{state:'denied'});
  assert.deepEqual(await article(),{state:'denied'});
});

test('workspace callers cannot replay an older grant or borrow another session’s local registry', async t => {
  const { roots, opened, scope } = fixture(t);
  const registry=require('../core/workspace/registry.cjs').createRegistry();
  opened.push(registry);
  await registry.attach(roots.b,scope);
  const previous=structuredClone(scope);
  scope.epoch++;
  assert.deepEqual(await registry.resolve(ref('b','seat'),previous),{state:'denied'});
  assert.deepEqual(await registry.resolve(ref('b','seat'),null),{state:'denied'});
  const local=await localSession(await identify(roots.a),undefined,{workspace:[roots.b]});
  opened.push(local);
  const reader={...scope,operations:['read'],roots:{a:roots.a}};
  await assert.rejects(async()=>{
    const other=await openSession(roots.a,reader,{registry:local.registry});
    opened.push(other);
    await other.query({type:'workspaceResolve',ref:ref('b')});
  },/ACCESS_DENIED/);
});

test('detachment in another view invalidates an idle workspace without opening its database', async t => {
  const { roots, opened } = fixture(t);
  const info = await identify(roots.a);
  const desktop = await localSession(info,undefined,{workspace:[roots.b]});
  opened.push(desktop);
  await desktop.ready();
  const preview = await localSession(info,undefined,{registry:desktop.registry});
  opened.push(preview);
  const events = [];
  desktop.subscribe(delta => events.push(delta));
  const read = {type:'workspaceResolve',ref:ref('b','seat'),article:true};
  assert.equal((await desktop.query(read)).resolved.name,'Seat b');
  t.mock.timers.enable({apis:['setTimeout']});
  try {
    await desktop.query({type:'page'});
    t.mock.timers.tick(60000);
  } finally { t.mock.timers.reset(); }
  await preview.ready();
  await preview.query({type:'workspaceDetach',project:'b'});
  assert.ok(events.some(event=>event.workspaceChanged));
  assert.equal((await desktop.query(read)).resolved.state,'unavailable');
});

test('a remote reference remains navigable while malformed typed values still need review', async t => {
  const {roots,write,seat,opened,scope} = fixture(t);
  write('a',doc('category','items',{attributes:[
    {key:'upstream',name:'Upstream',type:'reference'},
    {key:'broken',name:'Broken',type:'reference'}
  ]}));
  write('a',{...seat('Source'),attributes:{upstream:ref('b','seat'),broken:'seat'}});
  const source = await openSession(roots.a,scope,{workspace:[roots.b]});
  opened.push(source);
  await source.ready();
  const query = {type:'editFields',owner:'items',ids:['seat']};
  const result = await source.query(query);
  assert.deepEqual(result.items[0].values.seat,{explicit:true,origin:'items',state:'unresolved',value:ref('b','seat')});
  assert.deepEqual(result.items[1].values.seat,{explicit:true,origin:'items',state:'needs_review',raw:'seat'});
  scope.allowedFields=['upstream'];
  await assert.rejects(source.query(query),/ACCESS_DENIED/);
});

test('article, picker and ranked continuations survive remote rotation and reject mismatched contexts',async t=>{
  const {roots,write,seat,scope,opened} = fixture(t);
  write('b',{...seat('Seat b'),body:'x '.repeat(36000)+'Ending'});
  write('b',doc('entity','z',{category:'items',name:'Seat z'}));
  const source = await openSession(roots.a,scope,{workspace:[roots.b,roots.c]});
  opened.push(source);
  await source.ready();
  const article={type:'workspaceResolve',ref:ref('b','seat'),article:true};
  const picker={type:'workspacePage',project:'b',limit:1};
  const search={...picker,text:'Seat'};
  const first = await source.query(picker);
  const ranked = await source.query(search);
  const part = await source.query(article);
  assert.ok(first.next && ranked.next && part.next);
  assert.equal(first.relay,undefined);
  await assert.rejects(source.query({...picker,relay:{previous:{}}}),/INVALID_QUERY/);
  const elsewhere = await source.query({type:'workspaceResolve',ref:ref('c','seat')});
  assert.equal(elsewhere.resolved.name,'Seat c');
  const rows=await source.query({...picker,cursor:first.next});
  assert.deepEqual(rows.items,[{ref:ref('b','z'),name:'Seat z'}]);
  assert.equal(rows.next,null);
  const last = await source.query({...search,cursor:ranked.next});
  assert.deepEqual(new Set([ranked.items[0].ref.id,last.items[0].ref.id]),new Set(['seat','z']));
  const next = await source.query({...article,cursor:part.next});
  assert.equal(part.resolved.body+next.resolved.body,'x '.repeat(36000)+'Ending');
  const expired = async q => assert.rejects(source.query(q),/CURSOR_EXPIRED/);
  await expired({...article,cursor:first.next});
  await expired({...picker,cursor:ranked.next});
  await expired({...picker,cursor:first.next,project:'c'});
  scope.epoch++;
  await expired({...picker,cursor:first.next});
  const beforeRestriction=await source.query(picker);
  scope.allowedFields=['name'];
  await expired({...picker,cursor:beforeRestriction.next});
  scope.allowedFields='*';
  await expired({...picker,cursor:beforeRestriction.next});
  const renewed=await source.query(picker);
  await source.attach(roots.b,'b');
  await expired({...picker,cursor:renewed.next});
  const current = await source.query(article);
  write('b',seat('Renamed'));
  await expired({...article,cursor:current.next});
  const before = await source.query(picker);
  await source.query({type:'workspaceDetach',project:'b'});
  await source.attach(roots.b);
  await expired({...picker,cursor:before.next});
});

test('revocation hides ambiguous projects without selecting either clone',async t=>{
  const {roots,scope,base,opened}=fixture(t);
  const registry=require('../core/workspace/registry.cjs').createRegistry();
  opened.push(registry);
  await registry.attach(roots.b,scope);
  const clone=path.join(base,'clone');
  fs.cpSync(roots.b,clone,{recursive:true});
  await registry.attach(clone,{...scope,roots:{b:clone}});
  assert.equal(registry.list().items[0].state,'ambiguous');
  assert.equal((await registry.resolve(ref('b','seat'),scope)).state,'ambiguous');
  scope.allowedDocuments={b:['b']};
  assert.deepEqual(await registry.resolve(ref('b','seat'),scope),{state:'denied'});
  delete scope.allowedDocuments;
  delete scope.roots.b;
  scope.epoch++;
  assert.deepEqual(registry.list().items,[]);
  assert.deepEqual(await registry.resolve(ref('b','seat'),scope),{state:'denied'});
});

test('workspace totals count all authorized attachments on every page',async t=>{
  const {roots,scope,opened}=fixture(t);
  const source=await openSession(roots.a,scope,{workspace:[roots.b,roots.c]});
  opened.push(source);
  await source.ready();
  const first=await source.query({type:'workspace',limit:1});
  const last=await source.query({type:'workspace',limit:1,cursor:first.next});
  assert.equal(first.total,2);
  assert.equal(last.total,2);
  assert.deepEqual(last.items.map(item=>item.ref.project),['c']);
});

test('same-epoch host revocation observed while reading C retires only B continuations', async t => {
  const { roots, scope, opened, write } = fixture(t);
  for (const project of ['b','c']) {
    write(project,doc('entity','z',{category:'items',name:'Last '+project}));
  }
  const source = await openSession(roots.a,()=>scope,{workspace:[roots.b,roots.c]});
  opened.push(source);
  await source.ready();
  const page = (project,cursor) => source.query({type:'workspacePage',project,limit:1,cursor});
  const b = await page('b');
  const c = await page('c');
  assert.ok(b.next && c.next);
  const folder = roots.b;
  delete roots.b;
  assert.equal((await page('c',c.next)).items[0].name,'Last c');
  roots.b = folder;
  await assert.rejects(page('b',b.next),/CURSOR_EXPIRED/);
  assert.equal((await page('c',c.next)).items[0].name,'Last c');
  const restored = await page('b');
  assert.equal(restored.items[0].name,'Seat b');
  scope.allowedDocuments = { a:'*', b:[], c:'*' };
  assert.equal((await page('c',c.next)).items[0].name,'Last c');
  delete scope.allowedDocuments;
  await assert.rejects(page('b',restored.next),/CURSOR_EXPIRED/);
  assert.equal((await page('c',c.next)).items[0].name,'Last c');
});
