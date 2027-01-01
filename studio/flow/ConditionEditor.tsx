import {useState} from 'react';
import {Ellipsis,Plus,X} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {RadioGroup,NumberInput} from '../kit/Inputs';
import {Menu} from '../kit/Patterns';
import {DefinitionPicker,useSchema} from '../schema/controls';
import {optionKey,optionName} from '../schema/model';
import type {Ref} from '../host';
import {RecordPicker} from '../pages/Pickers';
import type {Variable} from '../pages/types';
import {comparisons,isGroup,tell,type Compare,type Expr,type Group,type Operand} from './model';
import type {Lookup} from './names';

type Shape={type?:string,unit?:string,options?:{id:string,name:string}[]};
const choices=(options?:readonly unknown[])=>options?.map(item=>({id:String(optionKey(item as never)),name:optionName(item as never)}));
export function shapeOf(source:Operand|undefined,names:Lookup):Shape{
  if(!source)return {};
  if('input' in source){const known=names.variable(source.input);return {type:known?.type,unit:known?.unit,options:choices(known?.options)}}
  if('field' in source){const known=names.fieldOf(source);return {type:known?.type,unit:known?.unit,options:choices(known?.options)}}
  if('completed' in source)return {type:'boolean'};
  if('rank' in source)return {type:'integer'};
  return {type:source.type,unit:source.unit};
}
const numeric=(type?:string)=>['integer','number','decimal'].includes(type??'');
const ordered=(type?:string)=>!type||numeric(type)||type==='date'||type==='datetime';

export function ValueInput({label,shape,value,onChange}:{label:string,shape:Shape,value:unknown,onChange:(value:unknown)=>void}){
  const [text,setText]=useState<string>();
  if(shape.type==='boolean')return <Combobox label={label} value={value===undefined?'':String(value)} options={[{id:'true',name:'Yes'},{id:'false',name:'No'}]} onChange={next=>onChange(next==='true')}/>;
  if(shape.options)return <Combobox label={label} value={String(value??'')} options={shape.options} onChange={onChange}/>;
  if(numeric(shape.type))return <div className="lw-amount"><NumberInput label={label} mode={shape.type==='integer'?'integer':'decimal'} step="1" placeholder="Value" value={String(value??'')}
    onChange={next=>onChange(next===''?undefined:shape.type==='decimal'?next:Number(next))}/>{shape.unit&&<span>{shape.unit}</span>}</div>;
  function save(){
    if(text===undefined)return;
    const next=text.trim();
    setText(undefined);
    onChange(next===''?undefined:next);
  }
  return <div className="lk-affixed"><input className="lk-input" aria-label={label} type={shape.type==='date'?'date':'text'} placeholder="Value"
    value={text??String(value??'')} onChange={event=>setText(event.target.value)} onBlur={save} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/>{shape.unit&&<span>{shape.unit}</span>}</div>;
}
// One side of a comparison: a value of the process, a field of a record, or a constant.
export function OperandPicker({label,value,onChange,variables,names,subject,fixed,compact,other}:{
  label:string,value?:Operand,onChange:(value?:Operand)=>void,variables:Variable[],names:Lookup,subject?:string,fixed?:boolean,compact?:boolean,other?:Shape
}){
  const {project}=useSchema();
  const [asking,ask]=useState<'field'|'completed'|'rank'>();
  const mode=!value?'':'input' in value?'v:'+value.input:'field' in value?value.field.ref==='subject'?'subject':'field':'completed' in value?'completed':'rank' in value?'rank':'fixed';
  const options=[...fixed?[{id:'fixed',name:'A fixed value'}]:[],...variables.map(item=>({id:'v:'+item.key,name:item.name??item.key,detail:'Value of this process'})),
    ...subject?[{id:'subject',name:'A property of who it runs for'}]:[],{id:'field',name:'A property of a record…'},{id:'completed',name:'Another process is completed…'},{id:'rank',name:'Rank of a skill…'}];
  function choose(next:string){
    if(next.startsWith('v:'))onChange({input:next.slice(2)});
    else if(next==='fixed')onChange(other?.type==='boolean'?{value:true,type:'boolean'}:undefined);
    else if(next==='subject')onChange({field:{ref:'subject',path:names.fieldsFor('subject')[0]?.field.key??'name'}});
    else ask(next as 'field');
  }
  const target:Ref|'subject'|undefined=value&&'field' in value?value.field.ref:undefined;
  // A plain amount is the usual case, so it needs no line of its own that says so.
  const plain=compact&&fixed&&(mode==='fixed'||mode==='');
  return <div className="lw-operand" data-plain={plain||undefined}>
    {!plain&&<Combobox label={label} value={mode} placeholder="Choose what to compare" options={mode==='field'||mode==='completed'||mode==='rank'?options.map(item=>item.id===mode?{...item,name:mode==='field'?names.record((target as Ref).id)??'A record':tell(value,names)+(mode==='completed'?' is completed':', rank')}:item):options} onChange={choose}/>}
    {target&&<Combobox label={label+' property'} value={(value as {field:{path:string}}).field.path} options={names.fieldsFor(target).map(({field})=>({id:field.key,name:field.name}))} onChange={path=>onChange({field:{ref:target,path}})}/>}
    {fixed&&(mode==='fixed'||mode==='')&&<ValueInput label={label+' value'} shape={other??{}} value={(value as {value?:unknown}|undefined)?.value}
      onChange={next=>onChange(next===undefined?undefined:{value:next,...other?.type&&other.type!=='enum'?{type:other.type}:{},...other?.unit?{unit:other.unit}:{}})}/>}
    {plain&&<Menu label={label+', take it from'} icon={<Ellipsis size={15}/>} commands={options.slice(1).map(item=>({name:item.name,run:()=>choose(item.id)}))}/>}
    {asking&&<Asking kind={asking} project={project} names={names} close={()=>ask(undefined)} pick={onChange}/>}
  </div>;
}
function Asking({kind,project,names,close,pick}:{kind:'field'|'completed'|'rank',project:string,names:Lookup,close:()=>void,pick:(value:Operand)=>void}){
  const {client}=useSchema();
  return <RecordPicker single role={kind==='completed'?'scenario':kind==='rank'?'rank':undefined} title={kind==='field'?'Choose a record':kind==='completed'?'Choose a process':'Choose a skill'} close={close} onPick={async([id])=>{
    if(kind==='completed'){pick({completed:{project,id}});return}
    if(!client)return;
    const {item}=await client.query({type:'get',ref:{project,id}});
    if(kind==='rank'){if(item.parent)pick({rank:{tree:{project,id:item.parent},node:id}});return}
    const {items}=await client.query({type:'editFields',owner:item.category!});
    if(items.length)pick({field:{ref:{project,id},path:items[0].field.key}});
  }}/>;
}

export function ConditionEditor({label,value,onChange,variables,names,subject,empty='Add a condition'}:{
  label:string,value?:unknown,onChange:(value?:Expr)=>void,variables:Variable[],names:Lookup,subject?:string,empty?:string
}){
  // A row that is not finished stays here and is not written as a rule yet.
  const [draft,setDraft]=useState<{rows:Expr[],op:Group['op'],over:string}>();
  const saved=JSON.stringify(value)??'';
  const rows=draft&&draft.over===saved?draft.rows:isGroup(value)?value.of:value?[value as Expr]:[];
  const op=draft&&draft.over===saved?draft.op:isGroup(value)?value.op:'all';
  function commit(next:Expr[],how=op){
    const complete=(item:Expr)=>isGroup(item)||!!item.op&&!!item.left&&!!item.right;
    if(next.every(complete)){setDraft(undefined);onChange(!next.length?undefined:next.length===1?next[0]:{op:how,of:next})}
    else setDraft({rows:next,op:how,over:saved});
  }
  const put=(at:number,item:Expr)=>commit(rows.map((row,i)=>i===at?item:row));
  return <div className="lw-condition" role="group" aria-label={label}>
    {rows.length>1&&<RadioGroup segmented label={label+' match'} options={[{id:'all',name:'All of these'},{id:'any',name:'Any of these'}]} value={op} onChange={next=>commit(rows,next as Group['op'])}/>}
    {rows.map((row,at)=>{
      const name='Condition '+(at+1);
      if(isGroup(row))return <div key={at} className="lw-nested"><ConditionEditor label={name} value={row} onChange={next=>next?put(at,next):commit(rows.filter((_,i)=>i!==at))} {...{variables,names,subject}}/></div>;
      const left=shapeOf(row.left,names);
      return <div key={at} className="lw-row"><OperandPicker label={name} value={row.left} {...{variables,names,subject}} onChange={next=>{
          const shape=shapeOf(next,names),same=shape.type===left.type&&shape.unit===left.unit;
          put(at,{op:ordered(shape.type)?row.op:'eq',left:next,right:next&&'completed' in next?{value:true}:same?row.right:undefined});
        }}/>
        <Button variant="icon" aria-label={'Remove '+name.toLowerCase()} title="Remove" onClick={()=>commit(rows.filter((_,i)=>i!==at))}><X size={14}/></Button>
        {row.left&&'completed' in row.left?<Combobox label={name+' value'} value={String((row.right as {value?:unknown}|undefined)?.value??true)} options={[{id:'true',name:'Yes'},{id:'false',name:'Not yet'}]} onChange={next=>put(at,{...row,right:{value:next==='true'}})}/>:
          row.left&&<div className="lw-compare"><Combobox label={name+' comparison'} value={row.op} options={comparisons.filter(item=>item.id==='eq'||ordered(left.type)).map(({id,name})=>({id,name}))} onChange={next=>put(at,{...row,op:next})}/>
          <OperandPicker fixed compact label={name+' other side'} value={row.right} other={left} {...{variables,names,subject}} onChange={right=>put(at,{...row,right})}/></div>}
      </div>;
    })}
    <Button onClick={()=>commit([...rows,{op:'eq'} as Compare])}><Plus size={14}/>{rows.length?'Add another':empty}</Button>
  </div>;
}
export const SubjectCategory=({value,onChange}:{value?:string,onChange:(id?:string)=>void})=><div className="lw-subject"><DefinitionPicker label="Runs for" kind="category" value={value} placeholder="Nobody in particular" onChange={onChange}/>
  {value&&<Button variant="icon" aria-label="Clear Runs for" title="Clear" onClick={()=>onChange(undefined)}><X size={14}/></Button>}</div>;
