import {useMemo,useState,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,Trash2} from 'lucide-react';
import {Button,Field,MultiSelect} from '../kit/Controls';
import {Checkbox,NumberInput,RadioGroup} from '../kit/Inputs';
import {SidePanel} from '../entities/SidePanel';
import {DefinitionPicker,Select} from '../schema/controls';
import {Filters} from '../views/TableTools';
import {dateFields,laneFields} from '../views/scheduleModel';
import {useColumns} from '../views/Schedule';
import {usePages} from '../pages/data';
import type {Widget,WidgetKind} from '../pages/types';
import type {Rule} from '../views/tableConfig';
import {choiceFields,complete,kindNames,lacks,numberFields,predicateOf,resized,rulesFrom,shownFields,widthOf,widths} from './widgets';

const sizes:Record<number,string>={3:'¼',4:'⅓',6:'½',8:'⅔',12:'Full'};
// Everything about one widget. The widget itself, behind the panel, is the preview.
export function WidgetEditor({widget,title,page,icon,first,last,change,move,remove,close}:{
  widget:Widget,title:string,page:string,icon:ReactNode,first:boolean,last:boolean,change:(next:Widget)=>void,move:(by:number)=>void,remove:()=>void,close:()=>void
}){
  const {category,outbox,connector}=widget.binding,own=!outbox&&!connector;
  const {columns,ready}=useColumns(category),pages=usePages().items.filter(entry=>entry.ref.id!==page);
  const names=(list:typeof columns)=>list.map(column=>({id:column.key,name:column.label}));
  const set=(next:Partial<Widget>)=>{
    const all={...widget,...next} as Record<string,unknown>;
    for(const key of Object.keys(all))if(all[key]===undefined||all[key]==='')delete all[key];
    change(all as Widget);
  };
  // A half-written condition lives here until it means something.
  const stored=useMemo(()=>rulesFrom(widget.predicate,columns),[JSON.stringify(widget.predicate),columns]);
  const [open,setOpen]=useState<Rule[]>();
  const rules=open??stored.rules;
  const limits=widget.threshold??{},limit=(next:typeof limits)=>{
    const {warn,critical}={...limits,...next},below={...limits,...next}.below;
    set({threshold:warn===undefined&&critical===undefined?undefined:{...warn!==undefined&&{warn},...critical!==undefined&&{critical},...below&&{below}}});
  };
  const missing=ready||!category?lacks(widget):undefined,options=columns.find(column=>column.key===widget.field)?.definition?.options?.map(option=>typeof option==='string'?{id:option,name:option}:{id:option.key,name:option.name??option.key})??[];
  const goal=widget.destination?'sheet' in widget.destination?widget.destination.sheet.id:widget.destination.ref.id:'';
  return <SidePanel label="Widget settings" kind="Widget" icon={icon} name={title} noun="Widget name" rename={name=>set({title:name})} close={close}
    actions={<><Button variant="icon" aria-label="Move earlier" title="Move earlier" disabled={first} onClick={()=>move(-1)}><ArrowUp size={16}/></Button>
      <Button variant="icon" aria-label="Move later" title="Move later" disabled={last} onClick={()=>move(1)}><ArrowDown size={16}/></Button>
      <Button variant="icon" aria-label="Delete widget" title="Delete widget" onClick={remove}><Trash2 size={16}/></Button></>}>
    <div className="lw-form">
      {own&&<><DefinitionPicker label="Records" kind="category" value={category} placeholder="Choose a category" onChange={next=>set({binding:{category:next},predicate:undefined,title:undefined})}/>
        <Select label="Show as" value={widget.kind} options={(Object.keys(kindNames) as WidgetKind[]).filter(kind=>kind!=='graph'||widget.kind==='graph').map(kind=>({id:kind,name:kindNames[kind]}))} onChange={kind=>change(complete({...widget,kind:kind as WidgetKind},columns))}/></>}
      {missing&&!!category&&<p role="status" className="lw-note"><span>{missing}</span></p>}
      {ready&&own&&<>
        {widget.kind==='sum'&&<Select label="Add up" value={widget.field} options={names(numberFields(columns))} onChange={field=>set({field})}/>}
        {(widget.kind==='sum'||widget.kind==='status')&&<Select label="Divide by" value={widget.group??''} options={[...widget.kind==='sum'?[{id:'',name:'Do not divide'}]:[],...names(laneFields(columns))]} onChange={group=>set({group})}/>}
        {widget.kind==='trend'&&<><Select label="Date" value={widget.date} options={names(dateFields(columns))} onChange={date=>set({date})}/>
          <Select label="Measure" value={widget.field??''} options={[{id:'',name:'Number of records'},...names(numberFields(columns))]} onChange={field=>set({field})}/>
          <Field label="Step"><RadioGroup segmented label="Step" value={widget.interval??'month'} options={[{id:'day',name:'Day'},{id:'week',name:'Week'},{id:'month',name:'Month'},{id:'year',name:'Year'}]} onChange={interval=>set({interval:interval as Widget['interval']})}/></Field></>}
        {widget.kind==='approvals'&&!!widget.field&&<><Select label="Decision is kept in" value={widget.field} options={names(choiceFields(columns))} onChange={field=>change(complete({...widget,field,pending:undefined,decisions:undefined},columns))}/>
          <Field label="Waiting means"><MultiSelect label="Waiting means" value={widget.pending??[]} options={options} onChange={pending=>{if(pending.length)change(complete({...widget,pending},columns))}}/></Field>
          {widget.decisions&&<div className="lw-pair"><Select label="Yes" value={widget.decisions.approve} options={options.filter(option=>!widget.pending?.includes(option.id))} onChange={approve=>set({decisions:{...widget.decisions!,approve}})}/>
            <Select label="No" value={widget.decisions.reject} options={options.filter(option=>!widget.pending?.includes(option.id))} onChange={reject=>set({decisions:{...widget.decisions!,reject}})}/></div>}</>}
        {(widget.kind==='list'||widget.kind==='approvals')&&<Field label="Columns"><MultiSelect label="Columns" placeholder="Only names" value={widget.columns??[]} options={names(shownFields(columns).filter(column=>column.key!==widget.field))} onChange={next=>set({columns:next.slice(0,6)})}/></Field>}
        {widget.kind==='list'&&<div className="lw-pair"><Select label="Sort by" value={widget.sort?.field??''} options={[{id:'',name:'As in the project'},{id:'name',name:'Name'},...names(shownFields(columns))]} onChange={field=>set({sort:field?{field,descending:widget.sort?.descending}:undefined})}/>
          {widget.sort&&<Select label="Order" value={widget.sort.descending?'down':'up'} options={[{id:'up',name:'Lowest first'},{id:'down',name:'Highest first'}]} onChange={order=>set({sort:{field:widget.sort!.field,...order==='down'&&{descending:true}}})}/>}</div>}
        <Field label="Only these records"><div className="lw-filter"><Filters fields={columns} rules={rules} change={next=>{setOpen(next);const predicate=predicateOf(next,stored.rest);if(JSON.stringify(predicate)!==JSON.stringify(widget.predicate))set({predicate})}}/>
          <small className="lw-muted">{rules.length?rules.length===1?'One condition':rules.length+' conditions':'Every record'}{stored.rest.length?', plus a condition made elsewhere':''}</small></div></Field>
      </>}
      {(widget.kind==='count'||widget.kind==='sum')&&<Field label="Warn me"><div className="lw-pair"><div><small>{limits.below?'Attention at or below':'Attention from'}</small><NumberInput label={limits.below?'Attention at or below':'Attention from'} mode="decimal" step="1" value={limits.warn===undefined?'':String(limits.warn)} onChange={text=>limit({warn:numberOf(text)})}/></div>
        <div><small>{limits.below?'Critical at or below':'Critical from'}</small><NumberInput label={limits.below?'Critical at or below':'Critical from'} mode="decimal" step="1" value={limits.critical===undefined?'':String(limits.critical)} onChange={text=>limit({critical:numberOf(text)})}/></div></div>
        {widget.threshold&&<Checkbox label="A low number is the problem" checked={!!limits.below} onChange={below=>limit({below})}/>}</Field>}
      <Field label="Width"><RadioGroup segmented label="Width" value={String(widthOf(widget))} options={widths.map(width=>({id:String(width),name:sizes[width]}))} onChange={width=>change(resized(widget,+width))}/></Field>
      {!!pages.length&&<Select label="Leads to" value={goal} options={[{id:'',name:'Nothing'},...pages.map(entry=>({id:entry.ref.id,name:entry.name}))]} onChange={id=>{
        const entry=pages.find(entry=>entry.ref.id===id);
        set({destination:!entry?undefined:['graph','dashboard','board','timeline'].includes(entry.mode)?{sheet:entry.ref}:{ref:entry.ref}});
      }}/>}
    </div>
  </SidePanel>;
}
const numberOf=(text:string)=>{const value=Number(text.trim().replace(',','.'));return text.trim()&&Number.isFinite(value)?value:undefined};
