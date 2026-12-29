import { useLayoutEffect, useRef, useState } from 'react';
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
  const input=useRef<HTMLInputElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const terms=query.toLowerCase().trim().split(/\s+/);
  const results=Object.entries(groups).filter(([key])=>!filter||key===filter).map(([name,ids])=>({
    name, ids:ids.filter(id=>{
      const text=[id,iconName(id),aliases[id],name].join(' ').toLowerCase();
      return terms.every(word=>text.includes(word));
    })
  })).filter(group=>group.ids.length);
  const options=[{id:'',name:'All icons'},...Object.keys(groups).map(name=>({id:name,name}))];
  useLayoutEffect(()=>{
    const grid=list.current!;
    const selected=grid.querySelector<HTMLButtonElement>('button[aria-pressed=true]');
    grid.scrollTop=selected&&!query&&!filter ? selected.offsetTop-40 : 0;
  },[query,filter]);
  return <div className="ln-icons">
    <div className="ln-filters">
      <div className="ln-search">
        <Search size={16}/>
        <input className="lk-input" type="search" aria-label="Search icons" placeholder="Search icons" value={query} ref={input}
          onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{
            if(event.key==='Escape'&&query){event.preventDefault();event.stopPropagation();setQuery('')}
            if(event.key==='Enter'){
              event.preventDefault();
              if(results.length)onChange(results[0].ids[0]);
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
            onClick={()=>onChange(id)} aria-pressed={value===id}>
            <SymbolIcon id={id}/><span>{iconName(id)}</span>{value===id&&<Check size={14}/>}
          </button>)}
        </div>
      </div>)}
    </div>
  </div>;
}
