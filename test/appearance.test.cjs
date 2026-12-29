const {test}=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../prototype/starters.js');
const Lore=require('../prototype/lore.js');

test('category node shapes inherit from the nearest override and survive Markdown',()=>{
  const w=create('Night train','story');
  w.groups.push({...w.groups[0],id:'staff',parent:'characters'}, {...w.groups[0],id:'drivers',parent:'staff'});
  w.groups[0].shape='square';
  w.objects[0].symbol='user';
  assert.equal(Lore.nodeShape(w,'drivers'),'square');
  w.groups[3].shape='diamond';
  const copy=Lore.unpack(Lore.pack(w));
  assert.deepEqual(copy,w);
  assert.equal(Lore.nodeShape(copy,'drivers'),'diamond');
  delete copy.groups[3].shape;
  assert.equal(Lore.nodeShape(copy,'drivers'),'square');
  assert.equal(Lore.nodeShape(copy,'items'),'circle');
  w.groups[3].shape='blob';
  assert.throws(()=>Lore.pack(w),/shape/i);
});

test('reject external image pointers, unknown symbols and unsafe project thumbnails',()=>{
  const w=create('Night train','story');
  const o=w.objects[0];
  o.symbol='user" onclick="bad';
  assert.throws(()=>Lore.pack(w),/symbol/i);
  delete o.symbol;
  o.image='https://example.org';
  assert.throws(()=>Lore.pack(w),/image/i);
  o.image='portrait';
  w.images=[{id:'portrait',name:'test',webp:btoa('<svg></svg>')}];
  assert.throws(()=>Lore.pack(w),/WebP/i);
});
