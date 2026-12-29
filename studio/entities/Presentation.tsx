import {useEffect,useState,type ReactNode,type Ref as ReactRef} from 'react';
import {ArrowDownLeft,ArrowUpRight,BookOpen,Camera,ChartNoAxesColumnIncreasing,ChevronRight,
  CornerLeftUp,FileText,Layers3,Link2,List,LocateFixed,Pencil,Plus,Rows3,SlidersHorizontal,Tags,Trash2,X} from 'lucide-react';
import {TableViews} from '../views/TableViews';
import {GraphAppearance} from '../views/ViewEditor';
import {compactId,projectLabels,targetLabel} from '../Workspace';
import {Button,Field,Pager,pageSize} from '../kit/Controls';
import {Breadcrumb} from '../kit/Patterns';
import {Group,fold} from '../kit/Group';
import {Confirmation,TooltipButton} from '../kit/Overlays';
import {useNames,useSchema} from '../schema/controls';
import {renderTemplate,templateFields} from '../schema/template';
import {optionKey,optionName,type Attribute,type Definition} from '../schema/model';
import type {Face,Graph,Ref,Summary,Value} from '../host';
import {More,useFaces,useFields,recordId,useKept,useLabels,useQualified,useSteady,useRequest,useWindow,useWorkspace} from './data';
import {boundKeys,layoutOf,rowsOf} from '../presentations/model';
import {EndpointList,LayoutPage} from '../presentations/Pages';
import {useAttributes} from '../presentations/data';
import {RecordGrid} from '../presentations/RecordGrid';
import {recordColumns} from '../presentations/lists';
import {PropertyTable,kindOf,kinds} from './Properties';
import {resolveType} from './Fields';
import {Glyph,PicturePicker,tint} from './Picture';
import {PageIcon} from '../pages/data';
import {newEdge,type Edge,type Entity} from './Drafts';
import {ArticleEdit,DetailRow,Details,DetailsTable,NameEdit,RelationEdit} from './Direct';
import {useAhead,type Save} from './inline';
import '../editor/editor.css';
import '../editor/inspector.css';
import './entities.css';

function isRef(value:unknown):value is Ref{
  return !!value&&typeof value==='object'&&'project' in value&&typeof value.project==='string'&&
    'id' in value&&typeof value.id==='string';
}
export function formatValue(value:unknown,field?:Attribute,types:Record<string,Definition>={}):string{
  if(value===undefined)return '—';
  if(typeof value==='boolean')return value?'Yes':'No';
  if(isRef(value))return value.id;
  if(field){
    const resolved=resolveType(field,types);
    const option=resolved.options?.find(o=>optionKey(o)===value);
    if(option)return optionName(option);
    const named=types[field.type];
    if(named?.display&&typeof named.display==='string'&&value&&typeof value==='object'){
      const text=renderTemplate(named.display,templateFields(named.attributes??[]),value);
      if(text)return text;
    }
  }
  if(Array.isArray(value)&&value.every(item=>typeof item!=='object'))return value.length?value.join(', '):'None';
  return typeof value==='object'?JSON.stringify(value):value===''?'“”':String(value);
}

export function Property({field,origin,file,value,types,resolvedDefault}:{
  field:Attribute,origin:string,file:string,value?:Value,types:Record<string,Definition>,resolvedDefault?:unknown
}){
  const [,Icon]=kinds[kindOf(resolveType(field,types).type)];
  const state=value?.explicit?'Override':value?.state==='valid'||value?.state==='unresolved'?'Default':'Unset';
  return <Field label={field.name} icon={Icon} hint={origin+' · '+state+' · '+file+' · '+field.key}>
    <PropertyValue field={field} value={value} types={types} resolvedDefault={resolvedDefault}/></Field>;
}
function PropertyValue({field,value,types,resolvedDefault}:{field:Attribute,value?:Value,types:Record<string,Definition>,resolvedDefault?:unknown}){
  const {project}=useSchema();
  const raw=value?.shared?resolvedDefault??field.default:value?.value;
  if(value?.state==='needs_review')return <div className="la-review">Needs review <code>{JSON.stringify(value.raw)}</code></div>;
  if(value?.state==='missing_required')return <span className="lk-error">Required value missing</span>;
  if(Array.isArray(raw)&&raw.length&&raw.every(isRef))return <span className="li-value">{raw.map((ref,i)=><Target key={i} target={ref}/>)}</span>;
  if(field.type==='reference'&&isRef(raw))return raw.id===project?<span className="li-value">This project</span>:<Target target={raw}/>;
  return <span className="li-value" data-empty={raw===undefined||undefined}>
    {typeof raw==='string'&&recordId.test(raw)?<Named id={raw}/>:formatValue(raw,field,types)}{raw!==undefined&&field.unit&&' '+field.unit}</span>;
}

function Named({id}:{id:string}){return <>{useLabels([id])(id)??compactId(id)}</>}
function Target({target}:{target:Ref}){
  const {onSelect,openWorkspace}=useWorkspace();
  const local=target.project===useSchema().project;
  const page=useRequest(local?{type:'page',ids:[target.id]}:undefined);
  const linked=useRequest(local?undefined:{type:'workspaceLabels',refs:[target]});
  const label=local?page?.data?.items[0]?.name:linked&&targetLabel(linked.data?.items[0]);
  return <button className="li-ref" onClick={()=>local?onSelect(target.id):openWorkspace(target)}>
    {label??(page||linked?compactId(target.id):'…')}<ArrowUpRight size={14}/></button>;
}
function Related({title,children,count,incoming,action}:{
  title:string,children:ReactNode,count:number,incoming?:boolean,action?:ReactNode
}){
  const Icon=title==='Children'?Rows3:incoming?ArrowDownLeft:ArrowUpRight;
  return <Group id={title==='Children'?'children':incoming?'incoming':'outgoing'} title={title} count={count} icon={<Icon size={16}/>} action={action}>{children}</Group>;
}
// Both relation lists write one link at a time and leave the others alone.
function useLinks(save?:Save){
  const {notice}=useWorkspace();
  const [open,toggle]=useState<string>();
  const close=(id:string)=>toggle(now=>now===id?undefined:now);
  const put=(edge:Edge)=>save!(doc=>{
    const list=Array.isArray(doc.relations)?doc.relations:[];
    return {...doc,relations:list.some(old=>old?.id===edge.id)?list.map(old=>old?.id===edge.id?edge:old):[...list,edge]};
  });
  const remove=(edge:string)=>{close(edge);save!(doc=>({...doc,relations:(doc.relations??[]).filter(old=>old?.id!==edge)})).catch((e:Error)=>notice(e.message))};
  const button=(id:string,name:string)=><TooltipButton label={'Edit relation to '+name} aria-expanded={open===id} onClick={()=>toggle(open===id?undefined:id)}><SlidersHorizontal size={14}/></TooltipButton>;
  return {open,toggle,put,remove,button,close};
}
function LinkedRelations({doc,save}:{doc:Entity,save?:Save}){
  const {openWorkspace}=useWorkspace();
  const {project}=useSchema();
  const [offset,set]=useState(0);
  const links=useLinks(save);
  const linked=Array.isArray(doc.relations)?doc.relations.flatMap(edge=>
    isRef(edge?.target)&&edge.target.project!==project?[{...edge,target:edge.target}]:[]):[];
  const entries=linked.slice(offset,offset+pageSize);
  const labels=useRequest(entries.length?{type:'workspaceLabels',refs:entries.map(edge=>edge.target)}:undefined);
  const types=useNames('relation',entries.map(edge=>edge.type));
  const titles=projectLabels(entries.map(edge=>edge.target),labels?.data?.items);
  if(!linked.length)return null;
  return <Related title="Links to other projects" count={linked.length}>
    <Pager offset={offset} total={linked.length} label="linked relations" onChange={set}/>
    {entries.map((edge,i)=>{
      const {id,target,type,weight}=edge;
      const result=labels?.data?.items[i];
      const projectLink=target.project===target.id;
      const label=labels?.error?'Unavailable':result?.state==='ready'&&projectLink?titles[i]:targetLabel(result);
      const detail=[types.get(type)??compactId(type)];
      if(!projectLink||result?.state!=='ready')detail.push(titles[i]);
      if(!projectLink&&result?.state!=='ready')detail.push(compactId(target.id));
      detail.push('Weight '+weight);
      return <div key={id} className="ld-relation"><Button className="li-row" onClick={()=>openWorkspace(target)}>
        <Link2 size={15}/><span className="li-target">{label}
          <span>{detail.join(' · ')}</span>
        </span><ArrowUpRight size={14}/>
      </Button>
      {save&&links.button(id,label)}
      {save&&links.open===id&&<RelationEdit edge={edge} source={doc.id} save={links.put} remove={()=>links.remove(id)} close={()=>links.close(id)}/>}</div>;
    })}
  </Related>;
}
function RelationList({graph,id,incoming,doc,full,save}:{graph:Graph,id:string,incoming?:boolean,doc?:Entity,full:boolean,save?:Save}){
  const {onSelect,focus,ask}=useWorkspace();
  const {project}=useSchema();
  const [offset,set]=useState(0);
  const {open,toggle,put,remove,button,close}=useLinks(save);
  const [fresh,start]=useState<Edge>();
  // Asking for a relation from the graph can already name its target.
  useEffect(()=>{
    if(!save||incoming||!focus?.startsWith('relation:new'))return;
    const target=focus.split(':')[2];
    start({...newEdge(),...target&&{target:{project,id:target}}});fold('outgoing',false);
  },[ask]);
  const own=save&&Array.isArray(doc?.relations)?doc.relations.filter(edge=>!!edge&&typeof edge.id==='string'):[];
  const edges=graph.edges.filter(edge=>(incoming?edge.target:edge.source).id===id&&edge.family==='relation');
  const entries=edges.slice(offset,offset+pageSize);
  const labels=useNames('relation',entries.flatMap(edge=>edge.type?[edge.type]:[]));
  const nodes=new Map(graph.nodes.map(item=>[item.ref.id,item]));
  const ends=entries.map(edge=>(incoming?edge.source:edge.target).id);
  const {faces}=useFaces(ends);
  const qualified=useQualified(ends.flatMap(end=>nodes.get(end)??[]));
  if(!edges.length&&(incoming||!save))return null;
  const title=incoming?'Incoming relations':'Outgoing relations';
  return <Related title={title} count={edges.length} incoming={incoming} action={save&&!incoming&&
    <Button className="le-add" onClick={()=>{fold('outgoing',false);start(newEdge())}}><Plus size={15}/>Add relation</Button>}>
    {fresh&&save&&<RelationEdit key={fresh.id} edge={fresh} source={id} fresh save={async edge=>{await put(edge);start(undefined);toggle(edge.id)}}
      remove={()=>start(undefined)} close={()=>start(undefined)}/>}
    {incoming&&full&&<small>Backlinks</small>}
    <Pager offset={offset} total={edges.length} label={title} onChange={set}/>
    {entries.map(edge=>{
      const other=incoming?edge.source:edge.target;
      const values=!incoming&&Array.isArray(doc?.relations)&&doc.relations.find(link=>link?.id===edge.id)?.attributes;
      const mine=incoming?undefined:own.find(link=>link.id===edge.id);
      // A wording such as "unlocks" replaces the generic type name.
      const words=values?Object.values(values).filter(v=>v!==undefined&&v!=='').map(v=>formatValue(v).slice(0,120)).join(' · '):'';
      const type=edge.type?labels.get(edge.type)??'Relation':'Relation';
      return <div key={edge.source.id+'/'+edge.id} className="ld-relation">
        <Button className="li-row" disabled={other.id===project} onClick={()=>onSelect(other.id)}>
          <Glyph face={faces.get(other.id)}/><span className="li-target">{nodes.has(other.id)?qualified(nodes.get(other.id)!):'…'}
            <span title={type}>{/^relation$/i.test(type)?words||edge.note||type:[type,words||edge.note].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="li-weight"><ChartNoAxesColumnIncreasing size={14}/><span className="lk-hidden">Weight </span>{edge.weight}</span>
          <ChevronRight size={14}/>
        </Button>
        {mine&&button(edge.id,nodes.get(other.id)?.name??'…')}
        {mine&&open===edge.id&&<RelationEdit edge={mine} source={id} save={put} remove={()=>remove(edge.id)} close={()=>close(edge.id)}/>}
      </div>;
    })}
  </Related>;
}

// React emits text nodes only. No HTML parser, executable links, embedded
// images or project-provided handlers participate in article rendering.
function inline(text:string){
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((s,i)=>i%2===0?s:s.startsWith('**')?
    <strong key={i}>{s.slice(2,-2)}</strong>:<code key={i}>{s.slice(1,-1)}</code>);
}
export function Markdown({source,edit}:{source:string,edit?:()=>void}){
  const [raw,toggle]=useState(false);
  const headings:{text:string,id:string}[]=[];
  const blocks:ReactNode[]=[];
  let fence=false,lines:string[]=[];
  function flush(){
    const text=lines.join('\n');
    if(lines.length)blocks.push(fence?<pre key={blocks.length}><code>{text}</code></pre>:<p key={blocks.length}>{inline(text)}</p>);
    lines=[];
  }
  for(const line of source.split(/\r?\n/)){
    const match=/^(#{1,6})\s+(.+)$/.exec(line);
    if(line.startsWith('```')){flush();fence=!fence}
    else if(fence)lines.push(line);
    else if(match){
      flush();
      const id='section-'+headings.length;
      headings.push({id,text:match[2]});
      blocks.push(<h3 id={id} tabIndex={-1} key={id} aria-level={Math.min(6,match[1].length+1)}>{inline(match[2])}</h3>);
    }else if(line.trim())lines.push(line);else flush();
  }
  flush();
  return <Group id="article" title="Article" className="li-section la-prose" icon={<BookOpen size={15}/>}
    action={<>{edit&&<Button aria-label="Edit article" onClick={edit}><Pencil size={14}/>Edit text</Button>}
      {!!source&&<Button aria-pressed={raw} onClick={()=>toggle(!raw)}>{raw?'Preview':'Source'}</Button>}</>}>
    {raw?<pre>{source}</pre>:<>
      {headings.length>1&&<nav aria-label="Contents">{headings.map(({text,id})=>
        <a key={id} href={'#'+id} onClick={event=>{event.preventDefault();document.getElementById(id)?.focus()}}>{text}</a>)}</nav>}
      {blocks.length?<div className="ld-reading" onDoubleClick={edit}>{blocks}</div>:edit?<button type="button" className="ld-text ld-empty" onClick={edit}>Write an article…</button>:<p>No article yet.</p>}
    </>}
  </Group>;
}

export function Cap({category,face,children}:{category:string,face?:Face,children?:ReactNode}){
  return <header><Layers3 size={17} style={{color:tint(face?.category,face?.color)}}/>
    <strong>{category}</strong>{children}</header>;
}

export function Identity({name,face,category,body,more,editable,doc,full,save,refId,open,editRef,picture,togglePicture,showWiki,locate,copy,file,copySource}:{
  editRef?:ReactRef<HTMLButtonElement>,refId:string,save:Save,open?:number,picture:boolean,togglePicture:()=>void,
  name:string,face?:Face,category:string,body?:string,more?:boolean,editable:boolean,doc?:Entity,full?:boolean,
  showWiki:()=>void,locate:()=>void,copy:()=>void,file?:string,copySource?:()=>void
}){
  const excerpt=body&&<>{inline(body.slice(0,220).split(/\r?\n\s*\r?\n/)[0])}{body.length>220||more?'…':''}</>;
  return <div className="le-intro">
    {full&&<small>{category}</small>}
    <div className="li-identity">
      <button className="li-picture" aria-label="Change image" aria-expanded={editable?picture:undefined} disabled={!editable} onClick={togglePicture}>
        <Glyph face={face} doc={doc}/>{editable&&<Camera size={16}/>}
      </button>
      {editable?<NameEdit value={name} save={save} open={open} buttonRef={editRef}/>:<h2>{name}</h2>}
    </div>
    {editable&&picture&&doc&&<Appearance doc={doc}/>}
    {!full&&(editable?<ArticleEdit refId={refId} save={save} whole={more?undefined:body} label="Description" rows={3}>{edit=>
      <button type="button" className="ld-text ld-body" title="Click to edit" data-empty={!body||undefined} onClick={edit}>{excerpt||'Add a description…'}</button>}</ArticleEdit>:
      excerpt&&<p>{excerpt}</p>)}
    <div className="li-actions">
      {!full&&<Button variant="secondary" onClick={()=>showWiki()}><BookOpen size={16}/>Open in Wiki</Button>}
      <OpenStructure id={refId} role={face?.role} parent={doc?.parent}/>
      <span>
        <TooltipButton label="Locate in graph" onClick={()=>locate()}><LocateFixed size={16}/></TooltipButton>
        <TooltipButton label="Copy link" onClick={copy}><Link2 size={16}/></TooltipButton>
        {file&&<Button variant="icon" aria-label="Copy source path" title={'Copy source path\n'+file} onClick={copySource}><FileText size={16}/></Button>}
      </span>
    </div>
  </div>;
}
// A process or a skill tree is one page. So are its steps and skills.
function OpenStructure({id,role,parent}:{id:string,role?:string,parent?:string}){
  const {openPage}=useWorkspace();
  const flow=role==='scenario'||role==='step',target=role==='scenario'||role==='tree'?id:role==='step'||role==='rank'?parent:undefined;
  return target?<Button variant="secondary" onClick={()=>openPage({kind:flow?'flow':'tree',id:target})}><PageIcon kind={flow?'flow':'tree'}/>{flow?'Open process':'Open skill tree'}</Button>:null;
}
function Appearance({doc}:{doc:Entity}){
  const {update}=useWorkspace();
  const [error,warn]=useState('');
  const [own,run]=useAhead({art:doc.art,symbol:doc.symbol,asset:doc.asset});
  return <>
    <PicturePicker doc={{...doc,...own} as Entity} change={patch=>{
      warn('');
      run({...own,...patch},()=>update('attributes/'+doc.id,[{id:doc.id,change:old=>({...old,...patch})}])).catch((e:Error)=>warn(e.message));
    }}/>
    {error&&<p role="alert" className="lk-error">{error}</p>}
  </>;
}

// Single resolver for either density. The category's layout decides what
// leads the page. Anything it does not bind stays in the property list.
export function Presentation({refId,full=false,editRef}:{
  refId:string,full?:boolean,editRef?:ReactRef<HTMLButtonElement>
}){
  const {project,editable}=useSchema();
  const {onSelect,create,erase,search,notice,busy,error,focus,ask}=useWorkspace();
  const [picture,showPicture]=useState(focus==='appearance');
  const [confirm,setConfirm]=useState(false);
  const ref={project,id:refId};
  const steady=useSteady(editable);
  const scope=JSON.stringify([project,refId,steady]);
  const result=useRequest({type:'get',ref});
  const kept=useKept(result?.data,scope,result?.error);
  const item=kept?.item;
  const doc=kept?.header as Entity|undefined;
  const face=useKept(useFaces([refId]).faces.get(refId),scope);
  const fields=useFields(item?.category,[refId],false,focus);
  const schema={...fields,data:useKept(fields.data,scope+item?.category,fields.error)};
  const article=useWindow({type:'section',ref});
  const section={...article,data:useKept(article.data,scope,article.error)};
  const near=useWindow({type:'neighbors',ref,depth:1});
  const links={...near,data:useKept(near.data,scope,near.error)};
  const below=useWindow({type:'page',parent:refId,ordered:true});
  const rows={...below,data:useKept(below.data,scope,below.error)};
  const layout=layoutOf(face);
  const children=rows.data?.items??[];
  const childFaces=useFaces(children.slice(0,100).map(row=>row.ref.id)).faces;
  // Methods read as routes. Everything else keeps the shared child table.
  const methods=new Map<string,Summary[]>();
  for(const row of children){
    if(row.category&&layoutOf(childFaces.get(row.ref.id)).kind==='endpoint')methods.set(row.category,[...methods.get(row.category)??[],row]);
  }
  const listed=useKept(methods.size?methods:undefined,scope)??methods;
  const routes=[...listed.values()].reduce((n,list)=>n+list.length,0);
  const leaf=['column','endpoint','document'].includes(layout.kind)&&!children.length;
  const plain=!leaf&&layout.kind!=='process'&&(children.length>routes||!!rows.next||!routes);
  const shown=new Set(boundKeys(layout));
  const properties=schema.data?.items.filter(({field})=>!shown.has(field.key)&&!recordColumns(field,schema.data!.types))??[];
  const attributes=useAttributes(refId);
  const live=attributes.editable&&!!doc;
  const parent=useRequest(item?.parent?{type:'page',ids:[item.parent]}:undefined)?.data?.items[0];
  const [tagPage,setTagPage]=useState(0);
  const name=item?.name??'Untitled';
  const category=face?.categoryName??item?.category??'Entity';
  const body=section.data?.items.join('');
  const close=()=>onSelect();
  const visit=(target:Summary)=>onSelect(target.ref.id);
  const tags=item?.tags??[];
  async function copy(){
    const link='lore://'+project+'/'+refId;
    try{await navigator.clipboard.writeText(link);notice('Link copied')}catch{notice(link)}
  }
  async function copySource(){
    const file=kept?.file??'';
    try{await navigator.clipboard.writeText(file);notice('Source path copied')}catch{notice(file)}
  }
  const table=!plain?null:live&&doc?<TableViews doc={doc} full={full} hasRows={!!rows.data?.items.length} layout={layout}/>:!!rows.data?.items.length&&<Related title="Children" count={rows.data.total??rows.data.items.length}>
    {rows.data.items.map(row=><Button key={row.ref.id} className="li-row" onClick={()=>visit(row)}>
      <span className="li-target">{row.name??'Untitled'}</span>
      <ChevronRight size={14}/></Button>)}
    <More {...rows} label="children"/>
      </Related>;
  if(!item)return <div className="lk-body"><p>{result?.error?'Entity unavailable.':'Opening entity…'}</p>
    <Button onClick={close}>Close inspector</Button></div>;
  return <>
    {!full&&<Cap category={category} face={face}>
      <Button variant="icon" aria-label="Close inspector" title="Close inspector" onClick={close}><X size={18}/></Button>
    </Cap>}
    <div className={full?'la-article':'lk-body'} data-wide={layout.kind==='endpoint'||layout.kind==='table'||undefined}>
      {full&&parent&&<Breadcrumb path={[{id:parent.ref.id,name:parent.name??'Untitled'},{id:refId,name}]}
        onChange={id=>onSelect(id)}/>}
      <Identity name={name} face={face} category={category} body={body} more={!!section.next} editRef={editRef}
        editable={live} doc={doc} full={full} refId={refId} save={attributes.record} open={focus==='name'?ask:undefined}
        picture={picture} togglePicture={()=>showPicture(!picture)}
        showWiki={()=>onSelect(refId,'Wiki')} locate={()=>onSelect(refId,'Graph')} copy={copy}
        file={kept?.file} copySource={copySource}/>
      {!full&&<GraphAppearance item={item} face={face} count={rows.data?.total??rows.data?.items.length}/>}
      {full&&body!==undefined&&(live||!!body)&&<><ArticleEdit refId={refId} save={attributes.record} whole={section.next||section.previous?undefined:body} rows={14}>{edit=><Markdown source={body} edit={live?edit:undefined}/>}</ArticleEdit>
        <More {...section} label="article section"/></>}
      {layout.kind!=='article'&&layout.kind!=='table'&&<LayoutPage refId={refId} category={item.category} layout={layout} full={full}/>}
      {(live||!!parent&&!full||!!tags.length)&&<Group id="details" title="Details">{live?<Details doc={doc} save={attributes.record}/>:<DetailsTable>
        {parent&&!full&&<DetailRow name="Parent" icon={CornerLeftUp}><button className="li-ref" onClick={()=>visit(parent)}>{parent.name??'Untitled'}<ArrowUpRight size={14}/></button></DetailRow>}
        {!!tags.length&&<DetailRow name="Tags" icon={Tags}>
          <div className="li-tags">{tags.slice(tagPage,tagPage+pageSize).map(tag=>
            <button className="lk-tag" key={tag} onClick={()=>search(tag)}>#{tag}</button>)}</div>
          <Pager offset={tagPage} total={tags.length} onChange={setTagPage}/>
        </DetailRow>}
      </DetailsTable>}</Group>}
      {(!!properties.length||schema.error||schema.next||schema.previous)&&<Group id="properties" title="Properties" count={properties.length||undefined}>
        {!!properties.length&&<PropertyTable items={properties} refId={refId} types={schema.data!.types} attributes={attributes} wide={full}
          focus={focus} ask={ask} show={(item,value)=><PropertyValue {...item} types={schema.data!.types} value={value}/>}/>}
        {schema.error&&<p role="alert">Properties unavailable. Try again after the project refreshes.</p>}
        <More {...schema} label="properties"/>
      </Group>}
      {schema.data?.items.map(({field,values})=>{
        const columns=shown.has(field.key)?undefined:recordColumns(field,schema.data!.types);
        const value=values[refId];
        if(!columns||value?.state==='needs_review')return null;
        return <Group key={field.key} id={'field/'+field.key} title={field.name} icon={<List size={16}/>}>
          <RecordGrid label={field.name} noun="row" columns={columns} rows={rowsOf(value?.value)} editable={attributes.editable} compact={!full}
            onChange={next=>attributes.set(field.key,next)}/></Group>;
      })}
      {layout.kind==='table'&&table}
      {[...listed].map(([category,items])=><EndpointList key={category} category={category} items={items} layout={layoutOf(childFaces.get(items[0].ref.id))}/>)}
      {layout.kind!=='table'&&table}
      {doc&&<LinkedRelations doc={doc} save={live?attributes.record:undefined}/>}
      {links.data&&<>
        <RelationList graph={links.data} id={refId} doc={doc} full={full} save={live?attributes.record:undefined}/>
        <RelationList graph={links.data} id={refId} incoming full={full}/>
        {links.next&&<Button onClick={links.next}>More relations</Button>}
      </>}
      <div className="li-section la-origin">
        {live&&<div className="la-line">
          <Button onClick={()=>create(refId)}><Plus size={15}/>Add child</Button>
          <Button onClick={()=>setConfirm(true)}><Trash2 size={15}/>Delete</Button>
        </div>}
        {error&&<p role="alert">{error}</p>}
      </div>
    </div>
    {confirm&&<Confirmation title="Delete this entity?" action="Delete entity" onCancel={()=>setConfirm(false)}
      onConfirm={()=>{setConfirm(false);if(!busy)void erase(refId)}}><p>Delete {name} and its outgoing relations?</p></Confirmation>}
  </>;
}
