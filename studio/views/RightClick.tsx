import {useEffect,useRef,useState} from 'react';
import {commandsOf} from '../kit/Patterns';
import {ContextMenu,type MenuItem} from './TableTools';

const field='input,textarea,select,[contenteditable]:not([contenteditable=false])';
// Where text is typed or selected the system menu stays: it pastes, copies and
// corrects spelling. Everywhere else the menu of the browser says nothing about
// the project.
export function keepsSystemMenu(target:Element,picked=window.getSelection()):boolean{
  return !!target.closest(field)||!!picked&&!picked.isCollapsed&&!!picked.toString().trim()&&picked.containsNode(target,true);
}

// Boards and tables answer the right button themselves. This is the answer of
// everything else: a row opens its own commands, an empty place the common ones.
export function RightClick({items}:{items:()=>MenuItem[]}){
  const [menu,setMenu]=useState<{at:{x:number,y:number},label:string,items:MenuItem[]}>();
  const common=useRef(items);common.current=items;
  useEffect(()=>{
    function open(event:MouseEvent){
      const target=event.target as Element;
      if(event.defaultPrevented||!target.closest)return;
      const link=target.closest<HTMLAnchorElement>('a[href]'),away=!!link&&/^https?:/.test(link.href)&&link.origin!==location.origin;
      // A link in an article that can be edited is still a link first.
      if(keepsSystemMenu(target)&&!(away&&getSelection()?.isCollapsed!==false))return;
      event.preventDefault();
      if(target.closest('dialog,.lk-menu,[role=dialog]'))return;
      const box=target.getBoundingClientRect(),at=event.clientX||event.clientY?{x:event.clientX,y:event.clientY}:{x:box.left+20,y:box.bottom};
      const row=target.closest('.lb-row,.ld-relation,.le-heading,li,tr');
      // A row can also have a plus with a menu. Its own commands come first.
      const button=row?.querySelector('.lb-acts [data-commands]')??row?.querySelector('[data-commands]'),own=button&&commandsOf(button);
      if(away)return setMenu({at,label:'Link',items:[
        {label:'Open link',run:()=>window.open(link.href,'_blank','noopener')},{label:'Copy link',run:()=>void navigator.clipboard?.writeText(link.href)}]});
      if(own?.length)return setMenu({at,label:button!.getAttribute('aria-label')??'Actions',items:own.flatMap(item=>'items' in item?[]:[{label:item.name,run:item.run}])});
      setMenu({at,label:'Actions',items:common.current()});
    }
    window.addEventListener('contextmenu',open);
    return ()=>window.removeEventListener('contextmenu',open);
  },[]);
  return menu?<ContextMenu key={menu.at.x+' '+menu.at.y} {...menu} close={()=>setMenu(undefined)}/>:null;
}
