import {useEffect,useRef,type ReactNode} from 'react';
import {BookOpen,DraftingCompass,LayoutGrid,Network,Table2} from 'lucide-react';
import {Button} from '../kit/Controls';
import {useKept,useRequest,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import {usePlaces} from '../places/usePlaces';
import {useDefined} from '../views/sections';
import type {Summary} from '../host';
import {modes,PageIcon,usePages,useRole} from './data';
import type {Page} from './types';

// Every section of the project is looked at in its own ways. The header offers
// those of the section that is open, and a click in the structure keeps to them.
export type Area='home'|'lore'|'flow'|'tree'|'drawings'|'pages'|'model';
export type Mode='Graph'|'Wiki'|'Table'|'Drawing'|'Cards';
export type Shown={subject?:string,section?:string};
type Way={name:string,icon:ReactNode,on:boolean,open:()=>void};

// What a category is for: its own purpose or that of a category above it.
export function purposeOf(category:string|undefined,known:Summary[],flows:string[],trees:string[]):'lore'|'flow'|'tree'{
  const seen=new Set<string>();
  for(let at=category;at&&!seen.has(at);at=known.find(item=>item.ref.id===at)?.parent??undefined){
    seen.add(at);
    if(flows.includes(at))return 'flow';
    if(trees.includes(at))return 'tree';
  }
  return 'lore';
}
const ofPage:Partial<Record<Page['kind'],Area>>={home:'home',proposals:'home',flow:'flow',flows:'flow',tree:'tree',trees:'tree',schema:'model',board:'pages',dashboard:'pages',schedule:'pages',plan:'pages'};

export function Modes({subject,show,remember}:{subject?:string,show:(mode:Mode,what:Shown)=>void,remember:(area:Area,mode:Mode)=>void}){
  const {view,page,folder,openPage}=useWorkspace(),{project}=useSchema(),places=usePlaces(),{items}=usePages();
  const known=useDefined('category',true)??[],flows=useRole('scenario').items.map(item=>item.id),trees=useRole('tree').items.map(item=>item.id);
  const read=useRequest(subject?{type:'page',ids:[subject]}:undefined),own=useKept(read?.data,project+subject,read?.error)?.items[0];
  const around=useRequest(own?.parent?{type:'page',ids:[own.parent]}:undefined),parent=useKept(around?.data,project+own?.parent,around?.error)?.items[0];
  const purpose=(category?:string)=>purposeOf(category,known,flows,trees),place=(key?:string)=>places.find(item=>key?.endsWith('folder/'+item.id));
  // A step belongs to its process, a skill to its tree.
  const drawn=own&&purpose(own.category)!=='lore'?own:parent&&purpose(parent.category)!=='lore'?parent:undefined;
  const last=useRef<Area>('home'),sheet=useRef<Page>(undefined);
  function find():Area{
    if(view==='Page'&&page){
      if(page.kind==='shelf')return page.id?.startsWith('model/')?'model':page.id==='section/drawings'||place(page.id)?.kind==='drawings'?'drawings':'pages';
      if(page.kind==='drawing'&&!subject)return 'drawings';
      if(ofPage[page.kind])return ofPage[page.kind]!;
    }
    // Until the record is known the header stays as it was.
    if(subject)return own?purpose((drawn??own).category):last.current==='home'?'lore':last.current;
    return folder?purpose(place(folder)?.of??folder):'lore';
  }
  const area=find();
  useEffect(()=>{last.current=area;if(view==='Page'&&page?.kind==='drawing'&&!subject)sheet.current=page});
  const mode:Mode|undefined=view!=='Page'?view:page?.kind==='flows'||page?.kind==='trees'?'Cards':undefined;
  useEffect(()=>{if(mode)remember(area,mode)},[area,mode]);

  const section=view!=='Page'?folder:page?.kind==='flows'||page?.kind==='trees'?page.id?'folder/'+page.id:(page.kind==='flows'?flows:trees)[0]:undefined,what={subject,section};
  const texts:Way[]=[{name:'Graph',icon:<Network size={15}/>,on:view==='Graph',open:()=>show('Graph',what)},{name:'Wiki',icon:<BookOpen size={15}/>,on:view==='Wiki',open:()=>show('Wiki',what)},
    {name:'Table',icon:<Table2 size={15}/>,on:view==='Table',open:()=>show('Table',what)}];
  const cards=(on:boolean,id:string):Way=>({name:'Cards',icon:<LayoutGrid size={15}/>,on,open:()=>openPage({kind:'shelf',id})});
  function ways():Way[]{
    if(area==='home')return texts;
    if(area==='lore')return subject?[...texts,{name:'Drawing',icon:<DraftingCompass size={15}/>,on:view==='Page'&&page?.kind==='drawing',open:()=>show('Drawing',what)}]:texts;
    if(area==='flow'||area==='tree'){
      // A process or a tree has its drawing and its article. The graph and the
      // table show many records at once, so there the header stays whole.
      const look=view==='Graph'||view==='Table'?'texts':'own';
      const target=view==='Page'&&page?.kind===area?page.id:drawn?.ref.id;
      if(target)return [{name:area==='flow'?'Diagram':'Tree',icon:<PageIcon kind={area}/>,on:view==='Page',open:()=>openPage({kind:area,id:target,...subject&&subject!==target&&{focus:subject}})},...look==='texts'?texts:[texts[1]]];
      return [{name:'Cards',icon:<LayoutGrid size={15}/>,on:mode==='Cards',open:()=>openPage({kind:area==='flow'?'flows':'trees',...section?.startsWith('folder/')&&{id:section.slice(7)}})},texts[0],texts[2]];
    }
    const shelf=page?.kind==='shelf';
    if(area==='model')return [{name:'Diagram',icon:<PageIcon kind="schema"/>,on:!shelf,open:()=>openPage({kind:'schema'})},cards(shelf,'model/all')];
    const entry=items.find(item=>item.ref.id===page?.id),stands=entry?.folder&&place('folder/'+entry.folder)?.kind===area?'folder/'+entry.folder:'section/'+area;
    if(area==='drawings'){
      const open=shelf?sheet.current:page;
      return open?[cards(shelf,stands),{name:'Drawing',icon:<DraftingCompass size={15}/>,on:!shelf,open:()=>openPage(open)}]:[];
    }
    return shelf||!page?[]:[cards(false,stands),{name:entry?modes[entry.mode].name:'Page',icon:<PageIcon mode={entry?.mode} kind={page.kind}/>,on:true,open:()=>{}}];
  }
  const list=ways();
  return list.length?<div className="ls-modes" role="group" aria-label="Project view">{list.map(way=>
    <Button key={way.name} aria-pressed={way.on} onClick={way.open}>{way.icon}{way.name}</Button>)}</div>:null;
}
