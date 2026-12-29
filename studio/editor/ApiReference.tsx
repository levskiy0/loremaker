import { useState } from 'react';
import { ArrowUpRight, Braces, KeyRound } from 'lucide-react';
import { Pager, pageSize } from '../kit/Controls';
import './api.css';

type Route = { id:string, name:string, httpMethod:string, route:string };
type Contract = Route & { authorization:string, parameters:string, requestBody:string, responses:string };
export type ApiProps = { method?:Contract, methods:Route[], onSelect:(id:string)=>void };

function Verb({value}:{value:string}) {
  return <strong className="la-verb" data-method={value}>{value || '—'}</strong>;
}
function parse(raw:string):unknown {
  try{return JSON.parse(raw)}catch{return undefined}
}
function record(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value==='object' && !Array.isArray(value);
}
// Fall back to the authored source for deep bodies or numeric literals that
// would lose precision or change notation during JSON serialization.
function canFormat(raw:string) {
  let depth=0;
  for(const [token] of raw.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]]|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/g)){
    if(token[0]==='"')continue;
    if(token==='{'||token==='['){if(++depth>32)return false}
    else if(token==='}'||token===']')depth--;
    else if(String(Number(token))!==token)return false;
  }
  return true;
}
function Raw({raw}:{raw:string}) {
  return <><span className="la-warning">Check the JSON structure in Attributes and tags.</span><pre>{raw}</pre></>;
}
type Parameter = {name:string, in:string, type:string, description:string, required:boolean};
function parameter(p:unknown):p is Parameter {
  return record(p) && ['name','in','type','description'].every(k=>typeof p[k]==='string') && typeof p.required==='boolean';
}
function Parameters({raw}:{raw:string}) {
  const [offset,setOffset]=useState(0);
  const list=parse(raw);
  if(!Array.isArray(list)||!list.every(parameter))return <Raw raw={raw}/>;
  if(!list.length)return <span>No parameters</span>;
  return <><Pager label="parameters" offset={offset} total={list.length} onChange={setOffset}/>
  <table aria-label="Parameters">
    <thead><tr><th>Parameter</th><th>Type</th><th>Description</th></tr></thead>
    <tbody>{list.slice(offset,offset+pageSize).map((p,i)=><tr key={i}>
      <td><code>{p.name}</code><div>{p.in}{p.required && <span className="la-required">Required</span>}</div></td>
      <td>{p.type}</td><td>{p.description}</td>
    </tr>)}</tbody>
  </table></>;
}
function Responses({raw}:{raw:string}) {
  const [code,select]=useState('');
  const responses=parse(raw);
  if(!raw)return <span>No responses documented</span>;
  if(responses!==undefined&&!canFormat(raw))return <pre><code>{raw}</code></pre>;
  if(!record(responses)||!Object.keys(responses).length||!Object.entries(responses).every(([status,r])=>
    /^[1-5]\d\d$/.test(status)&&record(r)&&typeof r.title==='string'&&
    (r.headers===undefined||record(r.headers)&&Object.values(r.headers).every(v=>typeof v==='string'))))return <Raw raw={raw}/>;
  const current=Object.hasOwn(responses,code)?code:Object.keys(responses)[0];
  const {title,headers,body}=responses[current] as {title:string,headers?:Record<string,string>,body?:unknown};
  return <>
    <div className="la-status" role="group" aria-label="Response status">
      {Object.keys(responses).map(status=><button key={status} aria-pressed={status===current}
        data-error={Number(status)>=400} onClick={()=>select(status)}>{status}</button>)}
    </div>
    <div className="la-response" aria-live="polite">
      <div className="la-caption">{current} {title}{body!==undefined && <small>application/json</small>}</div>
      {headers && Object.entries(headers).map(([name,value])=><code className="la-header" key={name}>{name}: {value}</code>)}
      {body===undefined?<span>No response body</span>:<pre><code>{JSON.stringify(body,null,2)}</code></pre>}
    </div>
  </>;
}
function Detail({method:m}:{method:Contract}) {
  const request=parse(m.requestBody);
  return <>
    <div className="la-path"><Verb value={m.httpMethod}/><code>{m.route||'Route unset'}</code></div>
    <div className="la-auth"><KeyRound size={15}/><span>Authorization</span>{m.authorization||'Unspecified'}</div>
    {m.parameters&&<section><h4>Parameters</h4><Parameters raw={m.parameters}/></section>}
    <section className="la-request">
      <h4>Request body{m.requestBody && <small>application/json</small>}</h4>
      {!m.requestBody?<span>No request body</span>:request===undefined?<Raw raw={m.requestBody}/>:<pre><code>{m.requestBody}</code></pre>}
    </section>
    <section><h4>Responses</h4><Responses raw={m.responses}/></section>
  </>;
}
export function ApiReference({method,methods,onSelect}:ApiProps) {
  const [offset,setOffset]=useState(0);
  return <div className="lk-kit la-api">
    {method && <Detail method={method} key={method.id}/>}
    {!!methods.length&&<section>
      <h4><Braces size={17}/>API methods <small>{methods.length}</small></h4>
      <Pager label="API methods" offset={offset} total={methods.length} onChange={setOffset}/>
      <div className="la-methods">{methods.slice(offset,offset+pageSize).map(item=>
        <button key={item.id} className="la-method" onClick={()=>onSelect(item.id)}>
          <Verb value={item.httpMethod}/><span><code>{item.route||'Route unset'}</code><span>{item.name}</span></span>
          <ArrowUpRight size={15}/>
        </button>)}</div>
    </section>}
  </div>;
}
