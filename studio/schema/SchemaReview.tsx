import {FileCheck2} from 'lucide-react';
import {Pager,pageSize} from '../kit/Controls';
import type {Issue,Ref,Review} from '../host';
import {Sheet,useNames,useSchema} from './controls';
import {useRequest} from '../entities/data';

const explain=(code:string)=>({
  FIELD_COLLISION:'Field keys must be distinct across this category, its parents and bundles.',
  INVALID_DEFAULT:'The default does not fit the field type or its limits.',
  INVALID_BOUND:'Check the minimum and maximum values.',
  CATEGORY_CYCLE:'A category cannot inherit from its descendants.',
  BUNDLE_CYCLE:'A bundle cannot include itself.',
  TYPE_CYCLE:'A type cannot contain itself.',
  MISSING_REQUIRED:'Required value missing',NEEDS_REVIEW:'Incompatible value'
} as Record<string,string>)[code]??code.replaceAll('_',' ').toLowerCase();
// People review names. A brand new record has none in the project yet.
export function useTitles(refs:Ref[],known?:Map<string,string>){
  const ids=[...new Set(refs.map(ref=>ref.id))].slice(0,100);
  const {editable}=useSchema();
  const page=useRequest(editable&&ids.length?{type:'page',ids}:undefined);
  const maps=[useNames('category',ids),useNames('type',ids),useNames('relation',ids),useNames('field',ids)];
  const entities=new Map(page?.data?.items.map(item=>[item.ref.id,item.name]));
  return (id:string)=>known?.get(id)??entities.get(id)??maps.map(map=>map.get(id)).find(Boolean)??(page?.data?'New record':'…');
}
function Issues({items,title}:{items:Issue[],title:(id:string)=>string}){
  return <ul>{items.map(({code,ref,path},i)=><li key={i}>{explain(code)}
    {(ref||path)&&<small>{[ref&&title(ref.id),path?.replace(/^\/?attributes[/.]/,'').replaceAll('/',' · ')].filter(Boolean).join(' · ')}</small>}</li>)}</ul>;
}
export function SchemaReview({diff,onConfirm,onCancel=()=>{},offset=0,onPage,busy,error,summary}:{
  diff:Review,onConfirm:()=>void,onCancel?:()=>void,offset?:number,onPage?:(value:number)=>void,busy?:boolean,error?:string,summary?:string
}){
  const {editable}=useSchema();
  const {counts}=diff;
  const title=useTitles([...diff.preview,...[...diff.blocking,...diff.review].flatMap(item=>item.ref??[])]);
  return <Sheet title="Review changes" icon={FileCheck2} onClose={onCancel} action="Confirm changes" busy={busy}
    error={error} disabled={!editable||busy||!!counts.blocking} onSubmit={onConfirm}>
    {summary&&<h3>{summary}</h3>}
    {counts.blocking>0&&<section className="lk-error">
      <h3>Blocking errors · {counts.blocking}</h3><Issues items={diff.blocking} title={title}/>
    </section>}
    {counts.review>0&&<section className="ls-warnings">
      <h3>{counts.review} value {counts.review===1?'warning':'warnings'}</h3>
      <p>Existing values stay unchanged. Review them after saving.</p>
      <Issues items={diff.review} title={title}/>
    </section>}
    <h3>Affected records · {counts.affected}</h3>
    {onPage&&<Pager offset={offset} total={Math.max(counts.affected,counts.review,diff.touchedPaths.length)} onChange={onPage} label="usages"/>}
    <ul>{diff.preview.map(ref=><li key={ref.id}>{title(ref.id)}</li>)}</ul>
    <details><summary>Files to write · {diff.touchedPaths.length}</summary>
      <ul>{diff.touchedPaths.slice(offset,offset+pageSize).map(file=><li key={file}><small>{file}</small></li>)}</ul></details>
  </Sheet>;
}
