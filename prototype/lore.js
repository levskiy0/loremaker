// Один файл на сущность. Путь определяет ID и владельца. Имена можно менять.
const Lore=(()=>{
  const tables={
    fields:['Атрибуты','key name kind type unit min max initial options ref cost needs rank description','Ключ|Название|Раздел|Тип|Ед.|Мин.|Макс.|По умолчанию|Варианты|Статья|Цена|Требует|Ранг|Описание'],
    values:['Значения','key value','Атрибут|Значение'],
    links:['Связи','verb to weight','Действие|Цель|Вес'],
    choices:['Переходы','label to key min','Ответ|Следующий этап|Атрибут|Минимум']
  };
  const props={
    project:{hero:'Пробный персонаж',level:'Атрибут уровня'},
    group:{single:'Объект в единственном числе',color:'Цвет'},
    object:{tags:'Теги',art:'Портрет',parent:'Parent'},
    quest:{mode:'Вид',giver:'Заказчик',prev:'После задания',level:'Уровень',coins:'Монеты',xp:'Опыт',tags:'Теги'},
    scene:{ref:'Объект'}
  };
  const sections={project:[],group:['fields'],object:['description','history','values','links'],quest:[],scene:['text','choices']};
  const labels={description:'Описание',history:'История',text:'Текст'};
  const columns=t=>tables[t][1].split(' ');
  function check(ok,msg){if(!ok)throw new Error(msg)}
  const cell=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('|','&#124;').replace(/\r?\n/g,'<br>').replaceAll('\\','&#92;');
  const decode=s=>s.trim().replaceAll('<br>','\n').replaceAll('&#124;','|').replaceAll('&#92;','\\')
    .replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
  const row=cells=>'| '+cells.map(cell).join(' | ')+' |';
  function documentOf(type,item,parts={},order){
    const lines=['<!-- LORE 1 · '+type+' -->','# '+cell(item.name),''];
    if(order!==undefined)lines.push('- Порядок: '+order);
    for(const [k,label] of Object.entries(props[type]))if(item[k])lines.push('- '+label+': '+cell(item[k]));
    for(const key of sections[type]){
      if(labels[key]){
        if(item[key])lines.push('','## '+labels[key],'',item[key].replace(/^(\\*## )/gm,'\\$1'));
      }else if(parts[key]?.length){
        const keys=columns(key);
        lines.push('','## '+tables[key][0],'',row(tables[key][2].split('|')),row(keys.map(()=>'---')));
        for(const v of parts[key])lines.push(row(keys.map(k=>v[k])));
      }
    }
    return lines.join('\n').trimEnd()+'\n';
  }
  const categoryDir=(w,id)=>'categories/'+ancestry(w,id).join('/');
  const objectPath=(w,o)=>categoryDir(w,o.group)+'/objects/'+o.id+'.md';
  function pack(w){
    validate(w);
    const files=new Map();
    function put(path,content){
      check(!files.has(path),'Повтор пути '+path);files.set(path,content);
    }
    put('project.md',documentOf('project',{name:w.title,...w.games[0]}));
    w.groups.forEach((g,i)=>put(categoryDir(w,g.id)+'/category.md',documentOf('group',g,{fields:w.fields.filter(f=>f.group===g.id)},i+1)));
    w.objects.forEach((o,i)=>put(objectPath(w,o),documentOf('object',o,{
      values:w.values.filter(v=>v.owner===o.id),links:w.links.filter(l=>l.from===o.id)
    },i+1)));
    w.quests.forEach((q,i)=>{
      const dir='quests/'+q.id;
      put(dir+'/quest.md',documentOf('quest',q,{},i+1));
      w.scenes.filter(s=>s.quest===q.id).forEach((s,j)=>put(dir+'/steps/'+s.id+'.md',documentOf('scene',s,{
        choices:w.choices.filter(c=>c.scene===s.id)
      },j+1)));
    });
    return files;
  }
  function table(t,lines){
    const keys=columns(t);
    const rows=lines.map(s=>s.trim()).filter(Boolean).map(s=>{
      check(s.startsWith('|')&&s.endsWith('|'),'Ожидается строка таблицы «'+tables[t][0]+'».');
      const a=s.slice(1,-1).replaceAll('\\|','&#124;').split('|').map(decode);
      check(a.length===keys.length,'В таблице «'+tables[t][0]+'» нужно '+keys.length+' столбцов.');
      return a;
    });
    check(rows[0]?.join('|')===tables[t][2]&&rows[1]?.every(c=>/^:?-{3,}:?$/.test(c)),'Неверная шапка «'+tables[t][0]+'».');
    return rows.slice(2).map(a=>Object.fromEntries(keys.map((k,i)=>[k,a[i]])));
  }
  function readDocument(type,raw){
    const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/);
    check(lines[0]==='<!-- LORE 1 · '+type+' -->'&&lines[1]?.startsWith('# '),'Проверь версию, вид документа и заголовок.');
    const item={name:decode(lines[1].slice(2))},parts={},seen=new Set();
    for(const key in props[type])if(key!=='parent')item[key]='';
    let section,order=Infinity;
    for(const s of lines.slice(2)){
      if(s.startsWith('## ')){
        section=sections[type].find(k=>(labels[k]||tables[k][0])===s.slice(3).trim());
        check(section&&!parts[section],'Неизвестный или повторный раздел «'+s+'».');
        parts[section]=[];
      }else if(section)parts[section].push(s);
      else if(s.trim()){
        const m=s.match(/^- ([^:]+):\s*(.*)$/);
        check(m&&!seen.has(m[1]),'Неизвестная или повторная строка «'+s+'».');
        seen.add(m[1]);
        if(m[1]==='Порядок'){
          check(positive(m[2]),'Некорректный порядок.');order=+m[2];continue;
        }
        const key=Object.keys(props[type]).find(k=>props[type][k]===m[1]);
        check(key,'Неизвестное свойство «'+m[1]+'».');item[key]=decode(m[2]);
      }
    }
    for(const key of sections[type]){
      const lines=parts[key]||[];
      if(labels[key])item[key]=lines.join('\n').trim().replace(/^\\(\\*## )/gm,'$1');
      else parts[key]=lines.length?table(key,lines):[];
    }
    return {item,parts,order};
  }
  function unpack(files){
    check(files.has('project.md'),'В корне папки нужен project.md с заголовком LORE 1.');
    const w={groups:[],objects:[],fields:[],values:[],links:[],games:[],quests:[],scenes:[],choices:[]};
    const order=new Map(),expected=new Set(),paths=new Set();
    let size=0;
    for(const [path,raw] of files){
      if(path!=='project.md'&&!raw.replace(/^\uFEFF/,'').startsWith('<!-- LORE '))continue;
      try{
        size+=raw.length;
        check(size<=4_000_000&&raw.length<=500000,'Превышен лимит размера проекта или документа.');
        const dirs=path.split('/'),file=dirs.pop(),root=dirs.shift();
        check(file.endsWith('.md')&&dirs.every(identifier),'Неверный путь.');
        const stem=file.slice(0,-3),group=dirs.at(-1);
        const type=path==='project.md'?'project':
          root==='categories'&&dirs.length&&stem==='category'&&!dirs.includes('objects')?'group':
          root==='categories'&&dirs.length>=2&&group==='objects'?'object':
          root==='quests'&&dirs.length===1&&stem==='quest'?'quest':
          root==='quests'&&dirs.length===2&&group==='steps'?'scene':'';
        check(type,'Путь не соответствует формату проекта.');
        check(!paths.has(path.toLowerCase()),'Конфликт регистра имён файлов.');paths.add(path.toLowerCase());
        const {item,parts,order:i}=readDocument(type,raw);
        order.set(item,i);
        if(type==='project'){
          w.title=item.name;
          if(item.hero||item.level)w.games.push({hero:item.hero,level:item.level});
        }else if(type==='group'){
          item.id=group;item.parent=dirs.at(-2)||'';w.groups.push(item);
          w.fields.push(...parts.fields.map(f=>({...f,group})));
        }else if(type==='object'){
          item.id=stem;item.group=dirs.at(-2);w.objects.push(item);
          w.values.push(...parts.values.map(v=>({...v,owner:stem})));
          w.links.push(...parts.links.map(l=>({...l,from:stem})));
        }else if(type==='quest'){
          item.id=group;w.quests.push(item);
        }else{
          item.id=stem;item.quest=dirs[0];w.scenes.push(item);
          w.choices.push(...parts.choices.map(c=>({...c,scene:stem})));
        }
        expected.add(path);
      }catch(e){throw new Error(path+' — '+e.message)}
    }
    for(const rows of [w.groups,w.objects,w.quests,w.scenes]){
      rows.sort((a,b)=>order.get(a)-order.get(b)||a.id.localeCompare(b.id));
    }
    validate(w);
    for(const o of w.objects)check(expected.has(objectPath(w,o)),'Неверная ветвь у «'+o.name+'».');
    for(const g of w.groups)check(expected.has(categoryDir(w,g.id)+'/category.md'),'Неверная ветвь категории «'+g.name+'».');
    return w;
  }
  const byId=(rows,id)=>rows.find(r=>r.id===id);
  const parent=(w,id)=>byId(w.groups,id)?.parent;
  function ancestry(w,id){
    const path=[];
    while(id){
      check(!path.includes(id)&&byId(w.groups,id),'Цикл или неизвестная категория «'+id+'».');
      path.unshift(id);id=parent(w,id);
    }
    return path;
  }
  // Ключ локален для ветви. Две соседние категории могут независимо определить «заряд».
  function fields(w,group){
    return ancestry(w,group).flatMap(id=>w.fields.filter(f=>f.group===id));
  }
  const get=(w,o,f)=>w.values.find(v=>v.owner===o.id&&v.key===f.key)?.value??f.initial;
  const tags=s=>[...new Set(s.split(',').map(t=>t.trim().replace(/^#+/,'')).filter(Boolean))];
  const numeric=s=>s!==''&&Number.isFinite(Number(s));
  const positive=s=>numeric(s)&&Number.isInteger(+s)&&+s>0;
  const identifier=s=>s!=='__proto__'&&s.length<=80&&/^[\p{L}\d_-]+$/u.test(s);
  const types=['число','текст','да/нет','вариант','ссылка'];
  function checkValue(w,f,s){
    if(s==='')return;
    const ok=f.type==='число'?numeric(s)&&(f.min===''||+s>=+f.min)&&(f.max===''||+s<=+f.max)&&(!+f.cost||Number.isInteger(+s)):
      f.type==='да/нет'?['да','нет'].includes(s):f.type==='вариант'?tags(f.options).includes(s):
      f.type==='ссылка'?byId(w.objects,s):true;
    check(ok,'Проверь «'+f.name+'». Недопустимое значение «'+s+'».');
  }
  function acyclic(rows,id,next){
    const lookup=new Map(rows.map(row=>[row[id],row])),verified=new Set();
    for(const item of rows){
      const seen=new Set();
      let cursor=item;
      while(cursor){
        const key=cursor[id];
        if(verified.has(key))break;
        check(!seen.has(key),next==='parent'?'Parent cycle at “'+key+'”.':'Цикл зависимостей у «'+key+'».');
        seen.add(key);
        if(!cursor[next])break;
        const k=cursor[next];
        cursor=lookup.get(k);
        check(cursor,next==='parent'?'Unknown parent entity “'+k+'”.':'Неизвестная зависимость «'+k+'».');
      }
      for(const key of seen)verified.add(key);
    }
  }
  function validate(w){
    check(w.title.trim()&&w.objects.length&&w.groups.length,'Нужны название, категория и хотя бы один объект.');
    check(w.objects.length<=1500&&w.groups.length<=200&&w.links.length<=8000&&w.fields.length<=600&&w.scenes.length<=1000,'Мир слишком велик для прототипа.');
    for(const table of [w.groups,w.objects,w.quests,w.scenes]){
      const ids=new Set();
      for(const r of table){
        check(identifier(r.id)&&r.name.trim()&&!ids.has(r.id),'Проверь имя и уникальность ID «'+r.id+'».');
        ids.add(r.id);
      }
    }
    const object=id=>check(byId(w.objects,id),'Не найден объект «'+id+'».');
    for(const g of w.groups){
      ancestry(w,g.id);
      check(g.id!=='objects'&&/^#[0-9a-f]{6}$/i.test(g.color)&&g.single,'Цвет и форма названия категории «'+g.name+'» обязательны.');
      const fs=fields(w,g.id);
      check(new Set(fs.map(f=>f.key)).size===fs.length&&new Set(fs.map(f=>f.name.toLowerCase())).size===fs.length,'Повтор атрибута в ветви «'+g.name+'».');
      acyclic(fs,'key','needs');
    }
    acyclic(w.objects,'id','parent');
    for(const o of w.objects){
      check(byId(w.groups,o.group),'У «'+o.name+'» неизвестная категория.');
      check(!o.art||(/^\d+$/.test(o.art)&&+o.art<72),'Неверный номер портрета.');
    }
    for(const f of w.fields){
      check(byId(w.groups,f.group)&&f.name.trim()&&identifier(f.key)&&types.includes(f.type),'Проверь определение атрибута «'+f.name+'».');
      check((!f.min||numeric(f.min))&&(!f.max||numeric(f.max))&&(!f.min||!f.max||+f.min<=+f.max),'Проверь границы «'+f.name+'».');
      check(f.type!=='вариант'||tags(f.options).length,'Нужны варианты для «'+f.name+'».');
      check(!f.cost||(+f.cost===0||positive(f.cost)&&f.type==='число'&&positive(f.max)&&numeric(f.initial)),'Для прокачки нужны число, начальное значение, цена и максимальный ранг.');
      if(f.ref)object(f.ref);
      if(f.needs){
        const p=fields(w,f.group).find(a=>a.key===f.needs);
        check(p&&+p.cost&&positive(f.rank)&&+p.max>=+f.rank,'Недоступное требование у «'+f.name+'».');
      }
      checkValue(w,f,f.initial);
    }
    const used=new Set();
    for(const v of w.values){
      object(v.owner);
      const f=fields(w,byId(w.objects,v.owner).group).find(a=>a.key===v.key);
      const id=v.owner+'/'+v.key;
      check(f&&!used.has(id)&&v.value!=='','Проверь значение и область атрибута «'+id+'».');
      used.add(id);checkValue(w,f,v.value);
    }
    for(const l of w.links){
      object(l.from);object(l.to);
      check(positive(l.weight)&&+l.weight<=5&&l.from!==l.to,'Связь должна вести к другому объекту и иметь вес от 1 до 5.');
    }
    check(w.games.length<=1&&(!w.quests.length||w.games.length),'Для заданий укажи персонажа в project.md.');
    if(!w.games.length){check(!w.scenes.length&&!w.choices.length,'Этапы без заданий.');return}
    const game=w.games[0];object(game.hero);
    const fs=fields(w,byId(w.objects,game.hero).group);
    const level=fs.find(f=>f.key===game.level);
    check(level?.type==='число'&&!+level.cost&&positive(get(w,byId(w.objects,game.hero),level)),'Укажи числовой уровень персонажа от 1.');
    acyclic(w.quests,'id','prev');
    for(const q of w.quests){
      if(q.giver)object(q.giver);
      check(['Обычный','Текстовый'].includes(q.mode)&&positive(q.level)&&[q.coins,q.xp].every(v=>v==='0'||positive(v)),'Проверь уровень, вид и награды «'+q.name+'».');
      check(w.scenes.some(s=>s.quest===q.id),'У «'+q.name+'» нет этапов.');
    }
    for(const s of w.scenes){
      check(byId(w.quests,s.quest),'Неизвестное задание у «'+s.name+'».');
      if(s.ref)object(s.ref);
    }
    for(const c of w.choices){
      const start=byId(w.scenes,c.scene);
      check(start&&c.label.trim()&&(!c.to||byId(w.scenes,c.to)?.quest===start.quest),'Проверь переход «'+c.label+'».');
      if(c.key){
        const f=fs.find(a=>a.key===c.key);
        check(f?.type==='число'&&numeric(c.min)&&(!f.max||+c.min<=+f.max),'Проверь условие «'+c.label+'».');
      }
    }
  }
  return {pack,unpack,objectPath,categoryDir,validate,fields,ancestry,byId,get,tags,types,numeric,columns};
})();
if(typeof module!=='undefined')module.exports=Lore;
