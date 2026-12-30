import {useEffect,useRef} from 'react';
import {readDocument,type EditField,type Operation} from '../host';
import {asList,isPrimitive,type Attribute,type Definition} from '../schema/model';
import {useSchema} from '../schema/controls';
import {settled,useWorkspace} from './data';

type Options=Pick<Definition,'options'>;
// Where the list of a field is kept: a type of its own, a bundle or the category.
export function withOption(doc:Definition,field:Pick<Attribute,'key'|'type'>,text:string):Definition{
  const add=<T extends Options>(item:T):T=>item.options?.some(option=>(typeof option==='string'?option:option.key)===text)?item:{...item,options:[...item.options??[],text]};
  if(!isPrimitive(field.type)||doc.kind==='field'&&doc.key===field.key)return add(doc);
  return {...doc,attributes:doc.attributes?.map(item=>item.key===field.key?add(item):item)};
}
export const listCategory=(target?:string|string[])=>asList(target).find(id=>id!=='entity'&&id!=='project');
// New entries go into the list from the same place where one is chosen.
export function useChoices(){
  const {client,write,update,editSchema,notice}=useWorkspace(),{project,base}=useSchema(),live=useRef(base);
  useEffect(()=>{live.current=base});
  return {
    // Not every host of a table can open the settings of the project.
    available:!!editSchema,
    addOption:(item:EditField,text:string)=>update('list/'+item.ref.id,[{id:isPrimitive(item.field.type)?item.ref.id:item.field.type,change:doc=>withOption(doc as unknown as Definition,item.field,text) as never}]),
    addRecord:async(category:string,name:string)=>{
      const id='ent-'+crypto.randomUUID(),doc={lore:2,kind:'entity',id,category,name,body:''};
      await write('list/'+category,()=>({ops:[{op:'put',doc} as unknown as Operation],undo:[{op:'remove',id}]}));
      return {project,id};
    },
    setUp:(item:EditField)=>!isPrimitive(item.field.type)?editSchema('type',item.field.type):void settled(()=>readDocument(client,item.ref,live.current)).then(doc=>editSchema((doc as unknown as Definition).kind,item.ref.id,item.field.key),()=>notice('The field could not be opened. Try again.'))
  };
}
