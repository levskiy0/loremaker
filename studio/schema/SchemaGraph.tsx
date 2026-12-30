import {useMemo,useState} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {Link2,ListFilter,MousePointer2,Package,Plus,Shapes,Table2,WandSparkles,type LucideIcon} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Checkbox} from '../kit/Inputs';
import {TooltipButton} from '../kit/Overlays';
import {Diagram,type DiagramEdge,type DiagramNode} from '../kit/Diagram';
import {useKept,useRequest,useWorkspace} from '../entities/data';
import {useSchema} from './controls';
import {Definition} from './Definition';
import {primitiveNames} from './model';
import {ContextMenu,type MenuItem} from '../views/TableTools';
import {PageHead} from '../pages/PageHead';
import type {SchemaEdge,SchemaNode} from '../pages/types';
import './schemaGraph.css';

type Kind=SchemaNode['kind'];
export const kinds:Record<Kind,{name:string,many:string,icon:LucideIcon,color:string}>={
  category:{name:'Category',many:'Categories',icon:Table2,color:'#7f9bff'},
  type:{name:'Data type',many:'Data types',icon:Shapes,color:'#59c7a7'},
  field:{name:'Bundle',many:'Bundles',icon:Package,color:'#e2a55e'},
  relation:{name:'Relation',many:'Relations',icon:Link2,color:'#c58bea'}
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
  const {openPage,editSchema,openSets,selection}=useWorkspace();
  const {project,editable}=useSchema();
  const [picked,pick]=useState<string|undefined>(id);
  const [menu,openMenu]=useState<{id?:string,x:number,y:number}>();
  const [hidden,setHidden]=useState<Kind[]>([]),[service,setService]=useState(false);
  const read=useRequest({type:'schemaWindow',...id&&{id,depth:2}});
  const data=useKept(read?.data,project+'/'+(id??''),read?.error);
  const names=useMemo(()=>new Map(data?.nodes.map(node=>[node.ref.id,node.name])),[data]);
  // Processes and skill trees bring definitions of their own. They wait behind
  // a switch, so the picture starts with what the person has made.
  const inner=!id&&!!data?.nodes.some(node=>node.role)&&data.nodes.some(node=>!node.role);
  const nodes=useMemo(()=>data?.nodes.filter(node=>!hidden.includes(node.kind)&&(!inner||service||!node.role))??[],[data,hidden,inner,service]);
  const drawn=useMemo(()=>new Set(nodes.map(node=>node.ref.id)),[nodes]);
  const edges=useMemo(()=>data?.edges.filter(edge=>drawn.has(edge.source.id)&&drawn.has(edge.target.id))??[],[data,drawn]);
  const boxes=useMemo(()=>nodes.map(node=>box(node,names,edges)),[nodes,names,edges]);
  // What is general stands first, its special kinds follow: Items, then Swords.
  const lines=useMemo(()=>edges.map((edge):DiagramEdge=>({id:edge.id,...edge.family==='inherits'?{from:edge.target.id,to:edge.source.id}:{from:edge.source.id,to:edge.target.id,port:edge.key},
    label:edge.family==='inherits'?'kind':edge.key?undefined:edge.family==='children'?'contains':undefined,
    dashed:edge.family==='reference'||edge.family==='source'||edge.family==='target'})),[edges]);
  const selected=nodes.find(node=>node.ref.id===picked);
  if(!data)return <div className="ls-empty" aria-busy={!read?.error||undefined}>{read?.error&&<><h1>The schema is not available</h1><p>You may have no access to it.</p></>}</div>;
  const focus=(target?:string)=>{pick(target);openPage({kind:'schema',id:target})};
  const present=(Object.keys(kinds) as Kind[]).filter(kind=>data.nodes.some(node=>node.kind===kind));
  const off=present.filter(kind=>hidden.includes(kind)).length+Number(inner&&!service);
  const create:MenuItem[]=editable?[...(Object.keys(kinds) as Kind[]).map(kind=>({label:'New '+kinds[kind].name.toLowerCase(),run:()=>editSchema(kind)})),{label:'Ready set…',run:openSets}]:[];
  const about=menu?.id,items=about?[{label:'Open',run:()=>pick(about)},...id===about?[]:[{label:'Show around it',run:()=>focus(about)}]]:create;
  const count=(n:number,word:string)=>n+' '+word+(n===1?'':'s');
  return <div className="lp-canvas">
    <Diagram label="Data model" nodes={boxes} edges={lines} selected={picked} onSelect={pick} movable={project+'/'+(id??'')} lead={84} onMenu={(id,at)=>openMenu({id,...at})} rail={arrange=><div className="la-rail" role="toolbar" aria-label="Board tools">
      <TooltipButton label="Pointer" aria-pressed onClick={()=>pick(undefined)}><MousePointer2 size={18}/></TooltipButton>
      {!!create.length&&<TooltipButton label="New definition" aria-haspopup="menu" onClick={event=>{const box=event.currentTarget.getBoundingClientRect();openMenu({x:box.right+10,y:box.top})}}><Plus size={19}/></TooltipButton>}
      <i/>
      <TooltipButton label="Arrange automatically" onClick={arrange}><WandSparkles size={17}/></TooltipButton>
      <Popover.Root><Popover.Trigger asChild><Button variant="icon" title="Filter definitions" aria-label="Filter definitions"><ListFilter size={17}/>{off>0&&<sub>{present.length+Number(inner)-off}</sub>}</Button></Popover.Trigger>
        <Popover.Portal><Popover.Content side="right" sideOffset={12} collisionPadding={8} className="lk-kit lk-menu la-fly la-look">
          <strong>Show</strong>
          {present.map(kind=><Checkbox key={kind} label={kinds[kind].many} checked={!hidden.includes(kind)} onChange={on=>setHidden(on?hidden.filter(item=>item!==kind):[...hidden,kind])}/>)}
          {inner&&<Checkbox label="Built-in" checked={service} onChange={setService}/>}
        </Popover.Content></Popover.Portal>
      </Popover.Root>
    </div>}>
      {!nodes.length&&<div className="lp-note"><h2>{data.nodes.length?'Everything is hidden':'No definitions yet'}</h2>
        <p>{data.nodes.length?'Choose what to show with the filter on the left.':'Categories, their fields and data types appear here.'}</p></div>}
      <h1 className="lk-hidden">Data model</h1>
      <div className="la-stats"><span>{count(nodes.length,'definition')} · {count(edges.length,'link')}</span></div>
    </Diagram>
    {id&&<PageHead kind="schema" name={'Around '+(names.get(id)??'definition')} floating><Button onClick={()=>focus()}>Show everything</Button></PageHead>}
    {menu&&!!items.length&&<ContextMenu key={menu.x+' '+menu.y} at={menu} label={about?names.get(about)??'Definition':'Create'} items={items} close={()=>openMenu(undefined)}/>}
    {!data.complete&&<p className="lp-links ls-partial" role="status">Only a part of the schema is shown. Select a definition to see everything around it.</p>}
    {selected&&!selection&&<Definition complete={data.complete&&!id} key={selected.ref.id} node={selected} nodes={data.nodes} edges={data.edges} names={names} pick={pick} around={id!==selected.ref.id?()=>focus(selected.ref.id):undefined}/>}
  </div>;
}

