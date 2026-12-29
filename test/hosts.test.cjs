const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
const {readProject,writeProject,snapshot}=require('../core/project.cjs');
const {preview}=require('../core/preview.cjs');
const Lore=require('../prototype/lore.js');
const example=path.resolve(__dirname,'../examples/sea-of-glass');
async function copy(t,empty=false){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'lore-host-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  if(!empty)await fs.cp(example,dir,{recursive:true});
  return dir;
}
function payload(data){
  return {revision:data.revision,files:[...Lore.pack(data.model)]};
}
test('Desktop storage creates an independent project, rejects stale writes and preserves notes',async t=>{
  const root=await copy(t,true);
  const w=await writeProject(root,payload(await readProject(example)),true);
  await fs.writeFile(path.join(root,'notes.md'),'# Private note');
  await fs.writeFile(path.join(root,'categories/items/notes.md'),'# Another note');
  const stale=snapshot(w);
  w.model.objects[0].name='New title';
  const saved=await writeProject(root,payload(w));
  assert.equal(saved.model.objects[0].name,'New title');
  await assert.rejects(writeProject(root,stale),{code:'PROJECT_CONFLICT',message:/изменён/});
  assert.equal(await fs.readFile(path.join(root,'categories/items/notes.md'),'utf8'),'# Another note');
  assert.equal(await fs.readFile(path.join(root,'notes.md'),'utf8'),'# Private note');
  await assert.rejects(writeProject(root,payload(saved),true),/пустую/);
});
test('Moves require the old path, paths outside the project and symlinks are refused',async t=>{
  const root=await copy(t),w=await readProject(root);
  const item=Lore.byId(w.model.objects,'saber'),old=Lore.objectPath(w.model,item);
  item.group='items';
  await assert.rejects(writeProject(root,payload(w)),/перенос/);
  const moved=await writeProject(root,{...payload(w),moves:[old]});
  assert(!moved.files.has(old));
  const req=payload(moved);req.files.push(['../outside.md','notes']);
  await assert.rejects(writeProject(root,req),/пути/);
  const outside=await copy(t,true);
  await fs.symlink(outside,path.join(root,'categories/shortcut'),'junction');
  await assert.rejects(readProject(root),/ссылк/);
});
test('Deleting a column needs its own confirmation and cannot remove other objects',async t=>{
  const root=await copy(t,true);
  const sample=require('../prototype/starters.js').create('Orders','database');
  const initial=await writeProject(root,{files:[...Lore.pack(sample)]},true);
  const remove=id=>{
    const column=Lore.byId(initial.model.objects,id);
    const key=Lore.objectPath(initial.model,column);
    initial.model.objects=initial.model.objects.filter(item=>item!==column);
    initial.model.links=initial.model.links.filter(edge=>edge.from!==id&&edge.to!==id);
    initial.model.values=initial.model.values.filter(value=>value.owner!==id);
    return key;
  };
  const column=remove('orders-user');
  await assert.rejects(writeProject(root,{...payload(initial),moves:[column]}));
  await assert.rejects(writeProject(root,{...payload(initial),columnDeletes:['wrong.md']}));
  const request={...payload(initial),columnDeletes:[column]};
  const pk=remove('orders-id'),table=remove('orders');
  await assert.rejects(writeProject(root,{...payload(initial),columnDeletes:[column,pk,table]}));
  const saved=await writeProject(root,request);
  assert(!saved.files.has(column));
  assert(saved.files.has(pk)&&saved.files.has(table));
  await assert.rejects(writeProject(root,request),{code:'PROJECT_CONFLICT'});
});
test('Preview authenticates reads and writes, forbids cross-origin save and shares disk revisions',async t=>{
  const root=await copy(t);
  const app=await preview(root);
  t.after(()=>app.close());
  const {origin,hash}=new URL(app.url);
  const endpoint=origin+'/api/project';
  const headers={Authorization:'Bearer '+hash.slice(1),Origin:origin,'Content-Type':'application/json'};
  assert.equal((await fetch(endpoint)).status,403);
  assert.equal((await fetch(origin+'/project.md',{headers})).status,404);
  for(const asset of ['/studio/','/studio/host.js','/studio/vendor/force.min.js','/brand/LORE.png','/sketches/atlas.png']){
    assert.equal((await fetch(origin+asset)).status,200,asset);
  }
  const data=await (await fetch(endpoint,{headers})).json();
  const w=Lore.unpack(new Map(data.files));
  w.objects[0].tags='browser';
  const body=JSON.stringify({...data,files:[...Lore.pack(w)]});
  assert.equal((await fetch(endpoint,{method:'POST',headers:{...headers,Origin:'https://example.org'},body})).status,403);
  assert.equal((await fetch(endpoint,{method:'POST',headers,body})).status,200);
  assert.equal((await readProject(root)).model.objects[0].tags,'browser');
  assert.equal((await fetch(endpoint,{method:'POST',headers,body})).status,409);
});
test('A real stdio MCP client reads all seven tools and sees edits without restarting',async t=>{
  const root=await copy(t);
  const executable=process.env.LORE_TEST_ELECTRON;
  const cli=executable?path.resolve(path.dirname(executable),'../Resources/app/bin/lore.cjs'):path.resolve(__dirname,'../bin/lore.cjs');
  const client=new Client({name:'integration',version:'1.0.0'});
  const transport=new StdioClientTransport({command:executable||process.execPath,args:[cli,'mcp',root],
    env:executable?{ELECTRON_RUN_AS_NODE:'1'}:{}});
  await client.connect(transport);
  t.after(()=>client.close());
  const {tools}=await client.listTools();
  assert.equal(tools.length,7);
  assert.ok(tools.every(t=>t.annotations.readOnlyHint));
  const call=async(name,args={})=>{
    const data=await client.callTool({name,arguments:args});
    assert(!data.isError,JSON.stringify(data.content).slice(0,200));
    return data.structuredContent;
  };
  assert.equal((await call('project.describe')).objects,72);
  assert.equal((await call('objects.search',{category:'items',tag:'#оружие'})).objects[0].id,'saber');
  const saber=await call('objects.get',{id:'saber'});
  assert.equal(saber.attributes.find(a=>a.key==='whisper').value,'да');
  assert.equal(saber.attributes.find(a=>a.key==='mass').definitionFile,'categories/items/category.md');
  assert.ok((await call('graph.neighbors',{id:'key',direction:'in'})).nodes.some(n=>n.id==='mara'));
  assert.deepEqual((await call('graph.impact',{id:'key'})).questIds,['stamp','signal']);
  assert.equal((await call('quests.get',{id:'signal'})).quest.level,'3');
  const w=await readProject(root);
  w.model.objects[0].name='Правка через приложение';
  await writeProject(root,payload(w));
  assert.equal((await call('objects.get',{id:'key'})).name,'Правка через приложение');
  assert.equal((await call('project.validate')).documents,88);
  await fs.writeFile(path.join(root,'project.md'),'Wrong type');
  assert.equal((await client.callTool({name:'project.validate',arguments:{}})).isError,true);
});
