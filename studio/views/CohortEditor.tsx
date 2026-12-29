import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ChevronRight,Layers,Plus,X} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Checkbox} from '../kit/Inputs';
import {DefinitionPicker,Select,Sheet,TextField,message,useSchema} from '../schema/controls';
import {More,useRequest,useWindow,useWorkspace} from '../entities/data';
import {Reference} from '../entities/Fields';
import {readDocument,type Cohort,type GroupView,type Header,type Predicate,type Ref,type Scalar,type SessionClient} from '../host';

type Props={client:SessionClient,onSelect:(id?:string)=>void};
type Draft={doc:Header & {body:string},base:string};
const options=(labels:Record<string,string>)=>Object.entries(labels).map(([id,name])=>({id,name}));
const operators=options({eq:'Equals',in:'One of',contains:'Contains',range:'Range',tag:'Tag','descendant-of':'Descendant of',
  relation:'Relation',all:'All',any:'Any',none:'None'});
function initial(op='eq'):Predicate {
  switch(op){
    case 'all':case 'any':case 'none':return {op,clauses:[initial()]};
    case 'tag':return {op,value:''};
    case 'descendant-of':return {op,category:''};
    case 'relation':return {op,type:''};
    case 'range':return {op,field:''};
    case 'in':return {op,field:'',values:['']};
    case 'contains':return {op,field:'',value:''};
    default:return {op:'eq',field:'',value:''};
  }
}

// Keep signs, trailing decimal points and empty drafts exactly as entered.
// An incomplete number never crosses the query or patch boundary.
function Numeric({label,value,change,optional=false}:{
  label:string,value?:number,change:(value:number|undefined)=>void,optional?:boolean
}){
  const [draft,setDraft]=useState<{text:string,number?:number}>();
  const text=draft&&Object.is(value,draft.number)?draft.text:Number.isFinite(value)?String(value):'';
  return <TextField label={label} inputMode="decimal" value={text} error={Number.isNaN(value)?'Enter a number.':undefined}
    onChange={text=>{
      const digits=text.trim().replace(',','.');
      const parsed=Number(digits);
      const valid=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(digits)&&Number.isFinite(parsed)&&
        (!Number.isInteger(parsed)||Number.isSafeInteger(parsed));
      const number=valid?parsed:!digits&&optional?undefined:NaN;
      setDraft({text,number});
      change(number);
    }}/>;
}
function filterHint(p:Predicate):string|undefined {
  if('clauses' in p){
    for(const child of p.clauses){
      const hint=filterHint(child);
      if(hint)return hint;
    }
    return;
  }
  if('field' in p&&(!p.field.trim()||p.field==='attributes.'))return 'Enter a field to preview its members.';
  if(p.op==='contains'&&!p.value)return 'Enter the text to look for.';
  if(p.op==='tag'&&!p.value)return 'Enter a tag.';
  if(p.op==='relation'&&!p.type)return 'Choose a relation type.';
  if(p.op==='descendant-of'&&!p.category||p.op==='eq'&&p.field==='category'&&!p.value)return 'Choose a category.';
  if(p.op==='eq'&&Number.isNaN(p.value)||p.op==='in'&&p.values.some(Number.isNaN))return 'Complete the number.';
  if(p.op==='range'){
    if(p.min===undefined&&p.max===undefined)return 'Enter a minimum or maximum.';
    if(Number.isNaN(p.min)||Number.isNaN(p.max))return 'Complete the number.';
    if(p.min!==undefined&&p.max!==undefined&&p.min>p.max)return 'Minimum must be at most the maximum.';
  }
}

function ScalarInput({value,change}:{value:Scalar,change:(value:Scalar)=>void}){
  return <>
    <Select label="Value type" options={options({string:'Text',number:'Number',boolean:'Boolean'})}
      value={typeof value} onChange={key=>change(key==='number'?0:key==='boolean'?false:'')}/>
    {typeof value==='boolean'?<Select label="Value" options={options({true:'True',false:'False'})}
      value={String(value)} onChange={v=>change(v==='true')}/>:
      typeof value==='number'?<Numeric label="Value" value={value} change={v=>change(v??NaN)}/>:
      <TextField label="Value" value={value} onChange={change}/>}
  </>;
}

function Rule({rule,change,depth=1}:{rule:Predicate,change:(p:Predicate)=>void,depth?:number}){
  const {project}=useSchema();
  const group='clauses' in rule;
  return <>
    <Select label={group?'Match':'Condition'} value={rule.op} options={depth===8?operators.slice(0,7):operators}
      onChange={op=>change(group&&(op==='all'||op==='any'||op==='none')?{op,clauses:rule.clauses}:initial(op))}/>
    {group&&<>
      {rule.clauses.map((child,i)=><div className="ls-inner" key={i}>
        <div className="ls-heading"><small>Condition {i+1}</small>
          {rule.clauses.length>1&&<Button variant="icon" aria-label={'Remove condition '+(i+1)}
            onClick={()=>change({...rule,clauses:rule.clauses.filter((_,j)=>j!==i)})}><X size={14}/></Button>}
        </div>
        <Rule rule={child} depth={depth+1} change={next=>change({...rule,clauses:rule.clauses.map((p,j)=>i===j?next:p)})}/>
      </div>)}
      <Button disabled={rule.clauses.length>=64} onClick={()=>change({...rule,clauses:[...rule.clauses,initial()]})}>
        <Plus size={14}/>Add condition
      </Button>
    </>}
    {'field' in rule&&<TextField label="Field" value={rule.field} placeholder="category, name, attributes.region"
      onChange={field=>change({...rule,field})}/>}
    {rule.op==='eq'&&(rule.field==='category'?
      <DefinitionPicker label="Category" kind="category" value={String(rule.value)} onChange={value=>change({...rule,value})}/>:
      <ScalarInput value={rule.value} change={value=>change({...rule,value})}/>)}
    {rule.op==='in'&&<>
      {rule.values.map((value,i)=><div className="ls-inner" key={i}>
        <ScalarInput value={value} change={next=>change({...rule,values:rule.values.map((v,j)=>i===j?next:v)})}/>
        {rule.values.length>1&&<Button onClick={()=>change({...rule,values:rule.values.filter((_,j)=>i!==j)})}>Remove value</Button>}
      </div>)}
      <Button disabled={rule.values.length>=100} onClick={()=>change({...rule,values:[...rule.values,'']})}>Add value</Button>
    </>}
    {rule.op==='range'&&(['min','max'] as const).map(key=><Numeric key={key} optional label={key==='min'?'Minimum':'Maximum'}
      value={rule[key]} change={v=>change({...rule,[key]:v})}/>)}
    {rule.op==='contains'&&<TextField label="Text" value={rule.value} onChange={value=>change({...rule,value})}/>}
    {rule.op==='tag'&&<TextField label="Tag" value={rule.value} onChange={value=>change({...rule,value})}/>}
    {rule.op==='descendant-of'&&<DefinitionPicker label="Category" kind="category" value={rule.category}
      onChange={category=>change({...rule,category})}/>}
    {rule.op==='relation'&&<>
      <DefinitionPicker label="Relation type" kind="relation" value={rule.type} onChange={type=>change({...rule,type})}/>
      <Select label="Direction" value={rule.direction??'out'} options={options({out:'Outgoing',in:'Incoming'})}
        onChange={direction=>change({...rule,direction:direction==='in'?'in':'out'})}/>
      <Reference label="Other endpoint" value={rule.target} exclude={project} onChange={target=>change({...rule,target})}/>
    </>}
  </>;
}

function StaticMembers({selected,change}:{selected:Ref[],change:(selection:Ref[])=>void}){
  const [text,search]=useState('');
  const page=useWindow({type:'search',text,limit:8} as const);
  return <>
    <TextField type="search" label="Find entities" maxLength={256} value={text} onChange={search}/>
    {page.error&&<p role="alert">Could not load entities. <Button onClick={page.retry}>Retry</Button></p>}
    <ul>{page.data?.items.map(({name,ref})=>{
      const match=(item:Ref)=>item.id===ref.id&&item.project===ref.project;
      return <li key={ref.id}><Checkbox label={name??'Untitled'} checked={selected.some(match)}
        onChange={checked=>change(checked?[...selected,ref]:selected.filter(item=>!match(item)))}/></li>;
    })}</ul>
    {page.data&&!page.data.items.length&&<p>No entities on this page.</p>}
    <More {...page} label="entities"/>
  </>;
}

function Directory({choose,exclude}:{choose:(ref:Ref)=>void,exclude?:string}){
  const [text,search]=useState('');
  const list=useWindow({type:'definitions',kind:'cohort',text} as const);
  return <>
    <TextField label="Find cohorts" type="search" value={text} maxLength={256} onChange={search}/>
    {list.error?<p role="alert">Could not load cohorts. <Button onClick={list.retry}>Retry</Button></p>:
      list.data&&!list.data.items.length&&<p>{list.next?'Continue to the next page.':text?'No matching cohorts.':'No saved cohorts yet.'}</p>}
    {list.data?.items.filter(item=>item.ref.id!==exclude).map(({name,ref})=>
      <Button key={ref.id} className="ls-expand" aria-label={name||ref.id} aria-description={ref.id} onClick={()=>choose(ref)}>
        <span>{name||ref.id}<small>{ref.id}</small></span><ChevronRight size={16}/>
      </Button>)}
    <More {...list} label="cohorts"/>
  </>;
}

function Groups({cohort,name,ready}:{cohort:Cohort,name:string,ready:boolean}){
  const [mode,setMode]=useState('category');
  const [field,setField]=useState('');
  const [compare,setCompare]=useState<string[]>([]);
  const attribute=field.replace(/^attributes\./,'');
  const view:GroupView=mode==='cohort'?{groupBy:'cohort',cohorts:[cohort,...compare]}:
    {groupBy:mode==='category'?mode:attribute.trim()?'attributes.'+attribute:'',cohort};
  const result=useRequest(ready&&view.groupBy?{type:'aggregate',view}:undefined);
  const names=useRequest(mode==='cohort'&&compare.length?{type:'definitions',kind:'cohort',ids:compare}:undefined);
  const data=result?.data;
  const mixed=new Set(data?.buckets.map(group=>typeof group.id)).size>1;
  function display(id:Scalar){
    if(mode!=='cohort')return mixed?JSON.stringify(id):String(id);
    if(id===cohort.id)return name||'This cohort';
    return names?.data?.items.find(item=>item.ref.id===id)?.name??String(id);
  }
  return <div className="ls-section">
    <h3>Relationships</h3>
    <Select label="Group by" options={options({category:'Category',attribute:'Attribute',cohort:'Cohort'})}
      value={mode} onChange={setMode}/>
    {mode==='attribute'&&<>
      <TextField label="Group field" value={field} placeholder="region" onChange={setField}/>
      {!view.groupBy&&<p role="status">Enter an attribute key to group members.</p>}
    </>}
    {mode==='cohort'&&<>
      {compare.map(id=><Button key={id} onClick={()=>setCompare(compare.filter(key=>id!==key))}>
        {display(id)}<X size={14}/></Button>)}
      {compare.length<49&&<details><summary>Compare cohorts</summary>
        <Directory exclude={cohort.id} choose={ref=>setCompare([...new Set([...compare,ref.id])])}/>
      </details>}
    </>}
    {result?.error&&<p role="alert">Grouping unavailable. Check the field or cohort.</p>}
    {data&&(data.pending?<p>Count pending. Narrow the filter to calculate relationships.</p>:<>
      <p>{data.total} distinct {data.total===1?'relationship':'relationships'} between grouped members.</p>
      <ul>{data.buckets.map(b=><li key={JSON.stringify(b.id)}>{display(b.id)} · {b.count}</li>)}</ul>
      <ul>{data.pairs.map(p=><li key={JSON.stringify([p.source,p.target])}>{display(p.source)} → {display(p.target)} · {p.count}</li>)}</ul>
      {data.truncated&&<p>Some groups or connections are hidden. Narrow the filter to see more detail.</p>}
    </>)}
  </div>;
}

function CohortForm({client,onSelect,draft,back}:{draft:Draft,back:()=>void}&Props){
  const {editable,project,base}=useSchema();
  const {selection,drafts}=useWorkspace();
  const {members:original,filter:expression,...doc}=draft.doc;
  const [name,setName]=useState(typeof doc.name==='string'?doc.name:'');
  const [mode,setMode]=useState(original?'static':'dynamic');
  const [filter,setFilter]=useState<Predicate>(()=>expression as Predicate??initial('all'));
  const [selected,setSelected]=useState<Ref[]>(()=>{
    if(original)return original as Ref[];
    if(!selection)return [];
    const ref={project,id:selection};
    const record=drafts.read(ref);
    return record&&!record.original?[]:[ref];
  });
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const running=useRef(false);
  const writable=useRef(false);
  const cohort:Cohort=mode==='static'?{id:doc.id,members:selected}:{id:doc.id,filter};
  const hint=mode==='dynamic'?filterHint(filter):undefined;
  const page=useWindow(editable&&!hint?{type:'members',cohort,limit:10} as const:undefined);
  const total=page.data?.total;
  const dirty=name!==doc.name||JSON.stringify(original??expression)!==JSON.stringify(mode==='static'?selected:filter);
  const stale=base!==draft.base;
  useLayoutEffect(()=>{
    writable.current=editable&&!stale;
    return ()=>{writable.current=false};
  },[editable,stale]);
  useEffect(()=>{
    client.desktop?.dirty(dirty);
    function warn(e:BeforeUnloadEvent){if(dirty&&!client.desktop){e.preventDefault();e.returnValue=true}}
    window.addEventListener('beforeunload',warn);
    return ()=>{client.desktop?.dirty(false);window.removeEventListener('beforeunload',warn)};
  },[client,dirty]);
  async function save(){
    if(!writable.current||running.current||!dirty||!name.trim()||!page.data)return;
    running.current=true;setBusy(true);setError('');
    try {
      const next=JSON.parse(JSON.stringify({...doc,...cohort,name:name.trim()}));
      const diff=await client.preview([{op:'put',doc:next}],draft.base);
      if(diff.counts.blocking||diff.counts.review)throw Error('REVIEW_REQUIRED');
      if(!writable.current)throw Error('ACCESS_DENIED');
      await client.commit(diff.reviewId);
      back();
    }catch(e){
      setError(message(e));setBusy(false);running.current=false;
    }
  }
  return <Sheet title={doc.name?'Edit cohort':'New cohort'} icon={Layers} onClose={back} dirty={dirty}
    onSubmit={save} busy={busy} action={busy?'Saving…':'Save cohort'}
    error={stale&&!busy?'The project changed. Reopen the cohort to use the latest revision.':error}
    disabled={!editable||busy||stale||!dirty||!name.trim()||!page.data}>
    <TextField initial label="Cohort name" value={name} onChange={setName}/>
    <Select label="Membership" options={options({dynamic:'Dynamic filter',static:'Static selection'})}
      value={mode} onChange={setMode}/>
    {mode==='static'?<StaticMembers selected={selected} change={setSelected}/>:<>
      <h3>Filter</h3>
      <Rule rule={filter} change={setFilter}/>
    </>}
    <div className="ls-section">
      <h3>Preview</h3>
      {hint&&<p role="status">{hint}</p>}
      {page.error&&<p role="status">{page.error.includes('FILTER_LIMIT')?'Use up to 64 conditions and 8 levels.':
        'Complete the filter and check the field values.'}</p>}
      {page.data&&<>
        <output>{total===null?'Count pending. Narrow the filter for a total.':total+' '+(total===1?'member':'members')}</output>
        {page.data.filter&&<details><summary>Effective filter</summary>
          <pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify(page.data.filter,null,2)}</pre>
        </details>}
        {page.data.items.map(({ref,name})=><Button key={ref.id} className="ls-expand" aria-label={name??'Untitled'}
          disabled={dirty} title={dirty?'Save your changes before inspecting a member.':undefined}
          onClick={()=>onSelect(ref.id)}><span>{name??'Untitled'}</span><ChevronRight size={14}/></Button>)}
        {!page.data.items.length&&page.next&&<p>No matches on this page. Continue to the next page.</p>}
        <More {...page} label="members"/>
      </>}
      <Groups cohort={cohort} name={name} ready={!!page.data}/>
    </div>
  </Sheet>;
}

export function CohortEditor({client,onSelect}:Props){
  const {base,editable}=useSchema();
  const [draft,setDraft]=useState<Draft>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function open(ref:Ref){
    setBusy(true);setError('');
    try{
      const doc=await readDocument(client,ref,base);
      if(doc.kind!=='cohort')throw Error('STALE_BASE');
      // Validate authored expressions before rendering the recursive editor.
      const checked=await client.query({type:'members',cohort:ref.id,limit:1,fresh:true});
      if(checked.revision!==base)throw Error('STALE_BASE');
      setDraft({doc,base});
    }catch(e){setError(/FILTER_LIMIT|INVALID_QUERY/.test(String(e))?'Invalid saved cohort. Check its Markdown definition.':message(e))}
    finally{setBusy(false)}
  }
  if(draft)return <CohortForm client={client} onSelect={onSelect} draft={draft} back={()=>setDraft(undefined)}/>;
  return <Sheet title="Cohorts" icon={Layers} busy={busy} error={error} onClose={()=>onSelect()}>
    <div className="ls-heading">
      <h3>Saved cohorts</h3>
      <Button variant="primary" disabled={!editable||busy} onClick={()=>setDraft({base,doc:{
        lore:2,id:'cohort-'+crypto.randomUUID(),kind:'cohort',name:'',body:'',filter:initial('all')
      }})}><Plus size={15}/>New cohort</Button>
    </div>
    <Directory choose={open}/>
  </Sheet>;
}
