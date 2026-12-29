// Проверочный персонаж не меняет статью, значения и зависимости в проекте.
function trialRules(w,prior,model){
  const api=model||Lore;
  const config=w.games[0],hero=api.byId(w.objects,config.hero);
  const fields=api.fields(w,hero.group);
  const stats=fields.filter(f=>f.type==='число');
  const start=Object.fromEntries(stats.map(f=>[f.key,api.get(w,hero,f)]));
  const t=prior||{level:+start[config.level],points:3,coins:0,xp:0,done:[],ranks:{}};
  const value=key=>key===config.level?t.level:(Object.hasOwn(t.ranks,key)?t.ranks[key]:start[key]);
  const needs=q=>[q.prev&&!t.done.includes(q.prev)?'Завершить «'+api.byId(w.quests,q.prev).name+'»':'',
    t.level<+q.level?'Достичь уровня '+q.level:''].filter(Boolean);
  const allows=c=>!c.key||(value(c.key)!==''&&+value(c.key)>=+c.min);
  const canTrain=f=>+f.cost>0&&t.points>=+f.cost&&+value(f.key)<+f.max&&(!f.needs||+value(f.needs)>=+f.rank);
  function train(f){
    if(!canTrain(f))return false;
    t.ranks[f.key]=+value(f.key)+1;t.points-=+f.cost;return true;
  }
  function finish(q){
    if(needs(q).length||t.done.includes(q.id))return false;
    t.done.push(q.id);t.coins+=+q.coins;t.xp+=+q.xp;
    t.points+=Math.floor(t.xp/100)*2;t.level+=Math.floor(t.xp/100);t.xp%=100;
    return true;
  }
  return {hero,fields,stats,t,value,needs,allows,canTrain,train,finish};
}
if(typeof module!=='undefined')module.exports=(w,prior)=>trialRules(w,prior,require('./lore'));

function createGame(w,prior){
  const game=$('game'),stage=game.closest('.stage');
  if(!w.games.length)return {hide(){},state(){},dispose(){}};
  const rules=trialRules(w,prior);
  const {hero,fields,stats,t,value,needs,allows,canTrain,train,finish}=rules;
  const skills=fields.filter(f=>+f.cost>0);
  const skill=key=>fields.find(f=>f.key===key);
  const object=id=>by(w.objects,id);
  const art=(id,fallback)=>{
    const o=object(id);
    if(o?.image)return '<img class="portrait" alt="" src="'+graph.imageUrl(o.image)+'">';
    return o?.art&&+o.art<24?sprite(+o.art):icon(o?.symbol||fallback);
  };
  const scenes=id=>w.scenes.filter(s=>s.quest===id);
  const choices=id=>w.choices.filter(c=>c.scene===id);
  const isDone=q=>t.done.includes(q.id);
  const locked=q=>needs(q).length>0;
  const status=q=>isDone(q)?'Завершён':locked(q)?'Закрыт':'Доступен';
  const glyph=f=>({__proto__:null,str:'sword',int:'brain',dex:'run',rig:'anchor',grip:'shield',echo:'activity'})[f.key]||'sparkles';
  let view='',quest='',selected='',pan={x:0,y:0,k:1},manual=Object.create(null),drag=null;
  const state=()=>view?{view,quest,selected}:null;
  const current=()=>by(w.quests,quest);
  function show(mode,id='',pick=''){
    const changed=view!==mode||quest!==id;
    view=mode;quest=id;selected=pick;
    if(changed){manual=Object.create(null);pan={x:0,y:0,k:1}}
    game.hidden=false;stage.classList.add('playing');
    renderGame();
  }
  function hide(){view='';game.hidden=true;stage.classList.remove('playing')}
  function control(label,action,symbol='plus',style='btn'){
    return `<button class="${style}" ${action==='edit'?'aria-label="Настроить"':''} data-act="${action}">${icon(symbol)}${esc(label)}</button>`;
  }
  const profile=()=>`<div class="profile"><div class="who">${art(hero.id,'user')}<div><small>Пробный персонаж</small><strong>${esc(hero.name)}</strong></div><button class="tool" data-act="reset" title="Сбросить прохождение" aria-label="Сбросить прохождение">${icon('rotate')}</button></div>
    <div class="level"><span>Уровень <b>${t.level}</b></span><button data-act="down" aria-label="Понизить уровень" ${t.level===1?'disabled':''}>${icon('minus')}</button><button data-act="up" aria-label="Повысить уровень">${icon('plus')}</button></div>
    <div class="xp"><i style="width:${t.xp}%"></i></div>
    <div class="wallet"><small>${t.xp} / 100 опыта</small><small>${t.coins} монет</small><small>${t.points} очк.</small></div></div>`;
  const reqText=c=>c.key?skill(c.key).name+' ≥ '+c.min:'';
  function renderGame(){
    const tree=view==='skills',q=current(),list=tree?skills:q?scenes(quest):w.quests;
    if(!list.some(n=>(tree?n.key:n.id)===selected))selected=(tree?list[0]?.key:list[0]?.id)||'';
    const focus=tree?skill(selected):by(list,selected);
    const action=tree?'Атрибут':q?'Этап':'Квест';
    const trail=tree?'Дерево развития':q?`<button data-act="back">${icon('arrow-left')} Квесты</button> ${icon('chevron-right')} ${esc(q.name)}`:'Цепочка заданий';
    game.innerHTML=`<div class="canvas">
      <div class="gamebar"><div>${trail}</div>${control(action,'add')}</div>
      <div id="gspace"><div id="plane"></div></div>
      <div class="mapfoot"><div class="legend">${tree?'Ранг / максимум':q?'Переходы по ответам':'Стрелка — обязательное задание'}</div>
      <div class="dock">${control('','less','minus','tool') }<button data-act="fit" title="Вписать граф" id="scaleGame">100%</button>${control('','more','plus','tool')}</div></div></div>
      <aside id="gameSide">${profile()}<div class="focusBody">
        ${!focus?'<p>Добавь первый элемент на граф.</p>':tree?skillPanel(focus):questPanel(q||focus,q&&focus)}
      </div></aside>`;
    for(const [id,title] of [['less','Отдалить'],['more','Приблизить']])game.querySelector('[data-act="'+id+'"]').setAttribute('aria-label',title);
    paint();connectCanvas();
  }
  function skillPanel(f){
    const blocked=f.needs&&+value(f.needs)<+f.rank;
    const done=+value(f.key)>=+f.max;
    return `<div class="eyebrow">${esc(f.kind)} ${control('','edit','pencil','tool')}</div>
      <h2>${esc(f.name)}</h2><p>${esc(f.description)}</p>
      <div class="measure">Ранг <b>${esc(value(f.key))} / ${esc(f.max)}</b></div>
      ${f.needs?`<button class="require" data-go="${f.needs}">${icon(blocked?'lock':'circle-check')}${esc(skill(f.needs).name)} ≥ ${esc(f.rank)}</button>`:''}
      <button data-act="train" class="btn primary" ${canTrain(f)?'':'disabled'}>${done?'Максимальный ранг':blocked?'Сначала повысь нужный ранг':t.points<+f.cost?'Не хватает очков':'Повысить · '+esc(f.cost)+' очк.'}</button>
      <h3>Характеристики</h3>
      ${skills.filter(a=>a.kind==='Характеристика').map(a=>`<button class="stat" data-go="${a.key}">${icon(glyph(a))} ${esc(a.name)}<b>${esc(value(a.key))}</b></button>`).join('')}
      <p class="muted">За каждые 100 опыта персонаж получает уровень и 2 очка. Здесь можно проверить сборку без изменения статьи.</p>`;
  }
  function questPanel(q,s){
    const body=s?`<div class="eyebrow">Этап ${scenes(q.id).indexOf(s)+1} ${control('Изменить','scene','pencil','text-btn')}</div>
      <h2>${esc(s.name)}</h2>
      ${s.ref?`<div class="mini">${art(s.ref,'circle-dot')}${esc(object(s.ref).name)}</div>`:''}
      <p>${esc(s.text)}</p>
      <h3>Варианты ответа</h3>
      ${choices(s.id).map(c=>`<button class="response" data-go="${c.to}">${esc(c.label)}<small>→ ${c.to?esc(by(w.scenes,c.to).name):'Завершить'} ${c.key?' · '+esc(reqText(c)):''}</small></button>`).join('')||'<p>Конец задания</p>'}
      ${control('Ответы и переходы','scene','route')}`:
      `<div class="eyebrow">${esc(q.mode)} · ${status(q)} ${control('','edit','pencil','tool')}</div>
      <h2>${esc(q.name)}</h2>
      ${q.giver?`<div class="mini">${art(q.giver,'users')}${esc(object(q.giver).name)}</div>`:''}
      <p>${esc(scenes(q.id)[0].text)}</p>
      ${control('Открыть этапы','inside','route')}`;
    return body+`<h3>Условия старта</h3>
      ${q.prev?`<div class="require">${icon(t.done.includes(q.prev)?'circle-check':'lock')} Пройден «${esc(by(w.quests,q.prev).name)}»</div>`:''}
      <div class="require">${icon(t.level>=+q.level?'circle-check':'lock')} Уровень ≥ ${esc(q.level)}</div>
      <h3>Награда</h3><div class="reward">${esc(q.coins)} монет · +${esc(q.xp)} опыта</div>
      <button class="btn primary" data-act="play" ${locked(q)||isDone(q)?'disabled':''}>${icon(isDone(q)?'check':locked(q)?'lock':'player-play')} ${isDone(q)?'Завершён':locked(q)?'Квест закрыт':'Пройти квест'}</button>
      ${s?control('Настроить квест','edit','adjustments-horizontal','text-btn'):''}`;
  }
  // Прямые рёбра и уровни зависимостей. Ручная раскладка не меняет переходы.
  function topology(){
    const q=current(),nodes=[],edges=[];
    if(view==='skills'){
      for(const f of skills){
        nodes.push({id:f.key,title:f.name,sub:value(f.key)+' / '+f.max,image:art(f.ref,glyph(f)),
          color:f.kind==='Перк'?'#f4c476':f.kind==='Характеристика'?'#82cdb9':'#9eb2ff',
          blocked:f.needs&&+value(f.needs)<+f.rank});
        if(f.needs)edges.push([f.needs,f.key,'≥ '+f.rank]);
      }
    }else if(q){
      for(const s of scenes(q.id)){
        nodes.push({id:s.id,title:s.name,sub:!choices(s.id).length?'Финал':'',image:art(s.ref,'book-2'),color:'#86cbb7'});
        for(const c of choices(s.id))if(c.to)edges.push([s.id,c.to,reqText(c)]);
      }
    }else for(const job of w.quests){
      nodes.push({id:job.id,title:job.name,sub:job.mode+' · ур. '+job.level,
        image:art(scenes(job.id).find(s=>s.ref&&s.ref!==job.giver)?.ref||job.giver,'flag'),
        color:isDone(job)?'#82cdb9':locked(job)?'#8a97ad':'#f4c476',blocked:locked(job),done:isDone(job)});
      if(job.prev)edges.push([job.prev,job.id,'После сдачи']);
    }
    return {nodes,edges};
  }
  function transform(){
    $('plane').style.transform=`translate(${pan.x}px,${pan.y}px) scale(${pan.k})`;
    $('scaleGame').textContent=Math.round(pan.k*100)+'%';
  }
  let positions,origin,scale;
  function paint(){
    if(!view||!$('gspace'))return;
    const {nodes,edges}=topology(),space=$('gspace');
    const width=space.clientWidth,height=space.clientHeight;
    const layer=new Map(),incoming=new Set(edges.map(e=>e[1]));
    const start=nodes.filter(n=>!incoming.has(n.id)||quest&&n===nodes[0]);
    for(const n of start)layer.set(n.id,0);
    for(let i=0;i<nodes.length;i++){
      const before=layer.size;
      for(const [a,b] of edges)if(layer.get(a)===i&&!layer.has(b))layer.set(b,i+1);
      if(layer.size===before)break;
    }
    const cols=[];
    for(const n of nodes)(cols[layer.get(n.id)??0]??=[]).push(n);
    const overview=view==='quests'&&!quest;
    const vertical=width<height*(overview?.75:.97);
    const step=overview?340:235,gap=overview?194:177;
    const length=(cols.length-1)*step,breadth=(Math.max(1,...cols.map(a=>a.length))-1)*gap;
    scale=Math.min(1.1,(width-18)/((vertical?breadth:length)+185),(height-12)/((vertical?length:breadth)+170));
    scale=Math.max(.53,scale);
    origin=[width/2,height/2-14];positions=new Map();
    const r=overview?46:34;
    for(const [j,col] of cols.entries())for(const [k,n] of col.entries()){
      const a=step*j-length/2,b=gap*(k-(col.length-1)/2);
      const [x,y]=manual[n.id]|| (vertical?[b,a]:[a,b]);positions.set(n.id,[x,y]);
    }
    const graph=edges.map(([a,b,label])=>{
      const [x,y]=positions.get(a),[u,v]=positions.get(b),d=Math.hypot(u-x,v-y)||1;
      const dx=(u-x)/d,dy=(v-y)/d,color=a===selected||b===selected?'#93a8e9':'#596675';
      const endX=u-(r+9)*dx,endY=v-(r+9)*dy;
      return `<line x1="${x+dx*(r+5)}" y1="${y+dy*(r+5)}" x2="${endX}" y2="${endY}" stroke="${color}" stroke-width="1.6"/>
        <path d="M${endX+dx*6},${endY+dy*6} l${-dx*10+dy*5},${-dy*10-dx*5} l${-dy*10},${dx*10} Z" fill="${color}"/>
        ${label?`<text x="${(x+u)/2}" y="${(y+v)/2+4}" text-anchor="middle">${esc(label)}</text>`:''}`;
    }).join('');
    $('plane').innerHTML=`<div id="mapContent" style="left:${origin[0]}px;top:${origin[1]}px;transform:scale(${scale})">
      <svg aria-hidden="true" width="1" height="1">${graph}</svg>
      ${nodes.map(n=>{
        const [x,y]=positions.get(n.id);
        return `<button class="g-node" data-node="${n.id}" aria-pressed="${n.id===selected}" style="left:${x}px;top:${y}px;--g:${n.color};--size:${2*r}px">
          ${n.image}${n.blocked||n.done?`<i>${icon(n.done?'check':'lock')}</i>`:''}
          <span>${esc(n.title)}<small>${esc(n.sub)}</small></span></button>`;
      }).join('')}</div>`;
    transform();
  }
  function zoomBy(k){pan.k=Math.max(.46,Math.min(2.6,pan.k*k));transform()}
  function connectCanvas(){
    const space=$('gspace');
    space.onwheel=e=>{e.preventDefault();zoomBy(Math.exp(-e.deltaY*.002))};
    space.onpointerdown=e=>{
      if(e.button||!e.isPrimary)return;
      const id=e.target.closest('[data-node]')?.dataset.node;
      drag={id,x:e.clientX,y:e.clientY,start:id?positions.get(id):[pan.x,pan.y]};
      if(!id)space.setPointerCapture(e.pointerId);
    };
    space.onpointermove=e=>{
      if(!drag||!e.buttons)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(Math.hypot(dx,dy)<5&&!drag.moved)return;
      drag.moved=true;space.setPointerCapture(e.pointerId);
      const [x,y]=drag.start;
      if(drag.id){manual[drag.id]=[x+dx/scale/pan.k,y+dy/scale/pan.k];paint()}
      else{pan.x=x+dx;pan.y=y+dy;transform()}
    };
    space.onpointerup=space.onpointercancel=()=>drag=null;
  }
  const observer=new ResizeObserver(()=>paint());
  observer.observe(game);
  game.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const {node,go,act}=b.dataset;
    if(node||go){
      if(view==='quests'&&!quest){show('quests',node);return}
      selected=node||go;renderGame();return;
    }
    const q=current()||by(w.quests,selected),tree=view==='skills';
    switch(act){
      case 'fit':pan={x:0,y:0,k:1};manual=Object.create(null);paint();return;
      case 'less':zoomBy(.84);return;
      case 'more':zoomBy(1.2);return;
      case 'add':return tree?editField(hero.group,null,true):quest?editScene(current()):editQuest();
      case 'back':show('quests','',quest);return;
      case 'inside':show('quests',q.id);return;
      case 'edit':return tree?editField(skill(selected).group,skill(selected),true):editQuest(q);
      case 'scene':return editScene(q,by(w.scenes,selected));
      case 'up':t.level++;break;
      case 'down':t.level=Math.max(1,t.level-1);break;
      case 'reset':Object.assign(t,trialRules(w).t);break;
      case 'train':train(skill(selected));break;
      case 'play':play(q,scenes(q.id)[0]);return;
      default:return;
    }
    renderGame();
  };
  function play(q,s){
    if(locked(q)||isDone(q))return;
    const actions=choices(s.id),answers=actions.length?actions:[{label:'Завершить квест'}];
    modal(q.name,`<div class="story">${art(s.ref||q.giver,'map-2')}<small>${esc(hero.name)} · ур. ${t.level}</small>
      <h3>${esc(s.name)}</h3><p>${esc(s.text)}</p>
      ${answers.map((c,i)=>`<button class="response" type="button" data-answer="${i}" ${allows(c)?'':'disabled'}>${icon(allows(c)?'arrow-right':'lock')} ${esc(c.label)}
      ${c.key?`<small>${esc(reqText(c))} · сейчас ${esc(value(c.key)||'—')}</small>`:''}</button>`).join('')}</div>`);
    for(const button of dialog.querySelectorAll('[data-answer]'))button.onclick=()=>{
      const c=answers[button.dataset.answer];
      if(!allows(c))return;
      if(c.to){play(q,by(w.scenes,c.to));return}
      if(finish(q)){
        renderGame();
        modal('Задание завершено',`<div class="story">${art(q.giver,'award')}<h3>${esc(q.name)}</h3><p>${esc(c.label)}</p><b>+${esc(q.coins)} монет · +${esc(q.xp)} опыта</b></div>`,'К цепочке',()=>show('quests','',q.id));
      }
    };
  }
  function editQuest(q){
    const id=q?.id||uid(w.quests,'quest');
    const num='type="number" required min="0"';
    modal(q?'Настроить квест':'Новый квест',input('Название','name',q?.name,'required')+
      `<div class="two">${selectBox('Вид','mode',['Обычный','Текстовый'].map(k=>option(k,k,q?.mode)).join(''))}
        ${selectBox('Заказчик','giver',optionsFor(w.objects,q?.giver,'Без заказчика'))}
        ${selectBox('После завершения','prev',optionsFor(w.quests.filter(a=>a!==q),q?.prev,'Без условия'))}
        ${input('Минимальный уровень','level',q?.level||1,'type="number" min="1" required')}
        ${input('Монеты','coins',q?.coins||0,num)+input('Опыт','xp',q?.xp||0,num)}</div>
        ${input('Теги через запятую','tags',q?.tags)}
        ${q?'':area('Текст первого этапа','intro','')}`,
      'Сохранить',({intro,...v})=>{
        change(copy=>{
          if(q)Object.assign(by(copy.quests,id),v);
          else{
            copy.quests.push({id,...v});
            copy.scenes.push({id:uid(copy.scenes,'scene'),quest:id,name:'Начало',ref:v.giver,text:intro});
          }
        },{view:'quests',quest:id,selected:q&&quest?selected:''},!!q&&t.done.includes(id));
      });
  }
  function editScene(q,s){
    const id=s?.id||uid(w.scenes,'scene');
    const steps=scenes(q.id);
    const form=modal(s?'Изменить этап':'Новый этап',
      input('Название','name',s?.name,'required')+selectBox('Связанный объект','ref',optionsFor(w.objects,s?.ref,'Нет'))+
      area('Текст этапа','text',s?.text||'')+
      (s?'':selectBox('Добавить переход из этапа','origin',optionsFor(steps,selected,'Не связывать'))+input('Подпись перехода','incoming','Далее'))+
      `<h3>Ответы и переходы</h3><small>Без ответов этап завершает задание.</small><div id="answers"></div>
      <button type="button" class="btn" id="newChoice">＋ Ответ</button>`,
      'Сохранить',v=>{
        const next=[...$('answers').children].map(el=>{
          const val=field=>v[field+el.dataset.index];
          return {scene:id,label:val('label'),to:val('to'),key:val('key'),min:val('key')?val('min'):''};
        });
        change(copy=>{
          const scene={id,name:v.name,quest:q.id,ref:v.ref,text:v.text};
          if(s)Object.assign(by(copy.scenes,id),scene);
          else{
            copy.scenes.push(scene);
            if(v.origin)copy.choices.push({scene:v.origin,label:v.incoming,to:id,key:'',min:''});
          }
          copy.choices=copy.choices.filter(c=>c.scene!==id).concat(next);
        },{view:'quests',quest:q.id,selected:id});
      });
    let i=0;
    function add(c={}){
      const el=document.createElement('div');
      el.dataset.index=++i;el.className='answer-box';
      el.innerHTML=`<button class="tool" type="button" aria-label="Удалить ответ">${icon('x')}</button>
        ${input('Ответ','label'+i,c.label,'required')}
        ${selectBox('Куда ведёт','to'+i,optionsFor(steps.filter(a=>a!==s),c.to,'Завершить квест'))}
        <div class="two">
          ${selectBox('Требуется','key'+i,optionsFor(stats.map(a=>({id:a.key,name:a.name})),c.key,'Любой персонаж'))}
          ${input('Не ниже','min'+i,c.min||'','type="number" step="any"')}</div>`;
      el.querySelector('button').onclick=()=>el.remove();
      $('answers').append(el);
    }
    for(const c of choices(id))add(c);
    $('newChoice').onclick=()=>{add();form.querySelector('section').scrollTop=form.querySelector('section').scrollHeight};
  }
  return {show,hide,state,trial:t,dispose(){observer.disconnect()}};
}
