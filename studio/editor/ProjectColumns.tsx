import { useLayoutEffect, useRef, useState } from 'react';
import { ColumnGrid, type ColumnPatch } from '../kit/ColumnGrid';
import type { columnData } from './columns';

export type ColumnsProps = NonNullable<ReturnType<typeof columnData>> & {
  onEdit:(id:string,patch:ColumnPatch)=>void;
  onAdd:()=>string;
  canUndo:boolean;
  onUndo:()=>void;
  onOpen:(id:string)=>void;
};

const primary = [{id:'',name:'None'},{id:'PK',name:'PK'}];
export function Columns({data,compact=false}:{data:ColumnsProps,compact?:boolean}) {
  const box = useRef<HTMLDivElement>(null);
  const [narrow,setNarrow] = useState(compact);
  const [error,setError] = useState('');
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
  const {id,onAdd,onUndo,onEdit,...grid} = data;
  return <div className="lk-kit li-columns" ref={box}>
    {error && <div role="alert" className="lk-warning">{error}</div>}
    <ColumnGrid key={id} {...grid} compact={narrow} types="text" keyOptions={primary} keyLabel="Primary key"
      onAdd={()=>run(onAdd)} onUndo={()=>run(onUndo)}
      onEdit={(id,patch)=>{setError('');onEdit(id,patch)}}/>
  </div>;
}
