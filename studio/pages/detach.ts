import type {Ref} from '../host';
import type {Placement} from '../views/registry';
import type {Drawing} from '../drawing/model';
import type {SheetLink} from './types';

// A page after one of its records is gone.
export function withoutRecord<T extends object>(doc:T,gone:Ref):T{
  const is=(ref?:Ref)=>ref?.project===gone.project&&ref.id===gone.id;
  const next={...doc} as T & {placements?:Placement[],links?:SheetLink[],drawing?:Drawing};
  const cards=new Set(next.placements?.filter(item=>is(item.ref)).map(item=>item.id));
  if(cards.size){
    next.placements=next.placements!.filter(item=>!cards.has(item.id)).map(item=>{
      if(!item.parentPlacement||!cards.has(item.parentPlacement))return item;
      const {parentPlacement,...rest}=item;
      return rest as Placement;
    });
    if(next.links)next.links=next.links.filter(link=>!link.fromPlacement||!cards.has(link.fromPlacement));
  }
  if(next.drawing){
    const {of,...drawing}=next.drawing;
    next.drawing={...drawing,...of&&!is(of)&&{of},shapes:(drawing.shapes??[]).map(shape=>{
      const {ref,link,field,...rest}=shape;
      return {...rest,...ref&&!is(ref)&&{ref},...link&&!is(link.from)&&!is(link.to)&&{link},...field&&!is(field.ref)&&{field}};
    })};
  }
  return next;
}
