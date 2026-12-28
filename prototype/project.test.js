const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const Lore=require('./lore');
const ProjectFS=require('./folder');
const example=require('./world');
const trial=require('./game');

// Тот же контракт дескрипторов, что и у браузера, поверх временной папки Node.
function directory(root){
  function file(name){
    const target=path.join(root,name);
    return {name,kind:'file',
      getFile:async()=>new File([await fs.readFile(target)],name),
      createWritable:async()=>({
        write:text=>fs.writeFile(target,text),
        close:async()=>{},abort:async()=>{}
      })
    };
  }
  async function get(name,{create}={},folder=false){
    const target=path.join(root,name);
    if(create&&folder)await fs.mkdir(target,{recursive:true});
    if(!create){
      try{await fs.access(target)}catch{throw new DOMException(name,'NotFoundError')}
    }
    return folder?directory(target):file(name);
  }
  return {
    name:path.basename(root),kind:'directory',
    getDirectoryHandle:(name,opts)=>get(name,opts,true),getFileHandle:get,
    removeEntry:name=>fs.unlink(path.join(root,name)),
    async *values(){
      for(const d of await fs.readdir(root,{withFileTypes:true})){
        if(d.isFile())yield file(d.name);
        if(d.isDirectory())yield directory(path.join(root,d.name));
      }
    }
  };
}
async function temp(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'lore-project-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return root;
}
const key='categories/items/objects/key.md',saber='categories/items/swords/objects/saber.md';
test('Демо на диске и версия для автономного открытия совпадают',async()=>{
  const read=await ProjectFS.read(directory(path.join(__dirname,'../examples/sea-of-glass')));
  assert.equal(read.size,88);
  const world=Lore.unpack(new Map([...read].reverse()));
  assert.equal(world.links.length,255);assert.equal(world.objects.length,72);
  assert.deepEqual(Lore.pack(world),read);
  assert.deepEqual(Lore.pack(example()),read);
});
test('Новую папку можно сохранить, открыть, изменить одно поле и перечитать',async t=>{
  const root=await temp(t),dir=directory(root);
  const files=Lore.pack(example());
  await ProjectFS.save(dir,new Map(),new Map(),files);
  const notes=path.join(root,'categories/items/notes.md');
  await fs.writeFile(notes,'# Личная заметка');
  const raw=await ProjectFS.read(dir),w=Lore.unpack(raw);
  w.values.find(v=>v.owner==='key'&&v.key==='mass').value='197.5';
  const next=Lore.pack(w);
  assert.deepEqual(ProjectFS.plan(raw,next),{write:[key],remove:[]});
  await ProjectFS.save(dir,raw,raw,next);
  const reopened=Lore.unpack(await ProjectFS.read(dir));
  assert.equal(reopened.values.find(v=>v.owner==='key'&&v.key==='mass').value,'197.5');
  assert.equal(await fs.readFile(notes,'utf8'),'# Личная заметка');
});
test('Изменения на диске блокируют запись до первой правки',async t=>{
  const root=await temp(t),dir=directory(root),base=Lore.pack(example());
  await ProjectFS.save(dir,new Map(),new Map(),base);
  await fs.appendFile(path.join(root,saber),'\n');
  const changed=example();changed.title='Другая версия';
  await assert.rejects(()=>ProjectFS.save(dir,base,base,Lore.pack(changed)),/изменён/);
  assert.equal(await fs.readFile(path.join(root,'project.md'),'utf8'),base.get('project.md'));
  assert.equal(await fs.readFile(path.join(root,saber),'utf8'),base.get(saber)+'\n');
});
test('Перемещение объекта сохраняет его ID, значения и входящие связи',async t=>{
  const root=await temp(t),dir=directory(root),base=Lore.pack(example());
  await ProjectFS.save(dir,new Map(),new Map(),base);
  const w=Lore.unpack(base);Lore.byId(w.objects,'saber').group='items';
  const next=Lore.pack(w);
  assert.deepEqual(ProjectFS.plan(base,next),{write:['categories/items/objects/saber.md'],remove:[saber]});
  await ProjectFS.save(dir,base,base,next);
  assert.deepEqual(await ProjectFS.read(dir),next);
});
test('У мечей есть масса и свой флаг. У ключа флага нет. У персонажей свои поля',()=>{
  const w=example(),f=Lore.fields(w,'swords').find(a=>a.key==='whisper');
  assert.equal(Lore.get(w,Lore.byId(w.objects,'saber'),f),'да');
  assert.ok(Lore.fields(w,'swords').some(f=>f.key==='mass'));
  assert.ok(!Lore.fields(w,'items').some(f=>f.key==='whisper'));
  assert.ok(!Lore.fields(w,'people').some(f=>f.key==='mass'));
  w.values.push({owner:'key',key:'whisper',value:'нет'});
  assert.throws(()=>Lore.pack(w),/key\/whisper/);
});
test('Текст, Markdown, кавычки, переносы, вертикальные черты, ноль и теги',()=>{
  const w=example(),o=w.objects[0];
  o.name='Новый ключ | #42';o.description='Текст\n\n## Заголовок\n\\## Тест\n<&> <br>';
  w.values[0].value='0';w.links[0].verb='идёт | плывёт\\тест';
  const back=Lore.unpack(Lore.pack(w));
  assert.deepEqual(back.objects[0],o);assert.equal(back.values[0].value,'0');
  assert.ok(back.links.some(l=>l.verb===w.links[0].verb));
  assert.deepEqual(Lore.tags('тест, #другое, тест'),['тест','другое']);
});
test('Ручная правка Markdown и повреждённые входные данные',()=>{
  const f=Lore.pack(example());
  f.set(key,f.get(key).replace('Ключ отлива','Другой ключ').replaceAll('\n','\r\n'));
  assert.equal(Lore.unpack(f).objects[0].name,'Другой ключ');
  f.delete(key);assert.throws(()=>Lore.unpack(f),/key/);
  const w=example();w.groups[1].parent='swords';assert.throws(()=>Lore.pack(w),/Цикл/);
  assert.throws(()=>Lore.unpack(new Map()),/project.md/);
});
test('Для второго задания нужны оба условия, награда выдаётся один раз',()=>{
  for(const done of [false,true])for(const level of [2,3,4]){
    const w=example(),r=trial(w),[first,second]=w.quests;r.t.level=level;
    if(done){assert.ok(r.finish(first));assert.ok(!r.finish(first));assert.equal(r.t.coins,30)}
    assert.equal(r.needs(second).length,(done?0:1)+(level<3?1:0));
    assert.equal(r.finish(second),done&&level>=3);
    assert.ok(!r.finish(second));
  }
});
test('Прокачка открывает ответы и не меняет исходный объект',()=>{
  const w=example(),original=Lore.pack(w),r=trial(w);
  const ability=w.fields.find(f=>f.key==='hearing'),perk=w.fields.find(f=>f.key==='echo');
  const answer=w.choices.find(c=>c.key==='hearing');
  assert.ok(!r.train(perk));assert.ok(!r.allows(answer));
  assert.ok(r.train(ability));assert.ok(!r.train(ability));assert.ok(r.allows(answer));
  assert.ok(r.train(perk));assert.equal(r.t.points,1);
  assert.deepEqual(Lore.pack(w),original);
});
test('Ошибочные требования, чужой этап и зацикленные квесты',()=>{
  const w=example();w.quests[0].prev='signal';assert.throws(()=>Lore.pack(w),/Цикл/);
  w.quests[0].prev='';w.choices[0].to='listen';assert.throws(()=>Lore.pack(w),/переход/);
  w.choices[0].to='mark';w.choices[3].min='8';assert.throws(()=>Lore.pack(w),/условие/);
});
test('Схема согласования открывается без игровых разделов',async()=>{
  const files=await ProjectFS.read(directory(path.join(__dirname,'../examples/approval')));
  const w=Lore.unpack(files);
  assert.equal(w.games.length,0);assert.equal(w.links.length,6);
  assert.equal(w.objects.find(o=>o.tags==='предложение').id,'check');
  assert.deepEqual(Lore.pack(w),files);
});
test('Открытие копии папки пропускает скрытые и чужие документы',async()=>{
  const files=Lore.pack(example());
  const list=[...files].map(([name,data])=>[name,new File([data],name)]);
  list.push(['categories/items/note.md',new File(['# Заметка'],'note.md')]);
  list.push(['categories/.draft/other.md',new File([files.get(key)],'other.md')]);
  assert.deepEqual(await ProjectFS.collect(list),files);
});

test('Choices preserve literal hashes and legacy v1 selections without changing tags',()=>{
  const w=example();
  w.fields.push({group:'items',key:'protocol',name:'Protocol',type:'вариант',kind:'Property',
    unit:'',min:'',max:'',initial:'tcp',options:'#tcp, #udp',ref:'',cost:'',needs:'',rank:'',description:''});
  w.values.push({owner:'key',key:'protocol',value:'tcp'},{owner:'saber',key:'protocol',value:'#udp'});
  const saved=Lore.unpack(Lore.pack(w));
  assert.deepEqual(saved.values.filter(v=>v.key==='protocol'),[
    {owner:'key',key:'protocol',value:'tcp'},{owner:'saber',key:'protocol',value:'#udp'}
  ]);
  assert.equal(saved.fields.find(f=>f.key==='protocol').initial,'tcp');
  assert.deepEqual(Lore.tags('#tcp, #udp'),['tcp','udp']);
  w.values.at(-1).value='#other';
  assert.throws(()=>Lore.pack(w),/Invalid value/);
});
