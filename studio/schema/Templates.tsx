import {useState} from 'react';
import {Building2,Check,Database,Package,ServerCog,Swords} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Checkbox} from '../kit/Inputs';
import {Dialog} from '../kit/Overlays';
import {readDocument,type Operation} from '../host';
import type {Template} from '../pages/types';
import {useKept,useRequest,useWorkspace} from '../entities/data';
import {features,useFeatures,type Feature} from '../Features';
import {TextField,message,useSchema} from './controls';
import './templates.css';

type Values=Record<string,string|number|boolean>;
const icons:Record<string,typeof Package>={game:Swords,database:Database,company:Building2,software:ServerCog};
const words:Record<string,[string,string]>={category:['category','categories'],type:['data type','data types'],field:['bundle','bundles'],
  relation:['kind of link','kinds of links'],entity:['record','records'],sheet:['page','pages'],cohort:['cohort','cohorts']};
export function contents(ops:Operation[]){
  const counts=new Map<string,number>();
  for(const op of ops)if(op.op==='put'&&Object.hasOwn(words,op.doc.kind))counts.set(op.doc.kind,(counts.get(op.doc.kind)??0)+1);
  return Object.entries(words).flatMap(([kind,[one,many]])=>counts.has(kind)?[counts.get(kind)+' '+(counts.get(kind)===1?one:many)]:[]);
}
// Numbers travel as numbers and exact decimals as text. Unfinished text is not sent.
export function parameter(type:string,text:string){
  if(type==='text')return text;
  if(type==='decimal')return /^-?\d+(\.\d+)?$/.test(text)?text:undefined;
  const number=Number(text);
  return text.trim()&&Number.isFinite(number)&&(type!=='integer'||Number.isSafeInteger(number))?number:undefined;
}

// Ready sets join a project that already has its own records. They only add.
export function Templates({close}:{close:()=>void}){
  const list=useRequest({type:'templates'}),[picked,pick]=useState<string>();
  const kept=useKept(list?.data,'templates',list?.error);
  const active=kept?.items.find(item=>item.id===picked)??kept?.items[0];
  return <Dialog open title="Ready sets" onOpenChange={close}>
    <div className="lm-box">
      {!kept?<p role="status">{list?.error?message(list.error):'Loading…'}</p>:<>
        <div className="lm-list" role="radiogroup" aria-label="Ready sets">{kept.items.map(item=>{
          const Icon=icons[item.id]??Package;
          return <button type="button" key={item.id} role="radio" aria-checked={item===active} onClick={()=>pick(item.id)}>
            <Icon size={18}/><span>{item.name}</span>{item.installed&&<small><Check size={12}/>Added</small>}</button>;
        })}</div>
        {active&&<Details key={active.id} item={active} close={close}/>}</>}
    </div>
  </Dialog>;
}

function Details({item,close}:{item:Template,close:()=>void}){
  const {client,write,notice,openPage}=useWorkspace(),{project,editable}=useSchema(),{switching}=useFeatures();
  const [samples,include]=useState(true),[text,type]=useState<Record<string,string|boolean>>({});
  const [busy,setBusy]=useState(false),[error,fail]=useState('');
  const values:Values={},wrong=new Set<string>();
  for(const [key,raw] of Object.entries(text)){
    const value=typeof raw==='boolean'?raw:parameter(item.parameters.find(p=>p.key===key)!.type,raw);
    if(value===undefined)wrong.add(key);else values[key]=value;
  }
  const query={type:'templatePlan' as const,template:item.id,samples,...Object.keys(values).length&&{parameters:values}};
  const plan=useRequest(query),found=useKept(plan?.data,JSON.stringify([project,query]),plan?.error);
  const parts=found?contents(found.ops):[],nothing=!!found&&!parts.length;
  const names=found?.ops.flatMap(op=>op.op==='put'&&op.doc.kind==='category'?[String(op.doc.name)]:[])??[];
  const off=(found?.missingModules??[]) as Feature[];
  async function add(){
    setBusy(true);fail('');
    try{
      await write('templates',async base=>{
        const {ops}=await client.query(query);
        const undo:Operation[]=[];
        for(const op of ops)if(op.op==='put'){
          const before=await readDocument(client,{project,id:op.doc.id},base).catch(e=>{if(/NOT_FOUND/.test(String(e)))return undefined;throw e});
          undo.push(before?{op:'put',doc:before}:{op:'remove',id:op.doc.id});
        }
        const modules=off.length?await switching(Object.fromEntries(off.map(key=>[key,true])),base):{ops:[],undo:[]};
        return {ops:[...ops,...modules.ops],undo:[...undo,...modules.undo]};
      },item.name+' added');
      close();openPage({kind:'schema'});
    }catch(e){fail(message(e));setBusy(false)}
  }
  return <section className="lm-details" aria-label={item.name}>
    <h3>{item.name}</h3><p>{item.description}</p>
    {item.parameters.map(p=>p.type==='boolean'?
      <Checkbox key={p.key} label={p.name??p.key} checked={(text[p.key]??p.default)===true} onChange={next=>type(old=>({...old,[p.key]:next}))}/>:
      <TextField key={p.key} label={p.name??p.key} value={String(text[p.key]??p.default??'')} error={wrong.has(p.key)?p.type==='integer'?'Enter a whole number.':'Enter a number.':undefined}
        inputMode={p.type==='text'?undefined:'decimal'} onChange={next=>type(old=>({...old,[p.key]:next}))}/>)}
    {!!item.samples&&<Checkbox label="Include the sample records" checked={samples} onChange={include}/>}
    <div className="lm-plan" role="status" aria-busy={!found}>{plan?.error?message(plan.error):!found?'Checking what will be added…':
      nothing?'Everything from this set is already in the project.':<><b>Adds {parts.join(', ')}</b>{!!names.length&&<span>{names.join(' · ')}</span>}</>}
      {!!found?.issues.length&&<span>{found.issues.length} {found.issues.length===1?'item that you changed or removed stays':'items that you changed or removed stay'} as {found.issues.length===1?'it is':'they are'}.</span>}
      {!nothing&&!!off.length&&<span>Turns on: {off.map(key=>features[key].name).join(', ')}.</span>}</div>
    {error&&<p role="alert">{error}</p>}
    <footer><Button onClick={close}>Cancel</Button>
      <Button variant="primary" disabled={!editable||busy||!found||nothing||!!wrong.size} onClick={()=>void add()}>{busy?'Adding…':'Add to the project'}</Button></footer>
  </section>;
}
