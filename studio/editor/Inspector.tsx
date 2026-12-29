import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, BookOpen, Box, ChartNoAxesColumnIncreasing, CheckSquare,
  ChevronRight, Columns3, CornerLeftUp, FileText, Hash, History, Layers3, Link2,
  List, Map, Pencil, Rows3, Tags, Type, X, Camera, Shapes
} from 'lucide-react';
import { Button, Field, Pager, pageSize } from '../kit/Controls';
import { Columns, type ColumnsProps } from './ProjectColumns';
import { ApiReference, type ApiProps } from './ApiReference';
import './editor.css';
import './inspector.css';

type Target = {
  id:string, name:string, color:string, category:string, parent?:string, container:boolean,
  portrait?:number, symbol?:string, image?:string
};
type Prose = (string | Target)[];
type Attribute = {
  key:string, name:string, kind:'number'|'boolean'|'choice'|'reference'|'text', value:string | Target
};
type Relation = { target:Target, verb:string, weight:number, visible:boolean };
type Select = (id:string)=>void;
export type InspectorProps = {
  entity:Target, tags:string[], description:Prose, history:Prose, parents:Target[],
  fields:Attribute[], children:Target[], outgoing:Relation[], incoming:Relation[],
  quests:{id:string,name:string}[], columns?:ColumnsProps, api?:ApiProps,
  onSelect:Select, onTag:Select, onQuest:Select, onEdit:()=>void, onWiki:()=>void, onClose:()=>void, onAppearance:()=>void
};

const icons = { number:Hash, boolean:CheckSquare, choice:List, reference:Link2, text:Type };

function Glyph({item}:{item:Target}) {
  const {portrait:i,symbol} = item;
  const Icon = item.container ? Rows3 : item.parent ? Columns3 : Box;
  return <span aria-hidden="true" className="li-glyph" style={{'--li-color':item.color} as CSSProperties}>
    {item.image ? <img src={item.image} alt="" className="portrait"/> : i!=null ? <span className={'portrait'+(i<8?'':' more')} style={{
      '--x':i%4*100/3+'%', '--y':(i<8?Math.floor(i/4)*100:Math.floor((i-8)/4)*100/3)+'%'
    } as CSSProperties}/> :
      symbol ? <svg className="icon"><use href={'#i-'+symbol}/></svg> : <Icon size={20}/>}
  </span>;
}

function Page<T>({items,label,render}:{items:T[],label:string,render:(item:T,index:number)=>ReactNode}) {
  const [offset,setOffset] = useState(0);
  return <>
    <Pager label={label} total={items.length} offset={offset} onChange={setOffset}/>
    {items.slice(offset,offset+pageSize).map(render)}
  </>;
}

function Relations({outgoing,items,onSelect}:{outgoing?:boolean,items:Relation[],onSelect:Select}) {
  if (!items.length) return null;
  const label = outgoing?'Outgoing relations':'Incoming relations';
  const Icon = outgoing?ArrowUpRight:ArrowDownLeft;
  return <section className="li-section" aria-label={label}>
    <div className="le-heading"><Icon size={17}/><h3>{label}</h3><span>{items.length}</span></div>
    <Page items={items} label={label.toLowerCase()} render={({target,verb,weight,visible},i)=>
      <Button className="li-row" key={target.id+'-'+i} onClick={()=>onSelect(target.id)}>
        <Glyph item={target}/>
        <span className="li-target">{target.name}
          <span>{verb || target.category}{!visible && ' · Off graph'}</span>
        </span>
        <span className="li-weight"><ChartNoAxesColumnIncreasing size={14}/>Weight {weight}</span>
        <ChevronRight size={15}/>
      </Button>}/>
  </section>;
}

export function Inspector({entity,description,tags,fields,parents,children,outgoing,incoming,
  history,quests,columns,api,onSelect,onEdit,onWiki,onTag,onQuest,onClose,onAppearance}:InspectorProps) {
  function reference(item:Target) {
    return <button className="li-ref" onClick={()=>onSelect(item.id)}>
      <span className="lk-swatch" style={{backgroundColor:item.color}}/>{item.name}<ArrowUpRight size={14}/>
    </button>;
  }
  function prose(parts:Prose) {
    return parts.length>0 && <p>{parts.map((part,i)=>typeof part==='string'?part:
      <button className="li-inline" key={i} onClick={()=>onSelect(part.id)}>{part.name}</button>)}</p>;
  }
  return <div className="lk-kit lk-drawer li-inspector">
    <header>
      <Layers3 size={17} style={{color:entity.color}}/>
      <strong>{entity.category}</strong>
      <Button id="close" variant="icon" aria-label="Close panel" title="Close panel" onClick={onClose}><X size={18}/></Button>
    </header>
    <div className="lk-body" key={entity.id}>
      <div className="le-intro">
        <div className="li-identity">
          <button className="li-picture" aria-label="Change image" title="Change image" onClick={onAppearance}>
            <Glyph item={entity}/><Camera size={16}/>
          </button>
          <h2>{entity.name}</h2>
        </div>
        {prose(description)}
        <div className="li-actions">
          <Button variant="primary" onClick={onEdit}><Pencil size={15}/>Edit</Button>
          <Button variant="secondary" onClick={onWiki}><BookOpen size={16}/>Open in Wiki</Button>
          <Button onClick={onAppearance}><Shapes size={16}/>Appearance</Button>
        </div>
      </div>
      {columns && <Columns data={columns} compact/>}
      {api && <ApiReference {...api}/>}
      {!!(parents.length || fields.length || tags.length) && <div className="le-properties">
        {!!parents.length && <Field label="Parent" icon={CornerLeftUp}>
          <div className="li-path">
            <Page label="parents" items={parents} render={item=><span key={item.id}>{reference(item)}</span>}/>
          </div>
        </Field>}
        {!!tags.length && <Field label="Tags" icon={Tags}>
          <div className="li-tags">
            <Page label="tags" items={tags} render={tag=>
              <button className="lk-tag" key={tag} onClick={()=>onTag(tag)}>#{tag}</button>}/>
          </div>
        </Field>}
        <Page label="attributes" items={fields} render={field=>
          <Field key={field.key} label={field.name} icon={icons[field.kind]}>
            {typeof field.value==='string'?<span className="li-value">{field.value}</span>:reference(field.value)}
          </Field>}/>
      </div>}
      {!!children.length && <section className="li-section" aria-label="Children">
        <div className="le-heading"><Rows3 size={16}/><h3>Children</h3><span>{children.length}</span></div>
        <Page label="children" items={children} render={item=>
          <Button className="li-row" key={item.id} onClick={()=>onSelect(item.id)}>
            <Glyph item={item}/><span className="li-target">{item.name}</span>{item.category}<ChevronRight size={15}/>
          </Button>}/>
      </section>}
      <Relations outgoing items={outgoing} onSelect={onSelect}/>
      <Relations items={incoming} onSelect={onSelect}/>
      {!outgoing.length && !incoming.length && !children.length && !columns && !api && !parents.length &&
        <div className="li-section le-heading"><Link2 size={16}/>No relations</div>}
      {!!quests.length && <section className="li-section" aria-label="In quests">
        <div className="le-heading"><Map size={16}/><h3>In quests</h3></div>
        <Page label="quests" items={quests} render={quest=>
          <Button key={quest.id} className="li-row" onClick={()=>onQuest(quest.id)}>
            <FileText size={16}/><span className="li-target">{quest.name}</span><ChevronRight size={15}/>
          </Button>}/>
      </section>}
      {!!history.length && <section className="li-section">
        <div className="le-heading"><History size={16}/><h3>History</h3></div>
        {prose(history)}
      </section>}
    </div>
  </div>;
}
