import {useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {CalendarDays,CheckSquare,CircleDot,Hash,Link2,List,RotateCcw,Type} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {Checkbox} from '../kit/Inputs';
import {optionKey,optionName,type Attribute,type Definition} from '../schema/model';
import type {EditField,Value} from '../host';
import type {useAttributes} from '../presentations/data';
import {resolveType} from './Fields';

export const kinds={text:['Text',Type],number:['Numbers',Hash],check:['Yes / no',CheckSquare],choice:['Choices',CircleDot],
  date:['Dates',CalendarDays],link:['Links',Link2],list:['Lists',List]} as const;
const single:Record<keyof typeof kinds,string>={text:'Text',number:'Number',check:'Yes / no',choice:'Choice',date:'Date',link:'Link',list:'List'};
export type Kind=keyof typeof kinds;
export const kindOf=(type:string):Kind=>['integer','decimal','number'].includes(type)?'number':type==='boolean'?'check':type==='enum'?'choice':
  type==='date'||type==='datetime'?'date':type==='reference'?'link':['list','map','composite'].includes(type)?'list':'text';

// What the typed text means for this field. Undefined clears the value.
export function readCell(raw:string,field:Pick<Attribute,'type'|'min'|'max'|'precision'|'required'>):{value?:unknown,error?:string}{
  const text=raw.trim();
  if(!text)return field.required?{error:'A value is required.'}:{};
  if(field.type==='integer'||field.type==='number'){
    const value=Number(text.replace(',','.'));
    if(!Number.isFinite(value))return {error:'Enter a number.'};
    if(field.type==='integer'&&!Number.isInteger(value))return {error:'Enter a whole number.'};
    if(field.min!==undefined&&value<Number(field.min))return {error:'The lowest value is '+field.min+'.'};
    if(field.max!==undefined&&value>Number(field.max))return {error:'The highest value is '+field.max+'.'};
    return {value};
  }
  if(field.type==='decimal'){
    const value=text.replace(',','.');
    if(!/^-?\d+(?:\.\d+)?$/.test(value))return {error:'Enter a number.'};
    if(field.precision!==undefined&&(value.split('.')[1]?.length??0)>field.precision)return {error:'Use up to '+field.precision+' digits after the point.'};
    return {value};
  }
  return {value:raw};
}

type Item=EditField;
export function PropertyTable({items,refId,types,attributes,wide,show,open}:{
  items:Item[],refId:string,types:Record<string,Definition>,attributes:ReturnType<typeof useAttributes>,wide:boolean,
  show:(item:Item,value?:Value)=>ReactNode,open:(key:string)=>void
}){
  const [kind,choose]=useState<Kind>();
  const [changed,only]=useState(false);
  const [cell,edit]=useState<{key:string,raw:string,error?:string}>();
  const table=useRef<HTMLTableElement>(null);
  const rows=items.map(item=>{
    const field={...item.field,...resolveType(item.field,types)} as Attribute;
    return {item,field,kind:kindOf(field.type),value:item.values[refId] as Value|undefined};
  });
  const present=(Object.keys(kinds) as Kind[]).filter(id=>rows.some(row=>row.kind===id));
  const own=rows.filter(row=>row.value?.explicit).length;
  const active=kind&&present.includes(kind)?kind:undefined;
  const visible=rows.filter(row=>(!active||row.kind===active)&&(!changed||!own||row.value?.explicit));
  const cellOf=(key?:string)=>Array.from(table.current?.querySelectorAll<HTMLElement>('[data-prop]')??[]).find(node=>node.dataset.prop===key);
  async function save(key:string,value:unknown){
    try{await attributes.set(key,value);edit(current=>current?.key===key?undefined:current)}
    catch(e){edit({key,raw:String(value??''),error:(e as Error).message})}
  }
  function finish(field:Attribute,before:string,next?:string){
    if(!cell||cell.key!==field.key)return;
    if(cell.raw!==before){
      const result=readCell(cell.raw,field);
      if(result.error){edit({...cell,error:result.error});return}
      void save(field.key,result.value);
    }
    edit(undefined);
    if(next)requestAnimationFrame(()=>cellOf(next)?.focus());
  }
  function control({item,field,value}:typeof rows[number],index:number){
    const {key,name}=field,raw=value?.shared?item.resolvedDefault??field.default:value?.value;
    const text=typeof raw==='string'||typeof raw==='number'?String(raw):'';
    const direct=attributes.editable&&value?.state!=='needs_review';
    if(cell?.key===key){
      const move=(e:KeyboardEvent)=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Enter'){e.preventDefault();finish(field,text,visible[index+1]?.field.key??key)}
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();edit(undefined);requestAnimationFrame(()=>cellOf(key)?.focus())}
      };
      return <><input autoFocus className="lk-input" aria-label={name} aria-invalid={!!cell.error} value={cell.raw} type={field.type==='date'?'date':'text'}
        inputMode={kindOf(field.type)==='number'?'decimal':undefined} onFocus={e=>{if(e.target.type==='text')e.target.select()}}
        onChange={e=>edit({key,raw:e.target.value})} onBlur={()=>finish(field,text)} onKeyDown={move}/>
        {cell.error&&<div role="alert" className="lk-error">{cell.error}</div>}</>;
    }
    if(direct&&field.type==='boolean')return <Checkbox hideLabel label={name} checked={raw===true} mixed={raw===undefined} onChange={next=>void save(key,next)}/>;
    if(direct&&field.options)return <Combobox label={name} value={text} options={field.options.map(o=>({id:optionKey(o),name:optionName(o)}))}
      onChange={next=>void save(key,next)}/>;
    const shown=show(item,value);
    if(!direct||kindOf(field.type)==='link'&&raw!==undefined)return shown;
    const typed=['text','url','date','integer','number','decimal'].includes(field.type)&&!/\n/.test(text);
    return <button type="button" className="lp-cell" data-prop={key} aria-label={'Edit '+name} onClick={()=>typed?edit({key,raw:text}):open(key)}
      onKeyDown={e=>{
        const next=e.key==='ArrowDown'?visible[index+1]:e.key==='ArrowUp'?visible[index-1]:undefined;
        if(next){e.preventDefault();cellOf(next.field.key)?.focus()}
        // Typing replaces the value, as in any spreadsheet.
        else if(typed&&field.type!=='date'&&e.key.length===1&&e.key!==' '&&!e.metaKey&&!e.ctrlKey&&!e.altKey){e.preventDefault();edit({key,raw:e.key})}
      }}>{shown}</button>;
  }
  return <>
    {rows.length>5&&(present.length>1||!!own&&own<rows.length)&&<div className="lp-kinds" role="group" aria-label="Filter properties">
      <Button aria-pressed={!active} onClick={()=>choose(undefined)}>All</Button>
      {present.length>1&&present.map(id=><Button key={id} aria-pressed={active===id} onClick={()=>choose(active===id?undefined:id)}>
        {kinds[id][0]}<small>{rows.filter(row=>row.kind===id).length}</small></Button>)}
      {!!own&&own<rows.length&&<Button aria-pressed={changed} title="Hide values that come from the category" onClick={()=>only(!changed)}>Set here<small>{own}</small></Button>}
    </div>}
    <table className="lp-props" aria-label="Properties" ref={table}>
      <thead><tr><th>Name</th><th>Value</th>{wide&&<><th>Type</th><th>Source</th></>}<th/></tr></thead>
      <tbody>{visible.map((row,index)=>{
        const {field,item,value}=row,[label,Icon]=kinds[row.kind];
        return <tr key={field.key} data-default={!value?.explicit||undefined}>
          <th scope="row"><Icon size={14} aria-label={label}/><span>{field.name}</span></th>
          <td>{control(row,index)}</td>
          {wide&&<><td><small>{single[row.kind]}</small></td><td><small title={'Defined in '+item.origin}>{value?.explicit?'Set here':value?.value!==undefined||value?.shared?'Default':'Empty'}</small></td></>}
          <td>{value?.explicit&&attributes.editable&&!field.required&&<Button variant="icon" aria-label={'Reset '+field.name}
            title={field.default!==undefined?'Use the default':'Clear the value'} onClick={()=>void save(field.key,undefined)}><RotateCcw size={13}/></Button>}</td>
        </tr>;
      })}</tbody>
    </table>
  </>;
}
