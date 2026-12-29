import { useState } from 'react';
import { ArrowUpRight, CalendarDays, Fingerprint, Hash, KeyRound, Link2, ToggleLeft, Type } from 'lucide-react';
import { Button, Combobox, type Option } from './Controls';
import { Checkbox } from './Inputs';
import { Grid, TextCell, type GridColumn, type GridProps } from './Grid';

export type Column = {
  id:string, name:string, sqlType:string, key:string, defaultValue:string, nullable?:boolean, target:string,
  referenceLocked?:boolean
};
export type ColumnPatch = Partial<Omit<Column,'id'|'referenceLocked'>>;
type Props = Omit<GridProps<Column>,'columns'|'label'|'addLabel'> & {
  onEdit:(id:string,patch:ColumnPatch)=>void|string, targets:Option[],
  hidden?:(keyof ColumnPatch)[], types?:string[] | 'text', keyOptions?:Option[], keyLabel?:string,
  onOpen?:(id:string)=>void
};

const sqlTypes = ['uuid','integer','decimal','text','boolean','timestamp','date','json'];
const keys = [{id:'',name:'None'},{id:'PK',name:'PK'},{id:'FK',name:'FK'},{id:'UQ',name:'UQ'}];
const typeIcons = new Map([
  ['uuid',Fingerprint],['integer',Hash],['bigint',Hash],['decimal',Hash],['boolean',ToggleLeft],['timestamp',CalendarDays],['date',CalendarDays]
]);
function includeCurrent(options:Option[],id:string) {
  return options.some(o=>o.id===id)?options:[{id,name:id||'None'},...options];
}
function referenceOptions(targets:Option[]) {
  // An authored name can itself match a generated label or the clear action.
  const none = {id:'',name:'None'};
  const used = new Set([none.name]);
  return [none,...targets.map(target=>{
    let name = target.name;
    while (used.has(name)) name+=' · '+target.id;
    used.add(name);
    return {...target,name};
  })];
}
export function validateColumn(rows:Column[],id:string,patch:ColumnPatch) {
  if (patch.name===undefined) return;
  const name = patch.name.trim().toLowerCase();
  if (!name) return 'Name is required.';
  if (rows.some(row=>row.id!==id && row.name.trim().toLowerCase()===name)) return 'Name already in use.';
}

export function ColumnGrid({onEdit,targets:choices,hidden=[],types=sqlTypes,keyOptions=keys,keyLabel='Key',onOpen,...props}:Props) {
  const [error,setError] = useState<{id:string,field:string,message:string}>();
  const targets = referenceOptions(choices);
  function edit(row:Column,patch:ColumnPatch) {
    try {
      return validateColumn(props.rows,row.id,patch) || onEdit(row.id,patch);
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }
  function cell(row:Column,field:keyof ColumnPatch,content:React.ReactNode) {
    return <>{content}{error?.id===row.id && error.field===field &&
      <div className="lk-error" role="alert">{error.message}</div>}</>;
  }
  function change(row:Column,field:keyof ColumnPatch,patch:ColumnPatch) {
    const message = edit(row,patch);
    setError(message?{id:row.id,field,message}:undefined);
  }
  function reference(row:Column,compact=false) {
    const target = targets.find(t=>t.id===row.target);
    if (!target?.id || !onOpen || row.referenceLocked) return;
    const label = 'Open '+target.name+(compact?'':' from '+row.name);
    return <Button className="lk-fk" aria-label={label} title={label} onClick={()=>onOpen(target.id)}>
      <Link2 size={13}/>FK{compact && <span>{target.name}</span>}<ArrowUpRight size={13}/>
    </Button>;
  }
  const columns:GridColumn<Column>[] = [
    {id:'name',label:'Name',render:row=><>
      <div className="lk-grid-name">
        {onOpen && <Button variant="icon" className="lk-visit" aria-label={'Open '+row.name}
          title={'Open '+row.name} onClick={()=>onOpen(row.id)}><ArrowUpRight size={15}/></Button>}
        {props.compact && onOpen && <div className="lk-grid-keys">
          {row.key && <span className="lk-pk"><KeyRound size={12}/>{row.key}</span>}
          {reference(row,true)}
        </div>}
        <TextCell label={'Name for '+row.name} value={row.name} commit={name=>edit(row,{name})}/>
      </div>
    </>},
    {id:'sqlType',label:'Type',render:row=>{
      const type = row.sqlType.toLowerCase();
      const Icon = typeIcons.get(type) ?? Type;
      return cell(row,'sqlType',<div className="lk-typed" data-type={type}>
        <Icon size={15}/>
        {types==='text' ? <TextCell label={'Type for '+row.name} value={row.sqlType}
          placeholder="—" commit={sqlType=>edit(row,{sqlType})}/> :
          <Combobox label={'Type for '+row.name} value={row.sqlType}
            options={includeCurrent(types.map(id=>({id,name:id})),row.sqlType)}
            onChange={sqlType=>change(row,'sqlType',{sqlType})}/>}
      </div>);
    }},
    {id:'key',label:keyLabel,detail:true,render:row=>cell(row,'key',<div className="lk-key" data-key={row.key}>
      {row.key==='PK'?<KeyRound size={14}/>:row.key==='FK'?<Link2 size={14}/>:null}
      <Combobox label={'Key for '+row.name} options={includeCurrent(keyOptions,row.key)}
        value={row.key} onChange={key=>change(row,'key',{key})}/>
    </div>)},
    {id:'nullable',label:'Nullable',detail:true,render:row=>cell(row,'nullable',
      <Checkbox label={'Nullable for '+row.name} checked={!!row.nullable} mixed={row.nullable===undefined} hideLabel
        onChange={nullable=>change(row,'nullable',{nullable})}/>)},
    {id:'defaultValue',label:'Default',detail:true,render:row=><TextCell label={'Default for '+row.name}
      placeholder="—" value={row.defaultValue} commit={defaultValue=>edit(row,{defaultValue})}/>},
    {id:'target',label:'Reference',detail:true,render:row=>cell(row,'target',
      row.referenceLocked ? <Button onClick={()=>onOpen?.(row.id)}>Edit in entity</Button> :
      <div className="lk-reference">
        {!props.compact && reference(row)}
        <Combobox label={'Reference for '+row.name}
          options={includeCurrent(targets.filter(t=>t.id!==row.id || t.id===row.target),row.target)}
          value={row.target} onChange={target=>change(row,'target',{target})}/>
      </div>)}
  ];
  return <Grid {...props} label="columns" addLabel="Add column"
    detailLabel={onOpen?row=>'Details for column '+(props.rows.indexOf(row)+1):undefined}
    columns={columns.filter(c=>!hidden.includes(c.id as keyof ColumnPatch))}/>;
}
