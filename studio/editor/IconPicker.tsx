import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Search, X } from 'lucide-react';
import { Button, Combobox } from '../kit/Controls';

export type IconGroups=Record<string,string[]>;
const labels:Record<string,string>={
  github:'GitHub', gitlab:'GitLab', nginx:'NGINX', postgresql:'PostgreSQL', mysql:'MySQL',
  sqlite:'SQLite', mongodb:'MongoDB', apachekafka:'Apache Kafka', rabbitmq:'RabbitMQ',
  nodedotjs:'Node.js', javascript:'JavaScript', typescript:'TypeScript', vuedotjs:'Vue.js',
  openapiinitiative:'OpenAPI', graphql:'GraphQL', githubactions:'GitHub Actions', cpu:'CPU',
  'file-json':'JSON file','code-xml':'Code','table-2':'Table','columns-3':'Columns','rows-3':'Rows',
  'book-2':'Book','building-2':'Building','chart-no-axes-combined':'Analytics','briefcase-business':'Briefcase',
  'wand-sparkles':'Magic wand','circle-dollar-sign':'Dollar','circle-help':'Help','train-front':'Train',
  'memory-stick':'Memory','tower-control':'Control tower','shield-alert':'Security alert'
};
const aliases:Record<string,string>={
  docker:'containers devops', kubernetes:'k8s cluster orchestration devops', githubactions:'CI/CD pipeline devops',
  ansible:'automation devops', terraform:'iac devops', nginx:'proxy http load balancer', redis:'cache db',
  grafana:'metrics monitoring dashboard', prometheus:'metrics monitoring', apachekafka:'event stream queue',
  rabbitmq:'message queue', postgresql:'database db postgres', mysql:'database db', sqlite:'database db',
  mongodb:'database db nosql', elasticsearch:'search engine db', graphql:'api', swagger:'api', postman:'api',
  typescript:'ts', javascript:'js', nodedotjs:'nodejs', vuedotjs:'vuejs', go:'golang', webhook:'http callback',
  bot:'AI agent', 'brain-circuit':'AI model', database:'db storage sql', workflow:'pipeline automation',
  'git-pull-request':'pr', 'git-branch':'version control', braces:'code json', 'arrow-left-right':'sync exchange',
  wallet:'finance money', 'receipt-text':'invoice billing', 'train-front':'railway', 'map-pin':'location', castle:'fortress'
};
export const iconName=(key:string)=>labels[key]??(key.charAt(0).toUpperCase()+key.slice(1).replaceAll('-',' '));

export function SymbolIcon({id}:{id:string}){
  return <svg className="icon" aria-hidden="true"><use href={'#i-'+id}/></svg>;
}

export function IconPicker({groups,value,onChange}:{
  groups:IconGroups, value:string, onChange:(id:string)=>void
}){
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('');
  const [active,setActive]=useState(value);
  const input=useRef<HTMLInputElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const normalized=query.toLowerCase().trim();
  const terms=normalized.split(/\s+/);
  const exact=(id:string)=>Number(id===normalized||iconName(id).toLowerCase()===normalized);
  const results=Object.entries(groups).filter(([key])=>!filter||key===filter).map(([name,ids])=>({
    name, ids:ids.filter(id=>{
      const text=[id,iconName(id),aliases[id],name].join(' ').toLowerCase();
      return terms.every(word=>text.includes(word));
    })
  })).filter(group=>group.ids.length);
  if(normalized){
    for(const group of results)group.ids.sort((a,b)=>exact(b)-exact(a));
    results.sort((a,b)=>exact(b.ids[0])-exact(a.ids[0]));
  }
  const ids=results.flatMap(group=>group.ids);
  const tabStop=ids.includes(active)?active:ids[0];
  const options=[{id:'',name:'All icons'},...Object.keys(groups).map(name=>({id:name,name}))];
  useLayoutEffect(()=>{
    const grid=list.current!;
    // The host dialog can still be hidden during the first layout.
    const frame=requestAnimationFrame(()=>{
      const selected=grid.querySelector<HTMLButtonElement>('button[aria-pressed=true]');
      if(selected&&!query&&!filter){
        grid.scrollTop=selected.offsetTop-40;
        selected.scrollIntoView({block:'nearest'});
      }else grid.scrollTop=0;
    });
    return ()=>cancelAnimationFrame(frame);
  },[query,filter]);
  function navigate(event:KeyboardEvent<HTMLButtonElement>){
    if(event.altKey||event.metaKey||event.ctrlKey)return;
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    const buttons=Array.from(list.current!.querySelectorAll<HTMLButtonElement>('.ln-symbols button'));
    const index=buttons.indexOf(event.currentTarget);
    let next=index;
    switch(event.key){
      case 'ArrowLeft': next--; break;
      case 'ArrowRight': next++; break;
      case 'ArrowUp':
      case 'ArrowDown': {
        // Each group starts a new row, even if the previous one is incomplete.
        const step=event.key==='ArrowUp'?-1:1;
        const {offsetTop,offsetLeft}=event.currentTarget;
        while(buttons[next]?.offsetTop===offsetTop)next+=step;
        const row=buttons[next]?.offsetTop;
        while(buttons[next+step]&&buttons[next+step].offsetTop===row&&
          Math.abs(buttons[next+step].offsetLeft-offsetLeft)<Math.abs(buttons[next].offsetLeft-offsetLeft))next+=step;
        break;
      }
      case 'Home': next=0; break;
      case 'End': next=buttons.length-1; break;
      default:return;
    }
    event.preventDefault();
    if(event.key==='ArrowUp'&&next<0)input.current?.focus();
    else buttons[Math.max(0,Math.min(next,buttons.length-1))].focus();
  }
  return <div className="ln-icons">
    <div className="ln-filters">
      <div className="ln-search">
        <Search size={16}/>
        <input className="lk-input" type="search" aria-label="Search icons" placeholder="Search icons" value={query} ref={input}
          onChange={event=>{setQuery(event.target.value);setActive('')}} onKeyDown={event=>{
            if(event.nativeEvent.isComposing)return;
            if(event.key==='Escape'&&query){event.preventDefault();event.stopPropagation();setQuery('')}
            if(event.key==='Enter'){
              event.preventDefault();
              if(normalized&&ids.length)onChange(ids[0]);
            }
            if(event.key==='ArrowDown'){event.preventDefault();list.current?.querySelector('button')?.focus()}
          }}/>
        {query&&<Button variant="icon" aria-label="Clear icon search" onClick={()=>{setQuery('');input.current?.focus()}}><X size={15}/></Button>}
      </div>
      <Combobox label="Icon group" value={filter} options={options} onChange={setFilter}/>
    </div>
    <div className="ln-results" ref={list}>
      {!results.length&&<div className="ln-no-results" role="status">No icons found
        <Button onClick={()=>{setFilter('');setQuery('');input.current?.focus()}}>Clear filters</Button>
      </div>}
      {results.map(({name,ids})=><div key={name} role="group" aria-label={name}>
        <div className="ln-group">{name}<span>{ids.length}</span></div>
        <div className="ln-symbols">
          {ids.map(id=><button key={id} type="button" title={iconName(id)} aria-label={iconName(id)}
            tabIndex={id===tabStop?0:-1} onFocus={()=>setActive(id)} onKeyDown={navigate}
            onClick={()=>onChange(id)} aria-pressed={value===id}>
            <SymbolIcon id={id}/><span>{iconName(id)}</span>{value===id&&<Check size={14}/>}
          </button>)}
        </div>
      </div>)}
    </div>
  </div>;
}
