const test = require('node:test');
const assert = require('node:assert/strict');
const Lore = require('../prototype/lore.js');
const Starters = require('../prototype/starters.js');
const {addRows,attrKey,available,editCell,newField,parseRows,rowsFor} = require('../studio/editor/collectionModel.ts');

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
  const columns = [{key:'name',label:'Employee',type:'text'},
    ...p.fields.map((f,i)=>({key:attrKey(f),label:f.name,type:types[i]}))];
  const v = {id:'staff',name:'Team',owner:'depot',group:'characters',source:'related',columns};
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
