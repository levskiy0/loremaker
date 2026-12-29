// One file per entity. Paths carry stable IDs independently of display names.
const Lore=(()=>{
  const tables={
    views:['Table views','id owner name source group','ID|Owner|View|Source|Category'],
    viewColumns:['View columns','view key label type','View ID|Field|Header|Editor'],
    fields:['Атрибуты','key name kind type unit min max initial options ref cost needs rank description','Ключ|Название|Раздел|Тип|Ед.|Мин.|Макс.|По умолчанию|Варианты|Статья|Цена|Требует|Ранг|Описание'],
    values:['Значения','key value','Атрибут|Значение'],
    links:['Связи','verb to weight','Действие|Цель|Вес'],
    choices:['Переходы','label to key min','Ответ|Следующий этап|Атрибут|Минимум']
  };
  const props={
    project:{hero:'Пробный персонаж',level:'Атрибут уровня'},
    group:{single:'Объект в единственном числе',color:'Цвет',shape:'Node shape'},
    object:{tags:'Теги',art:'Портрет',parent:'Parent',image:'Image',symbol:'Symbol'},
    image:{webp:'WebP'},
    quest:{mode:'Вид',giver:'Заказчик',prev:'После задания',level:'Уровень',coins:'Монеты',xp:'Опыт',tags:'Теги'},
    scene:{ref:'Объект'}
  };
  const sections={project:['views','viewColumns'],group:['fields'],object:['description','history','values','links'],image:[],quest:[],scene:['text','choices']};
  // These stable keys are also used by the offline SVG sprite generator.
  const symbolGroups={
    'Technologies':'docker kubernetes github gitlab git ansible terraform nginx linux ubuntu cloudflare grafana prometheus postgresql mysql sqlite redis mongodb elasticsearch apachekafka rabbitmq nodedotjs python javascript typescript go rust react vuedotjs openapiinitiative graphql swagger postman figma discord githubactions jira notion'.split(' '),
    'Infrastructure':'server server-cog network router cloud cloud-upload hard-drive cpu memory-stick container boxes cable globe monitor smartphone laptop wifi radio tower-control circuit-board database-backup'.split(' '),
    'Data & API':'database database-zap table-2 columns-3 rows-3 key-round binary file-json braces webhook unplug workflow git-fork arrow-left-right list-filter chart-no-axes-combined sheet archive logs folder-tree'.split(' '),
    'Development':'code-xml terminal square-terminal bug bug-off git-branch git-pull-request git-merge test-tube-diagonal package layers panels-top-left puzzle cog hammer wrench bot brain-circuit scan-eye'.split(' '),
    'Security':'shield-check shield-alert shield-off lock-keyhole fingerprint file-key user-check user-lock scan-face vault door-open'.split(' '),
    'Business':'building-2 briefcase-business contact circle-dollar-sign wallet credit-card shopping-bag shopping-cart store receipt-text calculator banknote landmark handshake scale chart-pie trending-up tags truck factory calendar-days clipboard-list list-checks'.split(' '),
    'Communication':'mail inbox send messages-square message-circle headset phone video presentation mic camera image headphones at-sign megaphone book-open files newspaper pen-tool notebook-pen paperclip languages'.split(' '),
    'Worldbuilding':'swords castle crown chess-king wand-sparkles gem scroll-text feather mountain trees tent ship train-front plane car rocket satellite orbit moon sun cloud-lightning snowflake flame droplet heart flask-conical ghost skull paw-print sword shield anchor map-pin map route flag book-2 diamond hourglass bolt'.split(' '),
    'General':'user users brain sparkles bell award activity lock eye tag certificate rosette volume clock star bookmark heart-handshake search list list-todo pin trophy gift lightbulb circle-help compass target timer circle-dot check'.split(' ')
  };
  const symbols=Object.values(symbolGroups).flat();
  function nodeShape(w,id){
    return ancestry(w,id).reverse().map(k=>byId(w.groups,k).shape).find(Boolean)||'circle';
  }
  // Only accept a bounded, still WebP thumbnail. Never render arbitrary paths or data URLs.
  function thumbnail(data){
    if(typeof data!=='string'||data.length>98304||!/^[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length%4)return false;
    const raw=atob(data);
    const u16=i=>raw.charCodeAt(i)+256*raw.charCodeAt(i+1);
    if(raw.length<30||raw.slice(0,4)!=='RIFF'||u16(4)+65536*u16(6)!==raw.length-8||raw.slice(8,12)!=='WEBP')return false;
    let frame=false;
    for(let i=12;i<raw.length;){
      const type=raw.slice(i,i+4),len=u16(i+4)+65536*u16(i+6);
      i+=8;
      if(!(len>0&&i+len+(len%2)<=raw.length))return false;
      if(type==='VP8X'){
        if(i!==20||len!==10||(raw.charCodeAt(i)&2)||u16(i+4)!==255||u16(i+7)!==255||raw.charCodeAt(i+6)||raw.charCodeAt(i+9))return false;
      }else if(type==='VP8 '||type==='VP8L'){
        if(frame||len<10)return false;
        if(type==='VP8 '?raw.slice(i+3,i+6)!=='\x9d\x01\x2a'||(raw.charCodeAt(i)&1):raw.charCodeAt(i)!==47)return false;
        const w=type==='VP8 '?u16(i+6)&16383:1+(u16(i+1)&16383);
        const h=type==='VP8 '?u16(i+8)&16383:1+((u16(i+2)+65536*raw.charCodeAt(i+4))>>6&16383);
        if(w!==256||h!==256)return false;
        frame=true;
      }else if(type!=='ALPH'&&type!=='ICCP')return false;
      i+=len+(len%2);
    }
    return frame;
  }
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
      check(!files.has(path),'Duplicate path '+path);files.set(path,content);
    }
    const views=w.views||[];
    put('project.md',documentOf('project',{name:w.title,...w.games[0]},{
      views,viewColumns:views.flatMap(v=>v.columns.map(c=>({...c,view:v.id})))
    }));
    w.images?.forEach((image,i)=>put('images/'+image.id+'.md',documentOf('image',image,{},i+1)));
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
      check(s.startsWith('|')&&s.endsWith('|'),'Expected a table row in '+t+'.');
      const a=s.slice(1,-1).replaceAll('\\|','&#124;').split('|').map(decode);
      check(a.length===keys.length,'The '+t+' table requires '+keys.length+' columns.');
      return a;
    });
    check(rows[0]?.join('|')===tables[t][2]&&rows[1]?.every(c=>/^:?-{3,}:?$/.test(c)),'Invalid header in the '+t+' table.');
    return rows.slice(2).map(a=>Object.fromEntries(keys.map((k,i)=>[k,a[i]])));
  }
  function readDocument(type,raw){
    const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/);
    check(lines[0]==='<!-- LORE 1 · '+type+' -->'&&lines[1]?.startsWith('# '),'Check the document version, type and title.');
    const item={name:decode(lines[1].slice(2))},parts={},seen=new Set();
    for(const key in props[type])if(!['parent','shape','image','symbol'].includes(key))item[key]='';
    let section,order=Infinity;
    for(const s of lines.slice(2)){
      if(s.startsWith('## ')){
        section=sections[type].find(k=>(labels[k]||tables[k][0])===s.slice(3).trim());
        check(section&&!parts[section],'Unknown or duplicate section “'+s+'”.');
        parts[section]=[];
      }else if(section)parts[section].push(s);
      else if(s.trim()){
        const m=s.match(/^- ([^:]+):\s*(.*)$/);
        check(m&&!seen.has(m[1]),'Unknown or duplicate line “'+s+'”.');
        seen.add(m[1]);
        if(m[1]==='Порядок'){
          check(positive(m[2]),'Invalid position.');order=+m[2];continue;
        }
        const key=Object.keys(props[type]).find(k=>props[type][k]===m[1]);
        check(key,'Unknown property “'+m[1]+'”.');item[key]=decode(m[2]);
      }
    }
    for(const key of sections[type]){
      const lines=parts[key]||[];
      if(labels[key])item[key]=lines.join('\n').trim().replace(/^\\(\\*## )/gm,'$1');
      else parts[key]=lines.length?table(key,lines):[];
    }
    return {item,parts,order};
  }
  function unpack(files,{managed=false}={}){
    check(files.has('project.md'),'The project folder needs a project.md with a LORE 1 header.');
    const w={groups:[],objects:[],fields:[],values:[],links:[],games:[],quests:[],scenes:[],choices:[]};
    const order=new Map(),expected=new Set(),paths=new Set();
    let size=0;
    for(const [path,raw] of files){
      // Folder imports can contain unrelated notes. Every entry in Project files is ours.
      if(!managed&&path!=='project.md'&&!raw.replace(/^\uFEFF/,'').startsWith('<!-- LORE '))continue;
      try{
        size+=raw.length;
        check(size<=4_000_000&&raw.length<=500000,'The project or document exceeds the size limit.');
        const dirs=path.split('/'),file=dirs.pop(),root=dirs.shift();
        check(file.endsWith('.md')&&dirs.every(identifier),'Invalid path.');
        const stem=file.slice(0,-3),group=dirs.at(-1);
        const type=path==='project.md'?'project':
          root==='images'&&!dirs.length?'image':
          root==='categories'&&dirs.length&&stem==='category'&&!dirs.includes('objects')?'group':
          root==='categories'&&dirs.length>=2&&group==='objects'?'object':
          root==='quests'&&dirs.length===1&&stem==='quest'?'quest':
          root==='quests'&&dirs.length===2&&group==='steps'?'scene':'';
        check(type,'Unexpected path for a project document.');
        check(!paths.has(path.toLowerCase()),'File names cannot differ only by case.');paths.add(path.toLowerCase());
        const {item,parts,order:i}=readDocument(type,raw);
        order.set(item,i);
        if(type==='project'){
          w.title=item.name;
          if(parts.views.length)w.views=parts.views.map(v=>({...v,columns:[]}));
          const viewById=new Map(w.views?.map(v=>[v.id,v]));
          for(const {view,...column} of parts.viewColumns){
            check(viewById.has(view),'Unknown table view “'+view+'”.');
            viewById.get(view).columns.push(column);
          }
          if(item.hero||item.level)w.games.push({hero:item.hero,level:item.level});
        }else if(type==='image'){
          item.id=stem;(w.images??=[]).push(item);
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
    for(const rows of [w.groups,w.objects,w.quests,w.scenes,w.images||[]]){
      rows.sort((a,b)=>order.get(a)-order.get(b)||a.id.localeCompare(b.id));
    }
    validate(w);
    for(const o of w.objects)check(expected.has(objectPath(w,o)),'Invalid category path for “'+o.name+'”.');
    for(const g of w.groups)check(expected.has(categoryDir(w,g.id)+'/category.md'),'Invalid path for category “'+g.name+'”.');
    return w;
  }
  const byId=(rows,id)=>rows.find(r=>r.id===id);
  const parent=(w,id)=>byId(w.groups,id)?.parent;
  function ancestry(w,id){
    const path=[];
    while(id){
      check(byId(w.groups,id),'Unknown category “'+id+'”.');
      check(!path.includes(id),'Цикл или неизвестная категория «'+id+'».');
      path.unshift(id);id=parent(w,id);
    }
    return path;
  }
  // A key is scoped to a branch. Sibling categories can define the same key independently.
  function fields(w,group){
    return ancestry(w,group).flatMap(id=>w.fields.filter(f=>f.group===id));
  }
  function editors(f){
    if(!f)return ['text'];
    switch(f.type){
      case 'число':return +f.cost?['integer']:['decimal','integer'];
      case 'да/нет':return ['checkbox'];
      case 'вариант':return ['choice'];
      case 'ссылка':return ['reference'];
      default:return ['text','date'];
    }
  }
  function syncViewEditors(w,f){
    const key='attr:'+f.group+'/'+f.key,allowed=editors(f);
    for(const v of w.views||[])for(const c of v.columns){
      if(c.key===key&&!allowed.includes(c.type))c.type=allowed[0];
    }
  }
  const get=(w,o,f)=>w.values.find(v=>v.owner===o.id&&v.key===f.key)?.value??f.initial;
  const tags=s=>[...new Set(s.split(',').map(t=>t.trim().replace(/^#+/,'')).filter(Boolean))];
  // Older v1 editors stripped leading hashes from selected choices as if they were tags.
  function choices(s,selected=''){
    const list=new Set(s.split(',').map(t=>t.trim()).filter(Boolean));
    if(selected&&tags(s).includes(selected))list.add(selected);
    return [...list];
  }
  const numeric=s=>s!==''&&Number.isFinite(Number(s));
  const positive=s=>numeric(s)&&Number.isInteger(+s)&&+s>0;
  const identifier=s=>s!=='__proto__'&&s.length<=80&&/^[\p{L}\d_-]+$/u.test(s);
  const types=['число','текст','да/нет','вариант','ссылка'];
  function checkValue(w,f,s){
    if(s==='')return;
    const ok=f.type==='число'?numeric(s)&&(f.min===''||+s>=+f.min)&&(f.max===''||+s<=+f.max)&&(!+f.cost||Number.isInteger(+s)):
      f.type==='да/нет'?['да','нет'].includes(s):f.type==='вариант'?choices(f.options,s).includes(s):
      f.type==='ссылка'?byId(w.objects,s):true;
    check(ok,'Invalid value “'+s+'” for “'+f.name+'”.');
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
        check(cursor,next==='parent'?'Unknown parent entity “'+k+'”.':'Unknown dependency “'+k+'”.');
      }
      for(const key of seen)verified.add(key);
    }
  }
  function validate(w){
    check(typeof w.title==='string'&&w.title.trim(),'Enter a project name.');
    check(w.objects.length<=1500&&w.groups.length<=200&&w.links.length<=8000&&w.fields.length<=600&&w.scenes.length<=1000,'This project exceeds the editor limits.');
    for(const table of [w.groups,w.objects,w.quests,w.scenes,w.images||[]]){
      const ids=new Set();
      for(const r of table){
        check(identifier(r.id)&&r.name.trim()&&!ids.has(r.id),'Enter a name and a unique ID for “'+r.id+'”.');
        ids.add(r.id);
      }
    }
    for(const image of w.images||[]){
      check(image.name.length<=100,'Use up to 100 characters for the image name.');
      check(thumbnail(image.webp),'Expected a 256 px WebP thumbnail.');
    }
    const object=id=>check(byId(w.objects,id),'Unknown entity “'+id+'”.');
    for(const g of w.groups){
      ancestry(w,g.id);
      check(!g.shape||['circle','square','diamond','hexagon'].includes(g.shape),'Invalid node shape.');
      check(g.id!=='objects'&&/^#[0-9a-f]{6}$/i.test(g.color)&&g.single,'Choose a color and singular name for “'+g.name+'”.');
      const fs=fields(w,g.id);
      check(new Set(fs.map(f=>f.key)).size===fs.length&&new Set(fs.map(f=>f.name.toLowerCase())).size===fs.length,'Duplicate attribute in the “'+g.name+'” branch.');
      acyclic(fs,'key','needs');
    }
    acyclic(w.objects,'id','parent');
    const viewIds=new Set();
    for(const v of w.views||[]){
      check(identifier(v.id)&&!viewIds.has(v.id)&&v.name.trim(),'Table views need names and unique IDs.');
      viewIds.add(v.id);
      check(!v.owner||byId(w.objects,v.owner),'Remove the table view “'+v.name+'” before deleting its owner.');
      check(v.source==='category'||v.owner&&['children','related'].includes(v.source),'Unknown table view source.');
      check(!v.group||byId(w.groups,v.group),'Unknown table view category.');
      const allowed=new Map(['name','description','tags'].map(key=>[key,editors()]));
      for(const f of fields(w,v.group))allowed.set('attr:'+f.group+'/'+f.key,editors(f));
      for(const c of v.columns){
        check(c.label.trim()&&allowed.get(c.key)?.includes(c.type)&&allowed.delete(c.key),'Check column “'+c.label+'” in view “'+v.name+'”.');
      }
      check(!allowed.has('name'),'A table view must include its Name column.');
    }
    for(const o of w.objects){
      check(byId(w.groups,o.group),'Unknown category for “'+o.name+'”.');
      check(!o.art||(/^\d+$/.test(o.art)&&+o.art<72),'Invalid portrait number.');
      check(!o.image||byId(w.images||[],o.image),'Unknown project image.');
      check(!o.symbol||symbols.includes(o.symbol),'Unknown node symbol.');
      check([o.image,o.symbol,o.art].filter(Boolean).length<=1,'Choose one image for the node.');
    }
    for(const f of w.fields){
      check(byId(w.groups,f.group)&&f.name.trim()&&identifier(f.key)&&types.includes(f.type),'Check the definition of “'+f.name+'”.');
      check((!f.min||numeric(f.min))&&(!f.max||numeric(f.max))&&(!f.min||!f.max||+f.min<=+f.max),'Check the limits for “'+f.name+'”.');
      check(f.type!=='вариант'||choices(f.options).length,'Enter choices for “'+f.name+'”.');
      check(!f.cost||(+f.cost===0||positive(f.cost)&&f.type==='число'&&positive(f.max)&&numeric(f.initial)),'Upgrades require a numeric attribute, default value, cost and maximum rank.');
      if(f.ref)object(f.ref);
      if(f.needs){
        const p=fields(w,f.group).find(a=>a.key===f.needs);
        check(p&&+p.cost&&positive(f.rank)&&+p.max>=+f.rank,'Invalid requirement for “'+f.name+'”.');
      }
      checkValue(w,f,f.initial);
    }
    const used=new Set();
    for(const v of w.values){
      object(v.owner);
      const f=fields(w,byId(w.objects,v.owner).group).find(a=>a.key===v.key);
      const id=v.owner+'/'+v.key;
      check(f&&!used.has(id)&&v.value!=='','Check the value and scope of “'+id+'”.');
      used.add(id);checkValue(w,f,v.value);
    }
    for(const l of w.links){
      object(l.from);object(l.to);
      check(positive(l.weight)&&+l.weight<=5&&l.from!==l.to,'A relation must target another entity and have a weight between 1 and 5.');
    }
    check(w.games.length<=1&&(!w.quests.length||w.games.length),'Quests need a single character in project.md.');
    if(!w.games.length){check(!w.scenes.length&&!w.choices.length,'Steps require a quest.');return}
    const game=w.games[0];object(game.hero);
    const fs=fields(w,byId(w.objects,game.hero).group);
    const level=fs.find(f=>f.key===game.level);
    check(level?.type==='число'&&!+level.cost&&positive(get(w,byId(w.objects,game.hero),level)),'Character level must be a positive integer.');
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
  return {pack,unpack,objectPath,categoryDir,validate,fields,ancestry,nodeShape,symbols,symbolGroups,byId,get,tags,choices,types,numeric,columns,editors,syncViewEditors};
})();
if(typeof module!=='undefined')module.exports=Lore;
