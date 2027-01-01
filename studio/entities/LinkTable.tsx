import {useLayoutEffect,useRef,useState} from 'react';
import {ArrowUpRight,ChartNoAxesColumnIncreasing,Spline,X} from 'lucide-react';
import {Button,Weight} from '../kit/Controls';
import {DefinitionPicker,useSchema} from '../schema/controls';
import type {EditField,Ref,Value} from '../host';
import {More,passing,useFields,useWorkspace} from './data';
import type {Edge} from './Drafts';
import {DetailRow} from './Direct';
import {Reference} from './Fields';
import {useAhead} from './inline';
import {PropertyValue} from './Presentation';
import {PropertyTable} from './Properties';

const complete=(edge:Edge)=>!!edge.type&&!!edge.target;
// A link is a few rows of the same table as everything else on the card.
// Every cell saves by itself.
export function RelationEdit({edge,source,save,close,fresh}:{edge:Edge,source:string,save:(edge:Edge)=>Promise<unknown>,close:()=>void,fresh?:boolean}){
  const {project}=useSchema(),{onSelect,openWorkspace}=useWorkspace();
  const [draft,setDraft]=useState(edge),[ahead,run]=useAhead(edge),[error,warn]=useState(''),[far,reach]=useState(false);
  const shown=fresh?draft:ahead,latest=useRef(shown);
  useLayoutEffect(()=>{latest.current=shown});
  async function change(patch:Partial<Edge>){
    const next={...latest.current,...patch};
    latest.current=next;warn('');
    if(fresh)setDraft(next);
    if(!complete(next))return;
    try{await (fresh?save(next):run(next,()=>save(next)))}catch(problem){warn((problem as Error).message)}
  }
  const known=!fresh&&shown.type===edge.type;
  const schema=useFields(shown.type||undefined,known?[edge.id]:[],false,undefined,known?source:undefined);
  const own=shown.attributes??{};
  const items=(schema.data?.items??[]).map((item):EditField=>{
    const {key}=item.field,saved=item.values[edge.id] as Value|undefined,value=own[key];
    const now:Value=value===undefined?saved&&!saved.explicit?saved:{state:item.field.default!==undefined?'valid':'unset',explicit:false,value:item.field.default}:
      saved?.explicit&&(saved.state==='needs_review'||JSON.stringify(saved.value)===JSON.stringify(value))?saved:{state:'valid',explicit:true,value};
    return {...item,values:{[edge.id]:now} as EditField['values']};
  });
  const target=shown.target as Ref|undefined,types=schema.data?.types??{};
  const attributes={editable:true,set:async(key:string,value:unknown)=>{
    const {[key]:_,...rest}=latest.current.attributes??{};
    await change({attributes:value===undefined||value===''?rest:{...rest,[key]:value}});
  }};
  return <div className="ld-link" role="group" aria-label={fresh?'New relation':'Relation'} onKeyDown={event=>{
      if(event.key==='Escape'&&!event.defaultPrevented&&!(event.target as Element).closest('dialog,.lk-menu')){event.preventDefault();event.stopPropagation();close()}}}>
    {fresh&&<header><span>New relation</span><Button variant="icon" aria-label="Cancel relation" title="Cancel" onClick={close}><X size={14}/></Button></header>}
    <PropertyTable label="Relation" items={items} refId={edge.id} types={types} attributes={attributes} wide={false}
      show={(item,value)=><PropertyValue field={item.field} value={value} types={types} resolvedDefault={item.resolvedDefault}/>} lead={<>
      <DetailRow name="Relation type" icon={Spline}><DefinitionPicker label="Relation type" kind="relation" value={shown.type} exclude={shown.type}
        options={shown.type?[{id:shown.type,name:schema.data?.name??'…'}]:[]} onChange={type=>{if(type!==shown.type)void change({type})}}/></DetailRow>
      <DetailRow name="Target" icon={ArrowUpRight}>{far?<Reference label="Target" value={target} target={schema.data?.target??['entity','project']} onChange={target=>{if(target){reach(false);void change({target})}}}/>:
        <div className="lk-tags lp-links-cell"><Reference label="Target" placeholder="+ Choose" value={target} target={schema.data?.target??['entity','project']} onChange={target=>{if(target)void change({target})}}
          chip={{elsewhere:()=>reach(true),open:()=>{if(target)target.project===project?onSelect(target.id):openWorkspace(target)}}}/></div>}</DetailRow>
      <DetailRow name="Weight" icon={ChartNoAxesColumnIncreasing}><Weight value={String(shown.weight)} onChange={weight=>void change({weight:+weight})}/></DetailRow></>}/>
    <More {...schema} label="edge fields"/>
    {schema.error&&!passing(schema.error)&&<div role="alert" className="lk-error">The properties of this relation are not available. <Button onClick={schema.retry}>Try again</Button></div>}
    {error&&<p role="alert" className="lk-error">{error}</p>}
  </div>;
}
