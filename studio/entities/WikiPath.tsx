import {Breadcrumb} from '../kit/Patterns';
import type {Option} from '../kit/Controls';
import {lineTo,useWikiSections} from '../schema/sections';
import {useSchema} from '../schema/controls';
import {useWorkspace} from './data';

// Where a page of the wiki stands, from the first page down. Every step leads there.
export function WikiPath({category,above=[],here}:{category?:string,above?:Option[],here?:Option}){
  const {title,openSection,onSelect}=useWorkspace(),{project}=useSchema(),sections=useWikiSections();
  const line=category&&sections?lineTo(sections,category):[],records=new Set(above.map(item=>item.id));
  return <Breadcrumb path={[{id:project,name:title},...line,...above,...here?[here]:[]]}
    onChange={id=>records.has(id)?onSelect(id):openSection(id===project?undefined:id)}/>;
}
