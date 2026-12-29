import { useLayoutEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../kit/Controls';
import { Modal } from '../kit/Overlays';
import { ColumnGrid, type ColumnPatch } from '../kit/ColumnGrid';
import type { columnData } from './columns';

export type ColumnsProps = NonNullable<ReturnType<typeof columnData>> & {
  onEdit:(id:string,patch:ColumnPatch)=>void;
  onAdd:()=>string;
  canUndo:boolean;
  onUndo:()=>void;
  onOpen:(id:string)=>void;
  deletion:(id:string)=>string[];
  onDelete:(id:string)=>void;
};

const primary = [{id:'',name:'None'},{id:'PK',name:'PK'}];
export function Columns({data,compact=false}:{data:ColumnsProps,compact?:boolean}) {
  const box = useRef<HTMLDivElement>(null);
  const [narrow,setNarrow] = useState(compact);
  const [error,setError] = useState('');
  const [pending,setPending] = useState<{id:string,name:string,links:string[],confirm:()=>void}>();
  useLayoutEffect(()=>{
    if (compact) return;
    setNarrow(box.current!.clientWidth<650);
    const observer = new ResizeObserver(([entry])=>setNarrow(entry.contentRect.width<650));
    observer.observe(box.current!);
    return ()=>observer.disconnect();
  },[compact]);
  function run(action:()=>string|void) {
    setError('');
    try {return action()}
    catch (err) {setError(err instanceof Error?err.message:String(err))}
  }
  const {id,onAdd,onUndo,onEdit,deletion,onDelete,...grid} = data;
  function confirmDelete() {
    if (!pending) return;
    setPending(undefined);
    run(()=>{
      pending.confirm();
      requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>(
        ':is(#drawer,#wiki):not([hidden]) .li-columns button[aria-label="Undo"]')?.focus());
    });
  }
  return <div className="lk-kit li-columns" ref={box}>
    {error && <div role="alert" className="lk-warning">{error}</div>}
    <ColumnGrid key={id} {...grid} compact={narrow} types="text" keyOptions={primary} keyLabel="Primary key"
      rowActions={({id:column,name})=><div className="li-row-actions">
        <code>{name}</code>
        <Button className="li-delete" onClick={()=>run(()=>{
          if (box.current?.querySelector('input[data-draft]')) throw Error('Resolve the unfinished edit first.');
          setPending({id:column,name,links:deletion(column),confirm:()=>onDelete(column)});
        })}><Trash2 size={15}/>Delete column</Button>
      </div>}
      onAdd={()=>run(onAdd)} onUndo={()=>run(onUndo)}
      onEdit={(id,patch)=>{setError('');onEdit(id,patch)}}/>
    {pending && <Modal label="Delete column" onClose={()=>setPending(undefined)}>
      <div className="lk-confirm">
        <h2>Delete {pending.name}?</h2>
        <p>This removes the column and its values from the project.</p>
        {!!pending.links.length && <>
          <p>Relations to remove ({pending.links.length})</p>
          <div className="li-removed">{pending.links.map((text,i)=><div key={i}>{text}</div>)}</div>
        </>}
      </div>
      <footer>
        <Button data-initial-focus onClick={()=>setPending(undefined)}>Cancel</Button>
        <Button className="li-confirm-delete" onClick={confirmDelete}>Delete column</Button>
      </footer>
    </Modal>}
  </div>;
}
