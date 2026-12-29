import { useId, useState, type ReactNode } from 'react';
import { BadgeCheck, CircleAlert, Inbox, ListChecks, LockKeyhole, Timer, WifiOff } from 'lucide-react';
import { Combobox, Field, Pager, pageSize, pageStart, Weight, type Option } from './Controls';
import { Checkbox } from './Inputs';

export { Grid, TextCell, type GridColumn, type GridProps } from './Grid';
export { ColumnGrid, validateColumn, type Column, type ColumnPatch } from './ColumnGrid';
export { Tree, type Branch } from './Patterns';

export type Edge = {type:string, target:string, weight:string};
export function EdgeEditor({types,targets,value,onChange,children}:{
  types:Option[], targets:Option[], value:Edge, onChange:(edge:Edge)=>void, children?:ReactNode
}) {
  const id = useId();
  return <div role="group" aria-label="Edit relation">
    <Field label="Relation" htmlFor={id+'-type'}>
      <Combobox id={id+'-type'} label="Relation" options={types} value={value.type}
        onChange={type=>onChange({...value,type})}/>
    </Field>
    <Field label="Target" htmlFor={id+'-target'}>
      <Combobox id={id+'-target'} label="Target" options={targets} value={value.target}
        onChange={target=>onChange({...value,target})}/>
    </Field>
    <Field label="Weight">
      <Weight value={value.weight} onChange={weight=>onChange({...value,weight})}/>
    </Field>
    {children}
  </div>;
}

export function GraphLegend({options,value,onChange}:{
  options:Option[], value:string[], onChange:(visible:string[])=>void
}) {
  const [page,setPage] = useState(0);
  const offset = Math.min(page,pageStart(options.length-1));
  return <div className="lk-legend" role="group" aria-label="Graph legend">
    {options.slice(offset,offset+pageSize).map(({id,name,color})=><div key={id}>
      {color && <span className="lk-swatch" style={{backgroundColor:color}}/>}
      <Checkbox label={name} checked={value.includes(id)}
        onChange={show=>onChange(show?[...value,id]:value.filter(item=>item!==id))}/>
    </div>)}
    <Pager label="categories" offset={offset} total={options.length} onChange={setPage}/>
  </div>;
}

const icons = {
  Ready:BadgeCheck,Loading:ListChecks,Empty:Inbox,Offline:WifiOff,
  Stale:Timer,Forbidden:LockKeyhole,Error:CircleAlert
};
export type FeedbackState = keyof typeof icons;
export function Feedback({state,children,progress,progressLabel='Loading'}:{
  state:FeedbackState, children:ReactNode, progress?:number, progressLabel?:string
}) {
  const Icon = icons[state];
  return <>
    <div className="lk-status" data-state={state} role={state==='Error' || state==='Forbidden'?'alert':'status'}>
      <Icon size={17}/><span><strong>{state}</strong> · {children}</span>
    </div>
    {state==='Loading' && <div className="lk-loading">
      <progress aria-label={progressLabel} value={progress} max={100}/>
      <div className="lk-skeleton" aria-hidden="true"/>
    </div>}
  </>;
}
