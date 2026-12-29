import type {Ref,Summary} from '../host';
import type {Anchor} from './Projection';

export type RowFrame={placementId:string,collapsed?:boolean,descending?:boolean,order?:number};
export type RowWindow={total?:number|null,visible:Summary[],top:number,descending?:boolean,collapsed?:boolean};
export const address=(ref:Ref)=>JSON.stringify([ref.project,ref.id]);
export const sameRef=(a:Ref,b:Ref)=>a.id===b.id&&a.project===b.project;

// A slot identifies a port, never a recycled DOM position. Missing pages and
// unknown order fall back to the lower port without inventing an attachment.
export function anchor(ref:Ref,visibleRows:Summary[],frame:RowFrame):Anchor{
  const {placementId,collapsed,descending,order}=frame;
  if(collapsed)return {placementId,ref,slot:'header',proxy:true};
  if(visibleRows.some(item=>sameRef(item.ref,ref)))return {placementId,ref,slot:'row',proxy:false};
  const first=visibleRows[0];
  const before=first?.order!==undefined&&order!==undefined&&
    (order===first.order?(descending?ref.id>first.ref.id:ref.id<first.ref.id):descending?order>first.order:order<first.order);
  return {placementId,ref,slot:before?'top':'bottom',proxy:true};
}
