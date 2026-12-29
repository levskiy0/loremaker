// Читаем только файлы проекта. Соседние заметки и скрытые каталоги не входят в модель.
const ProjectFS=(()=>{
  const eligible=path=>path==='project.md'||/^(categories|quests|images)\/(?!\.)(?!.*\/\.).+\.md$/.test(path);
  async function collect(entries){
    const files=new Map();let bytes=0;
    for await(const [path,file] of entries){
      if(!eligible(path))continue;
      const prefix=await file.slice(0,40).text();
      if(path!=='project.md'&&!prefix.startsWith('<!-- LORE '))continue;
      bytes+=file.size;
      if(bytes>16000000||file.size>2000000||files.size>4000)throw Error('Проект слишком большой.');
      if(files.has(path))throw Error('Повтор пути '+path);
      files.set(path,await file.text());
    }
    return files;
  }
  async function* walk(dir,base=''){
    for await(const entry of dir.values()){
      if(entry.name.startsWith('.'))continue;
      const path=base+entry.name;
      if(entry.kind==='directory'){
        if(base||['categories','quests','images'].includes(entry.name))yield* walk(entry,path+'/');
      }else if(eligible(path))yield [path,await entry.getFile()];
    }
  }
  const read=dir=>collect(walk(dir));
  async function parent(root,path,create=false){
    const steps=path.split('/'),name=steps.pop();
    let dir=root;
    for(const step of steps)dir=await dir.getDirectoryHandle(step,{create});
    return {dir,name};
  }
  async function checkDisk(root,path,old){
    try{
      const {dir,name}=await parent(root,path);
      const disk=await (await dir.getFileHandle(name)).getFile();
      if(old===undefined||await disk.text()!==old)throw Error(path+' уже изменён на диске. Сохрани копию и открой папку заново.');
    }catch(e){
      if(e.name==='NotFoundError'&&old===undefined)return;
      throw e;
    }
  }
  // Сравниваем с канонической версией на момент загрузки. Не форматируем чужие файлы.
  function plan(before,after){
    const write=[],remove=[];
    for(const [path,s] of after)if(before.get(path)!==s)write.push(path);
    for(const path of before.keys())if(!after.has(path))remove.push(path);
    return {write,remove};
  }
  async function save(root,raw,base,next){
    const {write,remove}=plan(base,next);
    const disk=await read(root);
    for(const [path,s] of disk){
      if(!raw.has(path)||raw.get(path)!==s)throw Error('В папке изменён '+path+'. Сохрани копию или перечитай проект.');
    }
    for(const path of raw.keys())if(!disk.has(path))throw Error('На диске исчез '+path+'. Сохрани проект в новую папку.');
    for(const path of [...write,...remove])await checkDisk(root,path,raw.get(path));
    const updated=new Map(raw);
    for(const path of write){
      const {dir,name}=await parent(root,path,true);
      await checkDisk(root,path,raw.get(path));
      const stream=await (await dir.getFileHandle(name,{create:true})).createWritable();
      try{await stream.write(next.get(path));await stream.close()}
      catch(e){await stream.abort().catch(()=>{});throw e}
      updated.set(path,next.get(path));
    }
    // При переносе объекта удаляется только подтверждённый старый файл после записи нового.
    for(const path of remove){
      const {dir,name}=await parent(root,path);
      await checkDisk(root,path,raw.get(path));
      await dir.removeEntry(name);updated.delete(path);
    }
    return updated;
  }
  // ZIP без сжатия для браузеров, в которых нет записи в выбранную папку.
  function archive(files){
    const encoder=new TextEncoder(),items=[],central=[];
    let offset=0,size=0;
    function block(n,fields){
      const buf=new Uint8Array(n),v=new DataView(buf.buffer);
      for(const [i,value,len=2] of fields)len===4?v.setUint32(i,value,true):v.setUint16(i,value,true);
      return buf;
    }
    for(const [path,content] of files){
      const name=encoder.encode(path),data=encoder.encode(content),n=data.length;
      let crc=-1;
      for(const byte of data){
        crc^=byte;
        for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
      }
      const meta=[[4,20],[6,2048],[12,33],[14,~crc,4],[18,n,4],[22,n,4],[26,name.length]];
      items.push(block(30,[[0,0x04034b50,4],...meta]),name,data);
      central.push(block(46,[[0,0x02014b50,4],[4,20],...meta.map(([p,v,l])=>[p+2,v,l]),[42,offset,4]]),name);
      offset+=30+name.length+n;size+=46+name.length;
    }
    return new Blob([...items,...central,block(22,[[0,0x06054b50,4],[8,files.size],[10,files.size],[12,size,4],[16,offset,4]])],{type:'application/zip'});
  }
  return {collect,read,plan,save,archive};
})();
if(typeof module!=='undefined')module.exports=ProjectFS;
