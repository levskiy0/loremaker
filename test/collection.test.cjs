const test = require('node:test');
const assert = require('node:assert/strict');
const Lore = require('../prototype/lore.js');
const Starters = require('../prototype/starters.js');
const {addRows,attrKey,available,discardRow,editCell,newField,parseRows,rowsFor} = require('../studio/editor/collectionModel.ts');

test('Spreadsheet paste preserves empty cells, Unicode, quoted tabs, quotes and line breaks',()=>{
  assert.deepEqual(parseRows('\uFEFF林\r\n\nAda\n'),[['林'],['Ada']]);
  assert.deepEqual(parseRows('Ada\t"One\t""two""\r\nthree"\t\r\n\tLin\tNew York'),
    [['Ada','One\t"two"\nthree',''],['','Lin','New York']]);
  assert.throws(()=>parseRows('Ada\n"unfinished'),/quoted/);
});

test('Related includes direct links in both directions and children only once',()=>{
  const p = Starters.create('Orders','database');
  p.links.push({from:'orders',to:'orders-id',verb:'key',weight:'1'},
    {from:'users',to:'orders',verb:'places',weight:'2'});
  const view = {source:'related',owner:'orders',group:''};
  const ids = patch=>rowsFor(p,{...view,...patch}).map(o=>o.id);
  assert.deepEqual(ids(),['users','orders-id','orders-user']);
  assert.deepEqual(ids({source:'children'}),['orders-id','orders-user']);
  assert.deepEqual(ids({source:'category',group:'columns'}),['users-id','orders-id','orders-user']);
});

test('Inherited definitions, defaults and sibling key reuse survive edits and round trips',()=>{
  const p = Starters.create('Team','story');
  p.groups.push({...p.groups[0],id:'staff',name:'Staff',parent:'characters'});
  const field = {...newField('characters','Years','integer'),min:'0',max:'7',initial:'2'};
  p.fields.push(field,{...field,group:'places',type:'текст',initial:'Unknown'});
  const columns = available(p,'staff');
  const view = {id:'team',owner:'depot',name:'Team',group:'staff',source:'children',columns};
  p.views = [view];
  const original = structuredClone(p);
  const years = columns.find(c=>c.key===attrKey(field));
  assert.equal(years.type,'decimal');
  const next = addRows(p,view,[['Kai','3,5']],['name',years.key]);
  assert.deepEqual(p,original);
  const person = next.objects.at(-1);
  assert.equal(person.parent,'depot');
  assert.equal(Lore.get(next,person,field),'3.5');
  const reset = editCell(next,person,years,'');
  assert.equal(Lore.get(reset,person,field),'2');
  assert.equal(Lore.get(next,person,field),'3.5');
  assert.throws(()=>editCell(next,next.objects.find(o=>o.id==='depot'),years,'4'),/category/);
  assert.throws(()=>editCell(next,person,years,'8'),/Maximum/);
  assert.deepEqual(Lore.unpack(Lore.pack(next)).views,p.views);
});

test('Rejecting any typed input leaves records, links, custom metadata and view definitions unchanged',()=>{
  const p = Starters.create('Roster','story');
  p.extra = {untouched:true};
  const types = ['integer','decimal','date','checkbox','reference'];
  p.fields = types.map(type=>newField('characters',type,type));
  p.values = [];
  const columns = [{key:'name',label:'Employee',type:'text'},
    ...p.fields.map((f,i)=>({key:attrKey(f),label:f.name,type:types[i]}))];
  const v = {id:'staff',name:'Team',owner:'depot',group:'characters',source:'related',columns};
  p.views = [v];
  const keys = columns.map(c=>c.key);
  const good = ['Drew','2','-0,75','2024-02-29','yes','Tess'];
  const original = structuredClone(p);
  for (const [i,bad] of ['', '1.5', 'not numeric', '2025-02-29', 'perhaps', 'Unknown'].entries()) {
    const row = good.slice();
    row[i]=bad;
    assert.throws(()=>addRows(p,v,[good,row],keys,true),/Row 3/);
    assert.deepEqual(p,original);
  }
  assert.throws(()=>addRows(p,v,[good],['name','name',...keys.slice(2)]),/only once/);
  const next = addRows(p,v,[good],keys);
  assert.deepEqual(next.values.map(v=>v.value),['2','-0.75','2024-02-29','да','tess']);
  assert.equal(next.links.at(-1).to,next.objects.at(-1).id);
  assert.deepEqual(next.extra,p.extra);
  assert.deepEqual(p,original);
  p.objects.push({...p.objects[0],id:'other-tess'});
  assert.throws(()=>addRows(p,v,[good],keys),/unique name/);
});

test('Batch references resolve later rows, earlier rows and existing IDs but reject ambiguity anywhere',()=>{
  const p = Starters.create('Staff','story');
  const ref = newField('characters','Manager','reference');
  p.fields.push(ref);
  const view = {source:'related',owner:'depot',group:'characters',columns:available(p,'characters')};
  const keys = [attrKey(ref),'name'];
  const next = addRows(p,view,[['Lin','Ada'],['Ada','Lin'],['tess','Kai']],keys);
  const [ada,lin,kai] = next.objects.slice(-3);
  assert.equal(Lore.get(next,ada,ref),lin.id);
  assert.equal(Lore.get(next,lin,ref),ada.id);
  assert.equal(Lore.get(next,kai,ref),'tess');
  Lore.validate(next);
  const before = structuredClone(p);
  for (const input of [
    [['','Lin'],['Lin','Ada'],['','Lin']],
    [['Tess','Ada'],['','Tess']],
  ]) {
    assert.throws(()=>addRows(p,view,input,keys),/unique name/);
    assert.deepEqual(p,before);
  }
});

test('Discard only a new row, preserving other edits and protecting rows referenced elsewhere',()=>{
  const p = Starters.create('Staff','story');
  const ref = newField('characters','Manager','reference');
  p.fields.push(ref);
  const columns = available(p,'characters');
  const view = {source:'related',owner:'depot',group:'characters',columns};
  const next = addRows(p,view,[['Lin','Tess'],['Ada','Lin']],['name',attrKey(ref)]);
  const [lin,ada] = next.objects.slice(-2);
  assert.throws(()=>discardRow(p,next,'tess'),/Only new rows/);
  assert.throws(()=>discardRow(p,next,lin.id),/Manager.*Ada/);
  const updated = editCell(next,ada,columns.find(c=>c.key===attrKey(ref)),'tess');
  const result = discardRow(p,updated,lin.id);
  assert.deepEqual(result.objects,[...p.objects,ada]);
  assert.deepEqual(result.values,[...p.values,{owner:ada.id,key:ref.key,value:'tess'}]);
  assert.deepEqual(result.links,[...p.links,{from:'depot',to:ada.id,verb:'related to',weight:'2'}]);
  assert.equal(next.objects.length,p.objects.length+2);
  Lore.validate(result);
});
