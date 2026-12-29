const {test}=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../prototype/starters.js');
const Lore=require('../prototype/lore.js');
const {rowsFor,editCell}=require('../studio/editor/collectionModel.ts');

test('Story gives each character a distinct profile after reopening Markdown',()=>{
  const p=Lore.unpack(Lore.pack(create('Night train','story')));
  const people=p.objects.filter(o=>o.group==='characters');
  assert.deepEqual(people.map(o=>o.id),['tess','ori']);
  for(const name of ['Role','Date of birth','Charisma','Perception','Motivation','Secret']){
    const field=Lore.fields(p,'characters').find(f=>f.name===name);
    assert.ok(field,name);
    const values=people.map(o=>Lore.get(p,o,field));
    assert.ok(values.every(value=>value.trim()),name);
    assert.notEqual(values[0],values[1],name);
    for(const value of values){
      if(name==='Date of birth')assert.equal(new Date(value).toISOString().slice(0,10),value);
      if(name==='Charisma'||name==='Perception')assert.ok(Number.isInteger(+value)&&+value>=1&&+value<=10);
    }
  }
  for(const group of ['places','items'])assert.deepEqual(Lore.fields(p,group),[]);
});

test('Cast edits character attributes without replacing the default table or entity views',()=>{
  const p=create('Night train','story');
  const cast=p.views?.find(v=>v.name==='Cast');
  assert.ok(cast);
  assert.ok(p.views.every(v=>!v.owner));
  assert.deepEqual(rowsFor(p,p.views[0]),p.objects);
  const rows=rowsFor(p,cast);
  assert.deepEqual(rows.map(o=>o.id),['tess','ori']);
  const date=cast.columns.find(c=>c.label==='Date of birth');
  const charisma=cast.columns.find(c=>c.label==='Charisma');
  assert.throws(()=>editCell(p,rows[0],date,'1900-02-29'),/valid date/);
  assert.throws(()=>editCell(p,rows[1],charisma,'5.5'),/whole number/);
  const edited=editCell(editCell(p,rows[0],date,'1904-02-29'),rows[1],charisma,'7');
  const copy=Lore.unpack(Lore.pack(edited));
  assert.equal(Lore.get(copy,rows[0],{key:'dateOfBirth'}),'1904-02-29');
  assert.equal(Lore.get(copy,rows[1],{key:'charisma'}),'7');
});
