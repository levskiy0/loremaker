import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowDownUp,ChevronDown,ChevronRight,LocateFixed,KeyRound} from 'lucide-react';
import {Button,Pager,pageSize} from '../kit/Controls';
import {builtin,isColumns} from './rowModel';
import * as Popover from '@radix-ui/react-popover';
import type {Ref,SessionClient,Summary} from '../host';
import {useSchema} from '../schema/controls';
import {lasting,More,useKept,useLabels,useRequest,useWorkspace} from '../entities/data';
import {formatValue} from '../entities/Presentation';
import type {RowWindow} from './anchors';
import type {Column} from './registry';
import type {Anchor} from './Projection';
import './rows.css';

type Source={parent?:string,category?:string,related?:string};
type Position={seek?:string,descending?:boolean};

// Only the stable target survives a revision. Never reuse a cursor issued
// for different sort keys, filters, permissions or published bytes.
export function useRowPage({off,...source}:Source & {off?:boolean},client:SessionClient){
  const {project,base}=useSchema();
  const [position,move]=useState<Position>({});
  const {seek,descending}=position;
  const options={ordered:true,descending,category:source.category};
  const lookup=useRequest(seek&&source.parent?{type:'locateChild',ref:{project,id:seek},...options}:undefined,0,client);
  const wrong=lookup?.data&&lookup.data.parent!==source.parent;
  const key=JSON.stringify([base,source,seek,descending]);
  const [history,setHistory]=useState<{key:string,trail:string[]}>();
  const trail=history?.key===key?history.trail:[];
  const cursor=trail.at(-1)??lookup?.data?.cursor;
  const page=useRequest(!off&&(!source.parent||!seek||lookup?.data&&!wrong)?
    {type:'page',...source,...options,seek:source.parent?undefined:seek,cursor}:undefined,0,client);
  // A save is read again for a moment. The rows stay, and with them the cell under the hands.
  const {readerVersion}=useWorkspace();
  const laid=useKept(page?.data,JSON.stringify([project,source,seek,descending,trail.length,readerVersion]),page?.error??lookup?.error);
  const mismatch=!!seek&&!trail.length&&!!page?.data&&page.data.items[0]?.ref.id!==seek;
  const next=mismatch?undefined:page?.data?.next;
  const jump=(value?:string)=>{setHistory(undefined);move({seek:value?.trim()||undefined,descending})};
  // Search by name inside this container. An exact ID still works.
  async function find(text:string){
    const wanted=text.trim();
    if(!wanted)return jump();
    const found=await client.query({type:'search',text:wanted,limit:49}).catch(()=>undefined);
    const item=found?.items.find(({name,parent,category})=>name?.toLowerCase().includes(wanted.toLowerCase())&&
      (!source.parent||parent===source.parent)&&(!source.category||category===source.category));
    jump(item?.ref.id??wanted);
  }
  return {find,rows:off||wrong||mismatch?[]:laid?.items??[],key:key+':'+trail.length,total:page?.data?.total,seek,descending,jump,
    loading:!off&&(!page||!laid&&!!page.error&&!lasting(page.error))&&!wrong&&!lasting(lookup?.error),
    error:wrong||mismatch||lasting(lookup?.error)?'Row unavailable in this container.':lasting(page?.error)?'Rows unavailable. Return to the first page.':undefined,
    reverse:()=>move({descending:!descending}),reset:()=>move({}),
    previous:trail.length?()=>setHistory({key,trail:trail.slice(0,-1)}):undefined,
    next:next?()=>setHistory({key,trail:[...trail,next]}):undefined};
}
type Page=ReturnType<typeof useRowPage>;
export function RowNavigation({page,compact}:{page:Pick<Page,'find'|'jump'>&Partial<Page>,compact?:boolean}){
  const [id,set]=useState('');
  return <div className="lr-nav">
    <form onSubmit={event=>{event.preventDefault();void page.find(id)}}>
      <input type="search" className="lk-input" aria-label="Find row by name" placeholder="Find row" value={id} onChange={e=>set(e.target.value)}/>
      <Button type="submit" variant="icon" title="Find row" aria-label="Find row"><LocateFixed size={14}/></Button>
    </form>
    {page.reverse&&<Button variant="icon" title="Reverse order" aria-label="Reverse order" aria-pressed={!!page.descending}
      onClick={page.reverse}><ArrowDownUp size={14}/></Button>}
    {(page.seek||page.error)&&<Button onClick={()=>{set('');page.jump()}}>First rows</Button>}
    <More {...page} label={compact?'child rows':'rows'}/>
    {page.error&&<small role="alert">{page.error}</small>}
  </div>;
}

export const rowHeight=28;
export type Port=Anchor & {edge:string,target:string,side:'source'|'target'};
type Props={parent:Ref,name?:string,client:SessionClient,onSelect:(id:string)=>void,columns?:Column[],collapsed?:boolean,
  onWindow?:(state:RowWindow)=>void,ports?:Port[]};

function Cells({row,rows,columns}:{row:Summary,rows:Summary[],columns:Column[]}){
  const owner=row.category;
  const keys=columns.filter(c=>!builtin(c)&&c.type!=='relation').slice(0,4).map(c=>c.key);
  const fields=useRequest(owner&&keys.length?
    {type:'editFields',owner,keys,ids:rows.filter(r=>r.category===owner).map(r=>r.ref.id),compact:true}:undefined);
  const label=useLabels(fields?.data?.items.flatMap(({values})=>Object.values(values).map(value=>value.value))??[]);
  return fields?.data?.items.map(({field,values,ref})=>{
    const column=columns.find(c=>c.key===field.key&&(!c.origin||c.origin===ref.id));
    const value=values[row.ref.id]?.value;
    if(!column||value===undefined||column.type==='boolean')return null;
    if(column.type==='key')return value===true?<KeyRound key={field.key} size={12} aria-label={column.label}/>:null;
    return <code key={field.key} title={column.label}>{label(value)??formatValue(value,field,fields.data!.types)}</code>;
  });
}

export function Rows({parent,name='this table',client,onSelect,columns,collapsed=false,onWindow,ports=[]}:Props){
  const {editable}=useSchema();
  const page=useRowPage({parent:parent.id},client);
  const [folded,fold]=useState(collapsed);
  const [scroll,setScroll]=useState(0);
  const [show,showPorts]=useState(false);
  const [offset,setOffset]=useState(0);
  const cells=isColumns(columns)?columns:undefined;
  const scroller=useRef<HTMLDivElement>(null);
  const {rows}=page;
  const first=Math.ceil(scroll/rowHeight),last=Math.floor(scroll/rowHeight)+5;
  const visible=rows.slice(first,last);
  const top=first*rowHeight-scroll;
  useEffect(()=>fold(collapsed),[collapsed]);
  useLayoutEffect(()=>{if(scroller.current)scroller.current.scrollTop=0;setScroll(0)},[page.key,folded]);
  useLayoutEffect(()=>{
    onWindow?.({visible,top,descending:page.descending,collapsed:folded,total:page.seek?undefined:page.total});
  },[JSON.stringify(visible),top,page.descending,folded,page.total]);
  const links=ports;
  const shownPorts=show?links.slice(offset,offset+pageSize):[];
  const named=useRequest(shownPorts.length?{type:'page',ids:[...new Set(shownPorts.flatMap(p=>[p.ref.id,p.target]))].slice(0,100)}:undefined);
  const nameOf=(id:string)=>named?.data?.items.find(item=>item.ref.id===id)?.name??'…';
  function jump(id:string){fold(false);page.jump(id);showPorts(false)}
  const count=(slot:string)=>new Set(links.filter(port=>port.slot===slot).map(p=>p.edge)).size;
  // Lines already reach the rows in view. Name only the ones that do not.
  const above=count('top'),under=count('bottom');
  const caption=folded?count('header')+(count('header')===1?' link':' links'):[above&&'↑ '+above,under&&'↓ '+under].filter(Boolean).join(' · ');
  const many=page.total??rows.length;
  return <section className="lr-rows" data-row-parent={parent.id} onWheel={e=>e.stopPropagation()}
    onPointerDown={e=>e.stopPropagation()}>
    <div className="lr-fold">
      <Button aria-label={(folded?'Expand':'Collapse')+' rows of '+name} aria-expanded={!folded} onClick={()=>fold(!folded)}>
        {folded?<ChevronRight size={14}/>:<ChevronDown size={14}/>}{many} {many===1?'row':'rows'}
      </Button>
      {!!caption&&!!links.length&&<Popover.Root open={show} onOpenChange={open=>{showPorts(open);setOffset(0)}}>
        <Popover.Trigger asChild><Button aria-label={'Show '+new Set(links.map(p=>p.edge)).size+' links for '+name}>
          {caption}
        </Button></Popover.Trigger>
        <Popover.Portal><Popover.Content className="lk-kit lk-menu lr-ports" sideOffset={4} collisionPadding={10}>
          <Pager offset={offset} total={links.length} onChange={setOffset} label="endpoints"/>
          {shownPorts.map(port=><Button key={port.edge+'/'+port.ref.id+'/'+port.side}
            onClick={()=>jump(port.ref.id)}>
            {port.side==='source'?nameOf(port.ref.id)+' → '+nameOf(port.target):nameOf(port.edge.split('/')[0])+' → '+nameOf(port.ref.id)}
          </Button>)}
        </Popover.Content></Popover.Portal>
      </Popover.Root>}
    </div>
    {!folded&&<>
      <div data-row-scroll ref={scroller} onScroll={e=>setScroll(e.currentTarget.scrollTop)}>
        {rows.map(row=><button type="button" key={row.ref.id} data-row-id={row.ref.id} aria-label={'Row '+(row.name??'without a name')} onClick={()=>onSelect(row.ref.id)}>
          <span>{row.name??'Untitled'}</span>
          {cells?.some(c=>builtin(c)&&c.key==='order')&&<code>{row.order}</code>}
          {editable&&cells&&<Cells columns={cells} row={row} rows={rows}/>}
        </button>)}
        {!rows.length&&!page.loading&&<small>No rows</small>}
      </div>
      {(many>12||page.seek||page.next||page.previous||page.error)&&<RowNavigation page={page} compact/>}
    </>}
  </section>;
}
