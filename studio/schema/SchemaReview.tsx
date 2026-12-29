import {FileCheck2} from 'lucide-react';
import {Pager,pageSize} from '../kit/Controls';
import type {Issue,Review} from '../host';
import {Sheet,useSchema} from './controls';

const explain=(code:string)=>({
  FIELD_COLLISION:'Field keys must be distinct across this category, its parents and bundles.',
  INVALID_DEFAULT:'The default does not fit the field type or its limits.',
  INVALID_BOUND:'Check the minimum and maximum values.',
  CATEGORY_CYCLE:'A category cannot inherit from its descendants.',
  BUNDLE_CYCLE:'A bundle cannot include itself.',
  TYPE_CYCLE:'A type cannot contain itself.',
  MISSING_REQUIRED:'Required value missing',NEEDS_REVIEW:'Incompatible value'
} as Record<string,string>)[code]??code.replaceAll('_',' ').toLowerCase();
function Issues({items}:{items:Issue[]}){
  return <ul>{items.map(({code,file,path},i)=><li key={i}>{explain(code)}
    {(file||path)&&<small>{[file,path].filter(Boolean).join(' · ')}</small>}</li>)}</ul>;
}
export function SchemaReview({diff,onConfirm,onCancel=()=>{},offset=0,onPage,busy,error,summary}:{
  diff:Review,onConfirm:()=>void,onCancel?:()=>void,offset?:number,onPage?:(value:number)=>void,busy?:boolean,error?:string,summary?:string
}){
  const {editable}=useSchema();
  const {counts}=diff;
  return <Sheet title="Review changes" icon={FileCheck2} onClose={onCancel} action="Confirm changes" busy={busy}
    error={error} disabled={!editable||busy||!!counts.blocking} onSubmit={onConfirm}>
    {summary&&<h3>{summary}</h3>}
    {counts.blocking>0&&<section className="lk-error">
      <h3>Blocking errors · {counts.blocking}</h3><Issues items={diff.blocking}/>
    </section>}
    {counts.review>0&&<section className="ls-warnings">
      <h3>{counts.review} value {counts.review===1?'warning':'warnings'}</h3>
      <p>Existing values stay unchanged. Review them after saving.</p>
      <Issues items={diff.review}/>
    </section>}
    <h3>Files to write · {diff.touchedPaths.length}</h3>
    <ul>{diff.touchedPaths.slice(offset,offset+pageSize).map(file=><li key={file}>{file}</li>)}</ul>
    <h3>Affected records · {counts.affected}</h3>
    {onPage&&<Pager offset={offset} total={Math.max(counts.affected,counts.review,diff.touchedPaths.length)} onChange={onPage} label="usages"/>}
    <ul>{diff.preview.map(ref=><li key={ref.id}>{ref.id}</li>)}</ul>
  </Sheet>;
}
