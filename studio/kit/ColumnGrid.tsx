import { useState } from 'react';
import { CalendarDays, Fingerprint, Hash, KeyRound, Link2, ToggleLeft, Type } from 'lucide-react';
import { Combobox, type Option } from './Controls';
import { Checkbox } from './Inputs';
import { Grid, TextCell, type GridColumn, type GridProps } from './Grid';

export type Column = {
  id:string, name:string, sqlType:string, key:string, defaultValue:string, nullable:boolean, target:string
};
export type ColumnPatch = Partial<Omit<Column,'id'>>;
type Props = Omit<GridProps<Column>,'columns'|'label'|'addLabel'> & {
  onEdit:(id:string,patch:ColumnPatch)=>void|string, targets:Option[],
  hidden?:(keyof ColumnPatch)[], types?:string[]
};

const sqlTypes = ['uuid','integer','decimal','text','boolean','timestamp','date','json'];
const keys = [{id:'',name:'None'},{id:'PK',name:'PK'},{id:'FK',name:'FK'},{id:'UQ',name:'UQ'}];
const typeIcons = new Map([
  ['uuid',Fingerprint],['integer',Hash],['decimal',Hash],['boolean',ToggleLeft],['timestamp',CalendarDays],['date',CalendarDays]
]);
function includeCurrent(options:Option[],id:string) {
  return options.some(o=>o.id===id)?options:[{id,name:id||'None'},...options];
}
export function validateColumn(rows:Column[],id:string,patch:ColumnPatch) {
  if (patch.name===undefined) return;
  const name = patch.name.trim().toLowerCase();
  if (!name) return 'Name is required.';
  if (rows.some(row=>row.id!==id && row.name.trim().toLowerCase()===name)) return 'Name already in use.';
}

export function ColumnGrid({onEdit,targets,hidden=[],types=sqlTypes,...props}:Props) {
  const [error,setError] = useState<{id:string,field:string,message:string}>();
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
  const columns:GridColumn<Column>[] = [
    {id:'name',label:'Name',render:row=><TextCell label={'Name for '+row.name}
      value={row.name} commit={name=>edit(row,{name})}/>},
    {id:'sqlType',label:'Type',render:row=>{
      const Icon = typeIcons.get(row.sqlType.toLowerCase()) ?? Type;
      return cell(row,'sqlType',<div className="lk-typed" data-type={row.sqlType}>
        <Icon size={15}/><Combobox label={'Type for '+row.name} value={row.sqlType}
          options={includeCurrent(types.map(id=>({id,name:id})),row.sqlType)}
          onChange={sqlType=>change(row,'sqlType',{sqlType})}/>
      </div>);
    }},
    {id:'key',label:'Key',detail:true,render:row=>cell(row,'key',<div className="lk-key" data-key={row.key}>
      {row.key==='PK'?<KeyRound size={14}/>:row.key==='FK'?<Link2 size={14}/>:null}
      <Combobox label={'Key for '+row.name} options={includeCurrent(keys,row.key)}
        value={row.key} onChange={key=>change(row,'key',{key})}/>
    </div>)},
    {id:'nullable',label:'Nullable',detail:true,render:row=>cell(row,'nullable',
      <Checkbox label={'Nullable for '+row.name} checked={row.nullable} hideLabel
        onChange={nullable=>change(row,'nullable',{nullable})}/>)},
    {id:'defaultValue',label:'Default',detail:true,render:row=><TextCell label={'Default for '+row.name}
      placeholder="—" value={row.defaultValue} commit={defaultValue=>edit(row,{defaultValue})}/>},
    {id:'target',label:'Reference',detail:true,render:row=>cell(row,'target',
      <Combobox label={'Reference for '+row.name} options={includeCurrent([{id:'',name:'None'},...targets],row.target)}
        value={row.target} onChange={target=>change(row,'target',{target})}/>)}
  ];
  return <Grid {...props} label="columns" addLabel="Add column"
    columns={columns.filter(c=>!hidden.includes(c.id as keyof ColumnPatch))}/>;
}
