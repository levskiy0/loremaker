import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {Button,MultiSelect} from '../kit/Controls';
import {DefinitionPicker,useNames,useSchema} from '../schema/controls';
import {More,useFields,useWindow,useWorkspace} from './data';
import {formatValue} from './Presentation';
import {entity} from './Drafts';

export function Table(){
  const {selection,records,drafts,onSelect,edit,focus}=useWorkspace();
  const {editable}=useSchema();
  const selected=records.find(item=>item.ref.id===selection);
  const [category,select]=useState(selected?.category??'');
  const [hidden,hide]=useState<string[]>([]);
  const [cell,setCell]=useState([0,0]);
  const [anchor,seek]=useState<string>();
  const seen=useRef<string>(undefined);
  const page=useWindow({type:'page',category:category||undefined,seek:anchor});
  const rows=page.data?.items??[];
  // An inspector may have been opened from search or a graph outside the
  // current row window. Seek once on selection, leaving manual paging alone.
  useEffect(()=>{
    if(!page.data||seen.current===selection)return;
    seen.current=selection;
    if(!selection||rows.some(row=>row.ref.id===selection)||drafts.all.some(d=>d.ref.id===selection&&!d.original))return;
    select('');seek(selection);setCell([0,0]);
  },[selection,page.data]);
  const categories=useNames('category',rows.flatMap(row=>row.category?[row.category]:[]));
  const owner=category||rows[0]?.category;
  const fields=useFields(owner,rows.filter(row=>row.category===owner).map(row=>row.ref.id),true,focus);
  const columns=fields.data?.items??[];
  const active=columns.filter(({field})=>!hidden.includes(field.key));
  function key(event:KeyboardEvent<HTMLTableCellElement>,r:number,c:number,id:string,name?:string){
    const next=[r,c];
    switch(event.key){
      case 'ArrowRight':next[1]++;break;
      case 'ArrowLeft':next[1]--;break;
      case 'ArrowDown':next[0]++;break;
      case 'ArrowUp':next[0]--;break;
      case 'Home':next[1]=0;break;
      case 'End':next[1]=active.length+1;break;
      case 'Enter':case 'F2':
        event.preventDefault();if(editable)edit(id,name);else onSelect(id);return;
      default:return;
    }
    event.preventDefault();
    const target=event.currentTarget.closest('tbody')?.rows[next[0]]?.cells[next[1]];
    if(target){setCell(next);target.focus()}
  }
  return <section className="lk-grid la-table" aria-label="Table">
    <div className="la-line">
      {editable&&<DefinitionPicker label="Category" kind="category" value={category} options={[{id:'',name:'All categories'}]}
        onChange={id=>{select(id);seek(undefined);hide([]);setCell([0,0])}}/>}
      {!!columns.length&&<MultiSelect label="Visible columns" options={columns.map(({field})=>({id:field.key,name:field.name}))}
        value={active.map(({field})=>field.key)} onChange={keys=>hide(columns.map(({field})=>field.key).filter(key=>!keys.includes(key)))}/>}
    </div>
    <div className="lk-grid-scroll">
      <table role="grid" aria-label="Entities"><thead><tr><th>Name</th><th>Category</th>
        {active.map(({field})=><th key={field.key}>{field.name}</th>)}</tr></thead>
        <tbody>{rows.map((item,r)=>{
          const {ref}=item,draft=editable?drafts.read(ref):undefined;
          const doc=draft&&entity(draft);
          const name=doc?.name??item.name??ref.id;
          const cols=[{label:'Name',text:name,key:''},{label:'Category',text:categories.get(item.category??'')??item.category??'—',key:''},
            ...active.map(({field,values,resolvedDefault})=>{
              const result=values[ref.id];
              const patch=draft?.patch.attributes;
              const changed=patch&&JSON.stringify(patch[field.key])!==JSON.stringify(draft.original?.attributes?.[field.key]);
              const fallback=resolvedDefault??field.default;
              const value=changed?(Object.hasOwn(patch,field.key)?patch[field.key]:fallback):result?.shared?fallback:result?.value;
              return {label:field.name,key:field.key,text:item.category!==owner?'—':
                !changed&&result?.state==='needs_review'?'Needs review':formatValue(value,field,fields.data?.types)};
            })];
          return <tr key={ref.id} aria-selected={selection===ref.id}>{cols.map(({label,key:field,text},c)=>
            <td key={c} role="gridcell" aria-label={name+' · '+label}
              tabIndex={r===Math.min(rows.length-1,cell[0])&&c===Math.min(cols.length-1,cell[1])?0:-1}
              onFocus={()=>setCell([r,c])} onKeyDown={event=>key(event,r,c,ref.id,field)}
              onClick={()=>onSelect(ref.id)} onDoubleClick={()=>{if(editable)edit(ref.id,field)}}>
              {c===0?<Button tabIndex={-1} data-entity={ref.id}>{text}{draft?' •':''}</Button>:text}
            </td>)}</tr>;
        })}</tbody>
      </table>
    </div>
    {fields.error&&<div role="alert">Properties unavailable. Select a category or refresh the project.</div>}
    {anchor&&<Button onClick={()=>seek(undefined)}>First rows</Button>}
    <More {...fields} label="columns"/><More {...page} label="rows"/>
    <small>Use arrow keys to move. Press Enter to {editable?'edit':'inspect'} a row.</small>
  </section>;
}
