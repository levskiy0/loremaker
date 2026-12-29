import {useMemo,useState} from 'react';
import {Boxes,Crosshair,Link2,Package,Pencil,Shapes,Table2,X,type LucideIcon} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Checkbox} from '../kit/Inputs';
import {Menu} from '../kit/Patterns';
import {Diagram,type DiagramEdge,type DiagramNode} from '../kit/Diagram';
import {useKept,useRequest,useWorkspace} from '../entities/data';
import {useSchema} from './controls';
import {primitiveNames} from './model';
import {PageHead} from '../pages/PageHead';
import type {SchemaEdge,SchemaNode} from '../pages/types';
import './schemaGraph.css';

type Kind=SchemaNode['kind'];
const kinds:Record<Kind,{name:string,many:string,icon:LucideIcon,color:string}>={
  category:{name:'Category',many:'Categories',icon:Table2,color:'#7f9bff'},
  type:{name:'Data type',many:'Data types',icon:Shapes,color:'#59c7a7'},
  field:{name:'Bundle',many:'Bundles',icon:Package,color:'#e2a55e'},
  relation:{name:'Relation',many:'Relations',icon:Link2,color:'#c58bea'}
};
const families:Record<string,{out:string,into:string}>={
  inherits:{out:'Extends',into:'Extended by'},bundle:{out:'Includes',into:'Included in'},field:{out:'Uses type',into:'Used by'},
  reference:{out:'Refers to',into:'Referred to by'},children:{out:'Contains',into:'Can be inside'},source:{out:'Starts at',into:'Start of'},target:{out:'Ends at',into:'End of'}
};
const rows=8,head=38,line=25;
type Field=NonNullable<SchemaNode['fields']>[number];
// People read "List of Response", not only "List".
export function typeOf(field:Field,node:SchemaNode,edges:SchemaEdge[],names:Map<string,string>):{name:string,id?:string}{
  const own=field.typeRef?.id??edges.find(edge=>edge.source.id===node.ref.id&&(edge.family==='field'||edge.family==='reference')&&edge.key?.split(/[.[]/)[0]===field.key)?.target.id;
  const target=own&&names.get(own),base=primitiveNames[field.type];
  if(!target)return {name:base??names.get(field.type)??'Custom type'};
  return {id:own,name:field.type==='list'?'List of '+target:field.type==='map'?'Map of '+target:target};
}

// A box is drawn like a table, so an arrow can leave the very field it is about.
export function box(node:SchemaNode,names:Map<string,string>,edges:SchemaEdge[]):DiagramNode{
  const {icon:Icon,color,name}=kinds[node.kind];
  const fields=node.fields?.slice(0,rows)??[],more=(node.fieldCount??0)-fields.length;
  const height=head+(fields.length?fields.length*line+(more>0?line:0)+8:0);
  const ports:Record<string,number>={};
  for(const edge of edges)if(edge.key&&edge.source.id===node.ref.id){
    const at=fields.findIndex(field=>edge.key!.split(/[.[]/)[0]===field.key);
    if(at>=0)ports[edge.key]=head+at*line+line/2+2-height/2;
  }
  return {id:node.ref.id,width:244,height,label:name+' '+node.name+(node.fieldCount?', '+node.fieldCount+(node.fieldCount===1?' field':' fields'):''),color,ports,
    content:<span className="ls-table"><strong><Icon size={14}/><span title={node.name}>{node.name}</span></strong>
      {fields.map(field=><span key={field.key} data-inherited={field.inherited||undefined}><span title={field.name}>{field.name}</span><em>{typeOf(field,node,edges,names).name}</em></span>)}
      {more>0&&<small>{more} more</small>}</span>};
}

export function SchemaGraph({id}:{id?:string}){
  const {openPage,editSchema}=useWorkspace();
  const {project,editable}=useSchema();
  const [picked,pick]=useState<string|undefined>(id);
  const [hidden,setHidden]=useState<Kind[]>([]);
  const read=useRequest({type:'schemaWindow',...id&&{id,depth:2}});
  const data=useKept(read?.data,project+'/'+(id??''),read?.error);
  const names=useMemo(()=>new Map(data?.nodes.map(node=>[node.ref.id,node.name])),[data]);
  const nodes=useMemo(()=>data?.nodes.filter(node=>!hidden.includes(node.kind))??[],[data,hidden]);
  const drawn=useMemo(()=>new Set(nodes.map(node=>node.ref.id)),[nodes]);
  const edges=useMemo(()=>data?.edges.filter(edge=>drawn.has(edge.source.id)&&drawn.has(edge.target.id))??[],[data,drawn]);
  const boxes=useMemo(()=>nodes.map(node=>box(node,names,edges)),[nodes,names,edges]);
  const lines=useMemo(()=>edges.map((edge):DiagramEdge=>({id:edge.id,from:edge.source.id,to:edge.target.id,port:edge.key,
    label:edge.key?undefined:edge.family==='inherits'?'extends':edge.family==='children'?'contains':undefined,
    dashed:edge.family==='reference'||edge.family==='source'||edge.family==='target'})),[edges]);
  const selected=nodes.find(node=>node.ref.id===picked);
  if(!data)return <div className="ls-empty" aria-busy={!read?.error||undefined}>{read?.error&&<><h1>The schema is not available</h1><p>You may have no access to it.</p></>}</div>;
  const focus=(target?:string)=>{pick(target);openPage({kind:'schema',id:target})};
  const uses=selected?data.edges.filter(edge=>edge.target.id===selected.ref.id||edge.source.id===selected.ref.id).map(edge=>{
    const out=edge.source.id===selected.ref.id,other=out?edge.target.id:edge.source.id;
    return {id:edge.id,other,title:families[edge.family]?.[out?'out':'into']??edge.family,field:edge.name??edge.key};
  }):[];
  const groups=Map.groupBy(uses,use=>use.title);
  return <div className="lp-canvas">
    <Diagram label="Data model" nodes={boxes} edges={lines} selected={picked} onSelect={pick} onOpen={target=>editable&&editSchema(kindOf(data.nodes,target),target)}>
      {!nodes.length&&<div className="lp-note"><h2>{data.nodes.length?'Everything is hidden':'No definitions yet'}</h2>
        <p>{data.nodes.length?'Choose what to show in the bar above.':'Categories, their fields and data types appear here.'}</p></div>}
    </Diagram>
    <PageHead kind="schema" name={id?'Around '+(names.get(id)??'definition'):'Data model'} floating>
      {id&&<Button onClick={()=>focus()}>Show everything</Button>}
      {(Object.keys(kinds) as Kind[]).filter(kind=>data.nodes.some(node=>node.kind===kind)).map(kind=>
        <Checkbox key={kind} label={kinds[kind].many} checked={!hidden.includes(kind)} onChange={on=>setHidden(on?hidden.filter(item=>item!==kind):[...hidden,kind])}/>)}
      {editable&&<Menu label="New" commands={(Object.keys(kinds) as Kind[]).map(kind=>({name:kinds[kind].name,run:()=>editSchema(kind)}))}/>}
    </PageHead>
    {!data.complete&&<p className="lp-links ls-partial" role="status">Only a part of the schema is shown. Select a definition to see everything around it.</p>}
    {selected&&<aside className="lp-side" aria-label={kinds[selected.kind].name+' '+selected.name}>
      <header><span className="lp-icon"><Boxes size={16}/></span><small>{kinds[selected.kind].name}</small>
        <Button variant="icon" aria-label="Close details" title="Close details" onClick={()=>pick(undefined)}><X size={16}/></Button></header>
      <h2>{selected.name}</h2>
      <div className="ls-actions">{editable&&<Button variant="primary" onClick={()=>editSchema(selected.kind,selected.ref.id)}><Pencil size={14}/>Edit</Button>}
        {id!==selected.ref.id&&<Button variant="secondary" onClick={()=>focus(selected.ref.id)}><Crosshair size={14}/>Show around it</Button>}</div>
      {!!selected.fields?.length&&<section aria-label="Fields"><h3>Fields</h3><dl>{selected.fields.map(field=>{const type=typeOf(field,selected,data.edges,names);return <div key={field.key}>
        <dt>{field.name}</dt><dd>{type.id?<button type="button" onClick={()=>pick(type.id)}>{type.name}</button>:type.name}
          {field.definitionRef.id!==selected.ref.id&&<small>from {names.get(field.definitionRef.id)??'another definition'}</small>}</dd></div>})}</dl></section>}
      {[...groups].map(([title,items])=><section key={title} aria-label={title}><h3>{title}</h3><ul>{items.map(item=><li key={item.id}>
        <button type="button" onClick={()=>pick(item.other)}>{names.get(item.other)??'Hidden definition'}</button>{item.field&&<small>{item.field}</small>}</li>)}</ul></section>)}
      {!uses.length&&!selected.fields?.length&&<p>Nothing uses it yet.</p>}
    </aside>}
  </div>;
}
const kindOf=(nodes:SchemaNode[],id:string)=>nodes.find(node=>node.ref.id===id)!.kind;
