import {useLayoutEffect,useRef,useState} from 'react';
import {ArrowUpRight,FolderPlus,FolderSymlink,Link2,RefreshCw,Unlink} from 'lucide-react';
import {Button,Pager,pageSize,pageStart} from './kit/Controls';
import {Drawer} from './kit/Overlays';
import {useSchema} from './schema/controls';
import {More,useRequest,useWindow,useWorkspace} from './entities/data';
import {readDocument,type Header,type Ref,type Resolved,type SessionClient} from './host';

export const compactId=(id:string)=>id.length<=16?id:'…'+id.slice(-8);
export const address=({project,id}:Ref)=>project===id?id:project+'/'+id;

export function projectLabels(refs:Ref[],items?:Resolved[]){
  const titles=items?.map(item=>item.state==='ready'?item.kind==='project'?item.name:item.projectName:undefined);
  return refs.map((ref,index)=>{
    const title=titles?.[index];
    if(!title)return compactId(ref.project);
    return titles?.some((name,i)=>name===title&&refs[i].project!==ref.project)?title+' · '+compactId(ref.project):title;
  });
}

export function targetLabel(target?:Resolved) {
  if(!target)return 'Checking…';
  if(target.state==='ready')return target.name??compactId(target.ref.id);
  if(target.state==='denied')return 'Access denied';
  if(target.state==='ambiguous')return 'Duplicate project · Relink to choose a folder';
  if(target.reason==='unsupported')return 'Unsupported target';
  if(target.reason==='missing')return 'Target missing';
  return 'Unavailable';
}

function projectLink(value:unknown):value is Ref {
  return !!value&&typeof value==='object'&&'project' in value&&'id' in value&&Object.keys(value).length===2&&
    typeof value.project==='string'&&/^[a-z0-9][a-z0-9_-]*$/.test(value.project)&&value.project===value.id;
}

function Target({target}:{target:Ref}){
  const page=useWindow({type:'workspaceResolve',ref:target,article:true} as const);
  const item=page.data?.resolved;
  const {refreshWorkspace}=useWorkspace();
  return <>
    <div className="le-heading"><small title={address(target)}>
      {item?.state==='ready'&&item.kind!=='project'?item.projectName??compactId(target.project):compactId(target.project)}
    </small>
      <Button aria-label="Refresh target" onClick={refreshWorkspace}><RefreshCw size={15}/>Refresh</Button>
    </div>
    <h3>{page.error?'Unavailable':targetLabel(item)}</h3>
    {item?.state==='ready'&&<>
      <small>{item.kind} · Read only</small>
      {item.body&&<p className="ls-linked-article">{item.body}</p>}
      <More {...page} label="article section"/>
    </>}
  </>;
}

export function Workspace({client,initial,close}:{client:SessionClient,initial?:Ref,close:()=>void}){
  const {project,base,editable}=useSchema();
  const [target,visit]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [offset,setOffset]=useState(0);
  const current=useRef(false);
  useLayoutEffect(()=>{
    current.current=editable;
    return ()=>{current.current=false};
  },[editable]);
  const source={project,id:project};
  const header=useRequest(editable&&!target?{type:'get',ref:source}:undefined)?.data?.header;
  const links=header?.links;
  const saved=Array.isArray(links)?links.filter(projectLink).filter(link=>link.project!==project):[];
  const attached=useWindow(!target?{type:'workspace'} as const:undefined);
  const rows=new Map(saved.map(ref=>[ref.project,ref]));
  for(const item of attached.data?.items??[])rows.set(item.ref.project,item.ref);
  const start=Math.min(offset,pageStart(rows.size-1));
  const refs=[...rows.values()].slice(start,start+pageSize);
  const labels=useRequest(refs.length?{type:'workspaceLabels',refs}:undefined);
  const titles=projectLabels(refs,labels?.data?.items);

  async function action(fn:()=>Promise<unknown>){
    if(busy)return;
    setBusy(true);setError('');
    try{await fn()}
    catch(e){
      setError(/IDENTITY_MISMATCH/.test(String(e))?'Choose a folder with the same project ID.':
        'Could not complete this change. Check the folder, project version and access, then retry.');
    }finally{setBusy(false)}
  }
  function attach(expected?:string){
    void action(async()=>{await client.desktop?.attach?.(expected)});
  }
  function link(ref:Ref,remove:boolean){
    void action(async()=>{
      const doc:Header & {body:string}=await readDocument(client,source,base);
      if(doc.links!==undefined&&!Array.isArray(doc.links))throw Error('INVALID_LINKS');
      const previous=doc.links??[];
      const links=remove?previous.filter(value=>!projectLink(value)||value.project!==ref.project):[...previous,ref];
      const review=await client.preview([{op:'put',doc:{...doc,links}}],base);
      if(!current.current||review.counts.blocking||review.counts.review)throw Error('REVIEW_REQUIRED');
      await client.commit(review.reviewId);
    });
  }
  const picker=client.desktop?.attach;
  return <Drawer title={target?'Linked target':'Workspace'} icon={FolderSymlink} open
    onOpenChange={()=>{if(!busy)close()}} onBack={target?()=>{visit(undefined);setError('')}:undefined} error={error}>
    <div className="ls-workspace" inert={busy}>
      {target?<><Target target={target}/>
        {picker&&<Button variant="secondary" onClick={()=>attach(target.project)}>Relink project</Button>}
      </>:<>
        <p>Attached folders are available for this session. Project links are saved by ID and grant no access.</p>
        {picker?<Button variant="primary" onClick={()=>attach()}><FolderPlus size={16}/>Attach project</Button>:
          <p>Launch preview with <code>--workspace &lt;folder&gt;</code> for each project you want to attach.</p>}
        <h3>Projects</h3>
        {!refs.length&&<p role="status">{attached.error?'Workspace unavailable.':attached.data?'No projects attached or linked.':'Loading…'}</p>}
        <Pager offset={start} total={rows.size} onChange={setOffset} label="project links"/>
        {refs.map((ref,index)=>{
          const id=ref.project;
          const title=titles[index];
          const linked=saved.some(link=>link.project===id);
          const connected=attached.data?.items.some(item=>item.ref.project===id);
          const status=labels?.data?.items[index];
          return <section className="li-section" key={id}>
            <Button className="li-row" aria-label={'Open '+title} title={id} onClick={()=>visit(ref)}>
              <FolderSymlink size={17}/><span className="li-target">{labels?.error?'Unavailable':status?.state==='ready'?title:targetLabel(status)}
                <span>{status?.state==='ready'?'':compactId(id)+' · '}{linked?'Linked':'Session only'}</span></span><ArrowUpRight size={15}/>
            </Button>
            <div className="li-actions">
              {!!header&&(linked||status?.state==='ready')&&
                <Button aria-label={(linked?'Unlink':'Link')+' '+title} onClick={()=>link(ref,linked)}>
                  {linked?<Unlink size={14}/>:<Link2 size={14}/>}{linked?'Unlink':'Link project'}
                </Button>}
              {picker&&<Button aria-label={'Relink '+title} onClick={()=>attach(id)}>Relink</Button>}
              {connected&&<Button aria-label={'Detach '+title} onClick={()=>void action(()=>client.query({type:'workspaceDetach',project:id}))}>Detach</Button>}
            </div>
          </section>;
        })}
        <More {...attached} label="attached projects"/>
      </>}
    </div>
  </Drawer>;
}
