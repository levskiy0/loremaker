const {test}=require('node:test');
const assert=require('node:assert/strict');
const Lore=require('../prototype/lore.js');
const Starters=require('../prototype/starters.js');
const {editors}=require('../studio/editor/collectionModel.ts');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {importV1}=require('../core/v2/import.cjs');
const {parseDoc}=require('../core/v2/document.cjs');

function project(){
  const project=Starters.create('Tables','database');
  project.views=[
    {id:'types',owner:'orders',source:'children',group:'columns',name:'My | columns',
      columns:[{key:'name',type:'text',label:'Field'},{key:'attr:columns/sqlType',label:'SQL <type>',type:'text'}]},
    {id:'list',owner:'',source:'category',group:'columns',name:'All columns',
      columns:[{key:'name',type:'text',label:'Column'},{key:'attr:columns/nullable',type:'checkbox',label:'Optional'}]}
  ];
  return project;
}

test('Named table views and ordered columns reuse the same records in Markdown',()=>{
  const p=project();
  const old=Lore.pack(Starters.create('Tables','database'));
  const files=Lore.pack(p);
  assert.match(files.get('project.md'),/## Table views/);
  assert.deepEqual(Lore.unpack(files),p);
  assert.deepEqual([...files].filter(([key,raw])=>old.get(key)!==raw).map(([key])=>key),['project.md']);
  assert.equal(old.get('project.md'),'<!-- LORE 1 · project -->\n# Tables\n');
});

test('A schema edit updates only incompatible view editors, including inherited fields',()=>{
  const model=project();
  for(const type of Lore.types)for(const cost of ['','1']){
    assert.deepEqual(Lore.editors({type,cost}),editors({type,cost}));
  }
  model.groups.push({...model.groups[1],parent:'columns',id:'more',name:'Extra columns'});
  model.views[1].group='more';
  const f=model.fields.find(f=>f.key==='nullable');
  f.type='текст';
  assert.throws(()=>Lore.pack(model),/Optional/);
  Lore.syncViewEditors(model,f);
  const column=model.views[1].columns[1];
  assert.equal(column.type,'text');
  column.type='date';
  Lore.syncViewEditors(model,f);
  assert.equal(column.type,'date');
  assert.deepEqual(Lore.unpack(Lore.pack(model)).views,model.views);
});

test('Copying a v1 project to v2 retains table definitions and reports the original bindings',async t=>{
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'lore-table-'));
  const prev=process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR=path.join(root,'state');
  t.after(()=>{
    if(prev===undefined)delete process.env.LORE_STATE_DIR;else process.env.LORE_STATE_DIR=prev;
    fs.rmSync(root,{recursive:true,force:true});
  });
  const p=project(),source=path.join(root,'v1'),dest=path.join(root,'v2');
  for(const [key,raw] of Lore.pack(p)){
    const target=path.join(source,key);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,raw);
  }
  const {warnings}=await importV1(source,dest);
  assert.match(warnings.join(' '),/Table view settings/);
  const doc=parseDoc('project.md',fs.readFileSync(path.join(dest,'project.md')));
  assert.deepEqual(doc.legacy.tableViews,p.views);
});

test('Dangling or ambiguous view bindings are rejected before saving',()=>{
  for(const change of [v=>v.owner='unknown',v=>v.source='dynamic',v=>v.columns[1].key='attr:tables/sqlType',
    v=>v.columns[1].type='script',v=>v.columns[1].type='checkbox',v=>v.columns[0].type='integer',
    v=>v.columns.push(v.columns[0]),v=>v.id='list']){
    const p=project();
    change(p.views[0]);
    assert.throws(()=>Lore.pack(p),/view|column/i);
  }
  const files=Lore.pack(project());
  files.set('project.md',files.get('project.md').replace('| types | name |','| orphan | name |'));
  assert.throws(()=>Lore.unpack(files),/view/i);
});
