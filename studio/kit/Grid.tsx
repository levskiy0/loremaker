import { createContext, Fragment, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Ellipsis, Plus, Trash2, Undo2 } from 'lucide-react';
import { Button, Pager, pageSize, pageStart } from './Controls';
import { Checkbox } from './Inputs';
import './grid.css';

type Row = {id:string, name:string};
type Edit = {draft?:string,error?:string};
type Focus = {key:string,input:HTMLInputElement};
const DetailCell = createContext<{
  key:string, focus:RefObject<Focus | undefined>, edit?:Edit, update:(edit?:Edit)=>void
} | null>(null);
export type GridColumn<T> = {
  id:string, label:string, render:(row:T)=>ReactNode, detail?:boolean
};
export type GridProps<T extends Row> = {
  rows:T[], columns:GridColumn<T>[], label:string, compact?:boolean, title?:ReactNode,
  rowActions?:(row:T)=>ReactNode,
  selected?:string[], onSelect?:(ids:string[])=>void, onRemove?:(ids:string[])=>void,
  detailLabel?:(row:T)=>string, onAdd?:()=>string|void, addLabel?:string, onUndo?:()=>void, canUndo?:boolean
};

export function Grid<T extends Row>({rows,columns,label,title,compact,selected=[],onSelect,rowActions,
  onRemove,onAdd,detailLabel,addLabel='Add row',onUndo,canUndo}:GridProps<T>) {
  const [page,setPage] = useState(0);
  const [expanded,expand] = useState<string>();
  const focusedRow = useRef<string>(undefined);
  const previousCompact = useRef(compact);
  const [edits,setEdits] = useState(new Map<string,Edit>());
  const focus = useRef<Focus>(undefined);
  const table = useRef<HTMLTableElement>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const undoing = useRef(false);
  const removing = useRef(false);
  const pending = useRef<string | void>(undefined);
  const offset = Math.min(page,pageStart(rows.length-1));
  const items = rows.slice(offset,offset+pageSize);
  const fields = columns.filter(c=>!compact || !c.detail);
  const details = compact ? columns.filter(c=>c.detail) : [];
  const expandable = !!details.length || !!rowActions;
  const span = fields.length+Number(!!onSelect)+Number(expandable);
  const checked = items.filter(row=>selected.includes(row.id));
  useLayoutEffect(()=>{
    if (compact && !previousCompact.current && focusedRow.current) expand(focusedRow.current);
    previousCompact.current=compact;
    if (undoing.current) {
      undoing.current = false;
      if (undo.current?.disabled) (add.current ?? table.current)?.focus();
    }
    if (removing.current) {
      removing.current = false;
      if (!selected.length && document.activeElement===document.body) {
        const first = table.current?.querySelector<HTMLElement>('tbody :is(input,button):enabled');
        (undo.current && !undo.current.disabled ? undo.current : first ?? table.current)?.focus();
      }
    }
    if (pending.current) {
      const index = rows.findIndex(row=>row.id===pending.current);
      if (index<0) return;
      if (pageStart(index)!==offset) return setPage(pageStart(index));
      const row = Array.from(table.current!.rows).find(tr=>tr.dataset.row===pending.current);
      const input = row?.querySelector('input[type=text]');
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
      }
      pending.current = undefined;
    } else if (page!==offset) setPage(offset);
  });
  function select(group:T[],value:boolean) {
    const ids = new Set(selected);
    for (const row of group) value ? ids.add(row.id) : ids.delete(row.id);
    onSelect?.([...ids]);
  }
  // Detail fields change parents between the table and the expanded row.
  // Keep their text edits above both layouts, keyed independently of labels.
  function render(row:T,column:GridColumn<T>) {
    if (!column.detail) return column.render(row);
    const key = JSON.stringify([row.id,column.id]);
    function update(edit?:Edit) {
      setEdits(previous=>{
        if (!edit && !previous.has(key)) return previous;
        const next = new Map(previous);
        if (edit) next.set(key,edit);
        else next.delete(key);
        return next;
      });
    }
    return <DetailCell value={{key,focus,edit:edits.get(key),update}}>{column.render(row)}</DetailCell>;
  }
  return <div className="lk-grid" data-compact={!!compact}>
    <div className="lk-grid-bar">
      {title}
      <span aria-live="polite">{selected.length?selected.length+' selected':rows.length+' '+label}</span>
      {onRemove && !!selected.length && <Button className="lk-remove" aria-label="Remove selected"
        onClick={()=>{removing.current=true;onRemove(selected)}}><Trash2 size={15}/>Remove</Button>}
      {onUndo && <Button ref={undo} disabled={canUndo===false} aria-label="Undo" title="Undo"
        onClick={()=>{undoing.current=true;onUndo()}}>
        <Undo2 size={16}/>Undo</Button>}
      {onAdd && <Button ref={add} variant="primary" onClick={()=>{pending.current=onAdd()}}>
        <Plus size={16}/>{addLabel}</Button>}
    </div>
    <div className="lk-grid-scroll">
      <table ref={table} tabIndex={-1} aria-label={label}>
        <thead><tr>
          {onSelect && <th className="lk-select"><Checkbox label="Select page" hideLabel
            checked={!!items.length && checked.length===items.length} mixed={!!checked.length && checked.length<items.length}
            disabled={!items.length} onChange={value=>select(items,value)}/></th>}
          {fields.map(c=><th key={c.id} scope="col" data-field={c.id}>{c.label}</th>)}
          {expandable && <th className="lk-expand" aria-label="Details"/>}
        </tr></thead>
        <tbody>
          {!items.length && <tr><td colSpan={span} className="lk-empty">No {label}</td></tr>}
          {items.map(row=><Fragment key={row.id}>
            <tr data-row={row.id} data-selected={selected.includes(row.id)}>
              {onSelect && <td className="lk-select"><Checkbox label={'Select '+row.name} hideLabel
                checked={selected.includes(row.id)} onChange={value=>select([row],value)}/></td>}
              {fields.map(c=><td key={c.id} data-field={c.id}
                onFocus={()=>{focusedRow.current=c.detail?row.id:undefined}}>{render(row,c)}</td>)}
              {expandable && <td className="lk-expand">
                <Button variant="icon" aria-expanded={expanded===row.id} aria-label={detailLabel?.(row) ?? 'Details for '+row.name}
                  title={'Details for '+row.name} onFocus={()=>{focusedRow.current=undefined}}
                  onClick={()=>expand(expanded===row.id?undefined:row.id)}>
                  <Ellipsis size={18}/>
                </Button>
              </td>}
            </tr>
            {expandable && expanded===row.id && <tr><td colSpan={span}>
              {!!details.length && <div className="lk-details">{details.map(c=><div key={c.id} data-field={c.id}>
                <span>{c.label}</span>{render(row,c)}
              </div>)}</div>}
              {rowActions?.(row)}
            </td></tr>}
          </Fragment>)}
        </tbody>
      </table>
    </div>
    <Pager label={label} offset={offset} total={rows.length} onChange={setPage}/>
  </div>;
}

export function TextCell({label,value,placeholder,commit}:{
  label:string, value:string, placeholder?:string, commit:(value:string)=>void|string
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const detail = useContext(DetailCell);
  const [local,setLocal] = useState<Edit>();
  const {draft,error} = (detail ? detail.edit : local) ?? {};
  const update = detail?.update ?? setLocal;
  useLayoutEffect(()=>{
    const previous = detail?.focus.current;
    if (!previous || previous.key!==detail?.key || previous.input.isConnected) return;
    const {selectionStart,selectionEnd,selectionDirection} = previous.input;
    input.current!.focus();
    input.current!.setSelectionRange(selectionStart,selectionEnd,selectionDirection ?? undefined);
  },[detail]);
  function cancel() {update(undefined)}
  function save() {
    if (draft===undefined || draft===value) return cancel();
    const message = commit(draft);
    if (message) return update({draft,error:message});
    cancel();
  }
  return <div>
    <input ref={input} type="text" title={value} data-draft={draft!==undefined && draft!==value || undefined}
      spellCheck={false} aria-label={label} aria-invalid={!!error}
      aria-describedby={error?id:undefined} value={draft ?? value} placeholder={placeholder}
      onFocus={event=>{if (detail) detail.focus.current={key:detail.key,input:event.currentTarget}}}
      onChange={event=>update({draft:event.target.value})}
      onBlur={()=>{if (detail) detail.focus.current=undefined;save()}}
      onKeyDown={event=>{
        if (event.nativeEvent.isComposing) return;
        if (event.key==='Escape' && draft!==undefined) {
          event.stopPropagation();
          event.preventDefault();
          cancel();
        } else if (event.key==='Enter') {
          event.preventDefault();
          save();
        }
      }}/>
    {error && <div id={id} className="lk-error" role="alert">{error}</div>}
  </div>;
}
