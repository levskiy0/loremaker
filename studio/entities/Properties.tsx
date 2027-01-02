import {caretAt} from './inline';
import {Fragment,useEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {CalendarDays,CheckSquare,CircleDot,Hash,Link2,List,Paperclip,Pencil,RotateCcw,Type} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {Checkbox,Stepper} from '../kit/Inputs';
import type {EditField,Value} from '../host';
import type {useAttributes} from '../presentations/data';
import {Reference,resolveType} from './Fields';
import {descriptor,optionKey,optionName,type Attribute,type Definition} from '../schema/model';
import {useSchema} from '../schema/controls';
import type {Ref} from '../host';
import {ValueEdit} from './Direct';
import {PlainText,usePlainText} from './PlainText';
import {useWorkspace} from './data';
import {FileValue,isFile} from './FileValue';
import type {Asset} from '../pages/types';
import {listCategory,useChoices} from './choices';

export const kinds={text:['Text',Type],number:['Numbers',Hash],check:['Yes / no',CheckSquare],choice:['Choices',CircleDot],
  date:['Dates',CalendarDays],link:['Links',Link2],file:['Files',Paperclip],list:['Lists',List]} as const;
const single:Record<keyof typeof kinds,string>={text:'Text',number:'Number',check:'Yes / no',choice:'Choice',date:'Date',link:'Link',file:'File',list:'List'};
export type Kind=keyof typeof kinds;
export const kindOf=(type:string):Kind=>['integer','decimal','number'].includes(type)?'number':type==='boolean'?'check':type==='enum'?'choice':
  type==='date'||type==='datetime'?'date':type==='reference'?'link':type==='image'||type==='file'?'file':['list','map','composite'].includes(type)?'list':'text';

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
// A record, or the person's own words in its place.
type Link=Ref|string;
const keyOfLink=(link:Link)=>typeof link==='string'?'“'+link:link.project+'/'+link.id;
export function PropertyTable({items,refId,types,attributes,wide,show,focus,ask,lead,label:title='Properties'}:{
  // Rows that stand before the properties, in the same columns.
  lead?:ReactNode,label?:string,
  items:Item[],refId:string,types:Record<string,Definition>,attributes:Pick<ReturnType<typeof useAttributes>,'editable'|'set'>,wide:boolean,
  show:(item:Item,value?:Value)=>ReactNode,focus?:string,ask?:number
}){
  const [kind,choose]=useState<Kind>();
  const [changed,only]=useState(false);
  const [cell,edit]=useState<{key:string,raw:string,error?:string}>();
  const table=useRef<HTMLTableElement>(null);
  const lists=useChoices();
  usePlainText(attributes.editable);
  const {notice,undone,onSelect,openWorkspace}=useWorkspace(),{project}=useSchema();
  const [opened,open]=useState<string>();
  const [ahead,setAhead]=useState<Record<string,{value:unknown,over:string[]}>>({});
  const flat=(value?:Value)=>JSON.stringify([value?.explicit,value?.value])??'';
  const rows=items.map(item=>{
    const field={...item.field,...resolveType(item.field,types)} as Attribute;
    return {item,field,kind:kindOf(field.type),value:current(item)};
  });
  const signature=items.map(item=>flat(item.values[refId] as Value|undefined)).join();
  useEffect(()=>{setAhead(old=>{
    const kept=Object.entries(old).filter(([key,{over}])=>items.some(item=>item.field.key===key&&over.includes(flat(item.values[refId] as Value|undefined))));
    return kept.length===Object.keys(old).length?old:Object.fromEntries(kept);
  })},[signature]);
  useEffect(()=>setAhead({}),[undone]);
  // A saved value stays on screen while the project prepares its new revision.
  function current(item:Item):Value|undefined{
    const value=item.values[refId] as Value|undefined,next=ahead[item.field.key];
    if(!next||!next.over.includes(flat(value)))return value;
    return next.value===undefined||next.value===''?{state:item.field.default!==undefined?'valid':'unset',explicit:false,value:item.field.default} as Value:
      {state:'valid',explicit:true,value:next.value} as Value;
  }
  useEffect(()=>{
    const row=rows.find(row=>row.field.key===focus);
    if(!row||!attributes.editable)return;
    choose(undefined);only(false);
    if(direct(row))edit({key:row.field.key,raw:plain(row)});
    else if(row.field.type==='boolean'||row.field.options)requestAnimationFrame(()=>table.current?.querySelector<HTMLElement>('[data-row="'+CSS.escape(row.field.key)+'"] :is(input,button)')?.focus());
    else open(row.field.key);
  },[ask,items.length]);
  const present=(Object.keys(kinds) as Kind[]).filter(id=>rows.some(row=>row.kind===id));
  const own=rows.filter(row=>row.value?.explicit).length;
  const active=kind&&present.includes(kind)?kind:undefined;
  const visible=rows.filter(row=>(!active||row.kind===active)&&(!changed||!own||row.value?.explicit));
  const cellOf=(key?:string)=>Array.from(table.current?.querySelectorAll<HTMLElement>('[data-prop]')??[]).find(node=>node.dataset.prop===key);
  // A frame later the person may be typing in another field already. That one keeps the focus.
  const returnTo=(key:string)=>requestAnimationFrame(()=>{if(!document.activeElement?.closest('input,textarea,.tiptap'))cellOf(key)?.focus()});
  type Row=typeof rows[number];
  const plain=({item,field,value}:Row)=>{
    const raw=value?.shared?item.resolvedDefault??field.default:value?.value;
    return typeof raw==='string'||typeof raw==='number'?String(raw):'';
  };
  const caret=useRef<number>(undefined);
  // Plain text is typed right in the cell. The rest opens below.
  const direct=(row:Row)=>['text','url','date','integer','number','decimal'].includes(row.field.type)&&!row.field.options&&
    row.value?.state!=='needs_review'&&!/\bjson\b/i.test(row.field.name);
  async function save(key:string,value:unknown,text=false){
    const item=items.find(item=>item.field.key===key)!;
    // After two quick edits the project first tells about the earlier one. That
    // is old news as well, and must not take the place of the later value.
    const over=[flat(item.values[refId] as Value|undefined),flat(current(item))];
    setAhead(old=>({...old,[key]:{value,over:[...old[key]?.over??[],...over]}}));
    try{await attributes.set(key,value)}
    catch(e){
      setAhead(old=>{const {[key]:_,...rest}=old;return rest});
      if(text)edit({key,raw:String(value??''),error:(e as Error).message});else notice((e as Error).message);
    }
  }
  // One link or a row of them, changed right where they stand.
  const linksOf=(field:Attribute)=>field.type==='reference'?{target:field.target,many:false,open:field.open}:
    field.type==='list'&&descriptor(field.items).type==='reference'?{target:descriptor(field.items).target,many:true,open:descriptor(field.items).open}:undefined;
  function chips({item,field,value}:Row,raw:unknown){
    const {target,many,open:free}=linksOf(field)!,refs=(many?Array.isArray(raw)?raw:[]:raw===undefined?[]:[raw]) as Link[];
    const put=(next:Link[])=>void save(field.key,many?next.length||field.required?next:undefined:next[0]);
    const same=(a:Link,b:Link)=>keyOfLink(a)===keyOfLink(b),into=listCategory(target);
    // A new record of the list is made on the spot and chosen at once.
    const own=(choose:(next:Link)=>void)=>({...free&&{use:choose},...into&&{add:(name:string)=>void lists.addRecord(into,name).then(choose,(e:Error)=>notice(e.message))},edit:()=>lists.setUp(item)});
    const replace=(at:number)=>(next?:Link)=>{if(next)put(refs.map((old,i)=>i===at?next:old).filter((item,i,all)=>all.findIndex(other=>same(item,other))===i))};
    const append=(next?:Link)=>{if(next&&!refs.some(ref=>same(ref,next)))put([...refs,next])};
    const elsewhere=()=>open(field.key),visit=(ref:Ref)=>ref.project===project?ref.id!==project&&onSelect(ref.id):openWorkspace(ref);
    return <div className="lk-tags lp-links-cell">{refs.map((ref,at)=><Reference key={many?keyOfLink(ref):'only'} label={many?field.name+' '+(at+1):field.name} value={typeof ref==='string'?undefined:ref} words={typeof ref==='string'?ref:undefined} target={target}
        own={own(replace(at))} onChange={replace(at)}
        chip={{elsewhere,muted:!value?.explicit,open:()=>{if(typeof ref!=='string')visit(ref)},...value?.explicit&&(many||!field.required)&&{clear:()=>put(refs.filter((_,i)=>i!==at))}}}/>)}
      {(many||!refs.length)&&<Reference key="add" label={many?'Add to '+field.name:field.name} placeholder={many?'+ Add':'+ Choose'} target={target} chip={{elsewhere}}
        own={own(append)} onChange={append}/>}</div>;
  }
  function finish(field:Attribute,before:string,next?:string){
    if(!cell||cell.key!==field.key)return;
    if(cell.raw!==before){
      const result=readCell(cell.raw,field);
      if(result.error){edit({...cell,error:result.error});return}
      edit(undefined);
      void save(field.key,result.value,true);
    }else edit(undefined);
    if(next)returnTo(next);
  }
  // The same frame holds a number while it is read and while it is typed.
  function control(row:Row,index:number){
    const {field}=row,inner=body(row,index);
    if(kindOf(field.type)!=='number'||!direct(row)||!attributes.editable)return inner;
    const limit=(value?:string|number)=>value===undefined?undefined:Number(value),typed=cell?.key===field.key;
    return <><Stepper label={field.name} unit={typed?undefined:field.unit} min={limit(field.min)} max={limit(field.max)} value={typed?cell.raw:plain(row)} onStep={raw=>edit({key:field.key,raw})}>{inner}</Stepper>
      {typed&&cell.error&&<div role="alert" className="lk-error">{cell.error}</div>}</>;
  }
  function body(row:Row,index:number){
    const {item,field,value}=row;
    const {key,name}=field,raw=value?.shared?item.resolvedDefault??field.default:value?.value;
    const text=plain(row),typed=direct(row);
    const usable=attributes.editable&&value?.state!=='needs_review';
    if(cell?.key===key){
      const move=(e:KeyboardEvent)=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finish(field,text,visible[index+1]?.field.key??key)}
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();edit(undefined);returnTo(key)}
      };
      if(kindOf(field.type)==='text')return <><PlainText label={name} value={cell.raw} lines={field.type==='text'} invalid={!!cell.error} caret={cell.raw===text?caret.current:undefined}
          onChange={raw=>edit(now=>now?.key===key?{key,raw}:now)} onBlur={()=>finish(field,text)} onKeyDown={move}/>
        {cell.error&&<div role="alert" className="lk-error">{cell.error}</div>}</>;
      return <><input autoFocus className="lk-input" aria-label={name} aria-invalid={!!cell.error} value={cell.raw} type={field.type==='date'?'date':'text'}
        inputMode={kindOf(field.type)==='number'?'decimal':undefined} placeholder="—" onFocus={e=>{
          if(e.target.type!=='text')return;
          // The caret lands where the pointer was, and nothing else changes.
          const at=e.target.value===text&&caret.current!==undefined?Math.min(caret.current,text.length):e.target.value.length;
          caret.current=undefined;e.target.setSelectionRange(at,at)}}
        onChange={e=>edit({key,raw:e.target.value})} onBlur={()=>finish(field,text)} onKeyDown={move}/>
        {cell.error&&kindOf(field.type)!=='number'&&<div role="alert" className="lk-error">{cell.error}</div>}</>;
    }
    if(usable&&field.type==='boolean')return <Checkbox hideLabel label={name} checked={raw===true} mixed={raw===undefined} onChange={next=>void save(key,next)}/>;
    if(usable&&field.options)return <Combobox label={name} value={text} options={field.options.map(o=>({id:optionKey(o),name:optionName(o)}))}
      own={{...field.open&&{use:(next:string)=>void save(key,next)},add:next=>void lists.addOption(item,next).then(()=>save(key,next),(e:Error)=>notice(e.message)),edit:()=>lists.setUp(item)}} onChange={next=>void save(key,next)}/>;
    if(value?.state!=='needs_review'&&isFile(field.type))return <FileValue label={name} type={field.type as 'image'|'file'} value={raw as Asset|undefined}
      change={usable?next=>void save(key,next):undefined} required={field.required}/>;
    if(usable&&linksOf(field)&&opened!==key)return chips(row,raw);
    const shown=show(item,value);
    if(!usable)return shown;
    return <button type="button" className="lp-cell" data-prop={key} aria-label={'Edit '+name} onClick={e=>{caret.current=e.detail?caretAt(e.currentTarget,e.clientX,e.clientY):undefined;if(typed)edit({key,raw:text});else open(opened===key?undefined:key)}} aria-expanded={typed?undefined:opened===key}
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
    <div className="lp-frame" data-wide={wide||undefined}><table className="lp-props" aria-label={title} data-wide={wide||undefined} ref={table}>
      {!lead&&<thead><tr><th>Name</th><th>Value</th>{wide&&<><th>Type</th><th>Source</th></>}<th/></tr></thead>}
      <tbody>{lead}{visible.map((row,index)=>{
        const {field,item,value}=row,[label,Icon]=kinds[row.kind];
        const below=attributes.editable&&opened===field.key;
        return <Fragment key={field.key}><tr data-row={field.key} data-default={!value?.explicit||undefined}>
          <th scope="row"><Icon size={14} aria-label={label}/>{attributes.editable&&lists.available?<button type="button" className="lp-field" aria-label={'Set up '+field.name} title="Set up this field" onClick={()=>lists.setUp(item)}>{field.name}</button>:<span>{field.name}</span>}</th>
          <td>{control(row,index)}</td>
          {wide&&<><td><small>{single[row.kind]}</small></td><td><small title={'Defined in '+item.origin}>{value?.explicit?'Set here':value?.value!==undefined||value?.shared?'Default':'Empty'}</small></td></>}
          <td>{attributes.editable&&value?.state==='needs_review'&&<Button variant="icon" aria-label={'Change '+field.name} title="Change"
            aria-expanded={below} onClick={()=>open(below?undefined:field.key)}><Pencil size={13}/></Button>}
          {!linksOf(field)&&!isFile(field.type)&&value?.explicit&&attributes.editable&&!field.required&&<Button variant="icon" aria-label={'Reset '+field.name}
            title={field.default!==undefined?'Use the default':'Clear the value'} onClick={()=>void save(field.key,undefined)}><RotateCcw size={13}/></Button>}</td>
        </tr>
        {below&&<tr className="lp-open"><td colSpan={wide?5:3}><ValueEdit field={item.field} types={types}
          value={value?.state==='needs_review'?undefined:value?.value} save={next=>attributes.set(field.key,next)} close={()=>{
            // Saving takes a moment. By then another row may already be open.
            open(now=>now===field.key?undefined:now);
            requestAnimationFrame(()=>{if(document.activeElement===document.body)cellOf(field.key)?.focus()})}}/></td></tr>}
        </Fragment>;
      })}</tbody>
    </table></div>
  </>;
}
