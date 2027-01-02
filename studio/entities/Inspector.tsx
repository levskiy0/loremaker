import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {BookOpen,Camera,Redo2,Shapes,Undo2,X} from 'lucide-react';
import {Button,Field,TagInput} from '../kit/Controls';
import {PlainText} from './PlainText';
import {Resizer,useWidth} from '../kit/Resizer';
import {Group} from '../kit/Group';
import {Arrival} from '../kit/Arrival';
import {Confirmation} from '../kit/Overlays';
import {DefinitionPicker,TextField,useSchema} from '../schema/controls';
import type {SessionClient} from '../host';
import {Reading} from './Reading';
import {Cap,Presentation} from './Presentation';
import {Fields,Reference,Relations} from './Fields';
import {Glyph,PicturePicker} from './Picture';
import {usePanel} from './panels';
import {PanelBack} from './SidePanel';
import {entity,modified,hasPendingNumber,type Draft,type Entity} from './Drafts';
import {lasting,More,useFaces,useFields,useWorkspace} from './data';

export function DraftWarning({reload}:{reload:()=>void}){
  return <div className="lk-warning" role="alert"><strong>External changes</strong>
    <div>The project changed. Your draft has been kept.</div><Button onClick={reload}>Reload</Button>
  </div>;
}
function Editor({draft,full}:{draft:Draft,full:boolean}){
  const {project,base,editable}=useSchema();
  const {drafts,focus,onSelect,save,discard,error,busy}=useWorkspace();
  const [confirm,setConfirm]=useState<'discard'|'reload'>();
  const [appearance,toggle]=useState(focus==='appearance');
  const [preview,setPreview]=useState(false);
  const {ref,original}=draft;
  const doc=entity(draft);
  const dirty=modified(draft);
  const conflict=base!==draft.base;
  const schema=useFields(doc.category,doc.category===original?.category?[ref.id]:[],false,focus);
  const face=useFaces(doc.category?[doc.category]:[]).faces.get(doc.category);
  const form=useRef<HTMLFormElement>(null);
  function change(patch:Partial<Entity>){if(!busy)drafts.put(ref,draft.base,patch)}
  function cancel(){if(!busy)dirty?setConfirm('discard'):discard()}
  useEffect(()=>{
    const field=form.current?.querySelector<HTMLElement>('[data-active-field] :is(input,button,textarea)');
    if(focus&&field)field.focus();
    else if(!focus||focus==='appearance')form.current?.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
  },[focus,!!schema.data&&!!focus]);
  return <form ref={form} className="lk-kit lk-drawer li-inspector la-editor" data-draft={dirty||undefined}
    aria-label={original?'Edit entity':'Create entity'} onSubmit={e=>{e.preventDefault();save()}}>
    <Cap category={original?'Edit '+(face?.categoryName??'entity'):'Create entity'} face={face}>
      {dirty&&<small>Pending</small>}
      <Button variant="icon" aria-label="Undo" title="Undo" disabled={!draft.undo.length||busy} onClick={()=>drafts.undo(ref)}><Undo2 size={16}/></Button>
      <Button variant="icon" aria-label="Redo" title="Redo" disabled={!draft.redo.length||busy} onClick={()=>drafts.redo(ref)}><Redo2 size={16}/></Button>
      {!full&&<Button variant="icon" aria-label="Close inspector" onClick={()=>onSelect()}><X size={18}/></Button>}
    </Cap>
    {conflict&&<DraftWarning reload={()=>setConfirm('reload')}/>}
    <div className="lk-body" inert={busy}>
      <div className="le-intro">
        <div className="li-identity">
          <button type="button" className="li-picture" aria-label="Change image" onClick={()=>toggle(!appearance)}>
            <Glyph face={face} doc={doc}/><Camera size={16}/>
          </button>
          <input aria-label="Entity name" data-initial-focus required className="le-name" value={doc.name??''}
            onChange={e=>change({name:e.target.value})} placeholder="Entity name"/>
          <Button variant="icon" aria-label="Appearance" title="Appearance" aria-expanded={appearance} onClick={()=>toggle(!appearance)}><Shapes size={17}/></Button>
        </div>
        {appearance&&<PicturePicker doc={doc} change={change}/>}
        <PlainText still className="lk-input la-lead" label="Description" placeholder="Add a description…" value={doc.description??''}
          onChange={text=>change({description:text||undefined})}/>
      </div>
      <div className="le-properties">
        <DefinitionPicker label="Category" kind="category" value={doc.category}
          onChange={category=>change({category})}/>
        <Reference label="Parent" exclude={ref.id} value={doc.parent?{project,id:doc.parent}:undefined}
          onChange={next=>change({parent:next?.id})}/>
        <TextField type="number" step="any" label="Order" value={doc.order} onChange={v=>change({order:v===''?undefined:Number(v)})}/>
        <Field label="Tags"><TagInput value={doc.tags??[]} pending={draft.tagDraft??''}
          onDraft={text=>drafts.setTagDraft(ref,text)} onChange={tags=>change({tags})}/></Field>
      </div>
      {!!schema.data?.items.length&&<Group id="edit/properties" title="Properties" open={!!focus&&!focus.startsWith('relation:')&&focus!=='appearance'}>
        <Fields schema={schema.data} id={ref.id} values={doc.attributes} original={original?.attributes} focus={focus}
          onChange={attributes=>change({attributes})}/>
        <More {...schema} label="properties"/>
      </Group>}
      {lasting(schema.error)&&<p role="alert">Properties unavailable. Check your project revision.</p>}
      <Relations key={focus?.startsWith('relation:')?focus:undefined} source={original?.id}
        original={original?.relations} focus={focus} edges={doc.relations??[]} onChange={relations=>change({relations})}/>
      <Group id="edit/article" title="Article" closed={!original?.body} className="la-source" icon={<BookOpen size={15}/>}
        action={<span className="la-acts"><Button aria-pressed={preview} onClick={()=>setPreview(!preview)}>{preview?'Edit source':'Preview'}</Button></span>}>
        {preview?<Reading source={doc.body} contents/>:<textarea className="lk-input" aria-label="Article source"
          value={doc.body} rows={full?14:6} onChange={event=>change({body:event.target.value})}/>}
      </Group>
    </div>
    {error&&<div role="alert" className="lk-warning">{error}</div>}
    <footer>
      <Button disabled={busy} onClick={cancel}>Cancel</Button>
      <Button variant="primary" type="submit" disabled={busy||!editable||conflict||!dirty||hasPendingNumber(draft.patch)||!doc.name?.trim()||!doc.category}>
        {busy?'Saving…':'Save'}
      </Button>
    </footer>
    {confirm&&<Confirmation title={confirm==='reload'?'Reload from disk?':'Discard changes?'}
      action={confirm==='reload'?'Discard and reload':'Discard'} onCancel={()=>setConfirm(undefined)} onConfirm={discard}>
      <p>Unsaved changes to this entity will be lost.</p>
    </Confirmation>}
  </form>;
}

export function Inspector({refId,full=false}:{refId:string,client:SessionClient,full?:boolean}){
  const {drafts,onSelect}=useWorkspace();
  const {client,project,editable}=useSchema();
  const draft=editable?drafts.read({project,id:refId}):undefined;
  // The returned article loads asynchronously. Only restore the same entity
  // and never take focus from a control the user reached in the meantime.
  const key=project+'/'+refId;
  const editing=useRef<string|undefined>(undefined);
  useLayoutEffect(()=>{
    // Publication can temporarily suspend editing before the receipt arrives.
    if(draft)editing.current=key;
    else if(editing.current!==key)editing.current=undefined;
  },[draft,key]);
  const restore=useCallback((button:HTMLButtonElement|null)=>{
    if(!button||editing.current!==key)return;
    editing.current=undefined;
    if(document.activeElement===document.body)button.focus({preventScroll:true});
  },[key]);
  const content=draft?<Editor draft={draft} full={full}/>:<Presentation refId={refId} full={full} editRef={restore}/>;
  const {item:known,face}=!draft&&client?.answers?.known(refId)||{};
  const frame=useRef<HTMLElement>(null),size=useWidth('inspector'),{hidden,back,closeAll}=usePanel(frame,()=>onSelect(),!full);
  return full?<article className="li-inspector la-wiki" key={refId}>{content}</article>:
    <aside aria-label="Inspector" className="lk-kit lk-drawer li-inspector la-inspector" key={refId} ref={frame} style={size.style} hidden={hidden}
      onClick={back&&(event=>{if((event.target as Element).closest('[aria-label="Close inspector"]'))closeAll()})}>
      <Resizer target={frame} {...size}/><PanelBack back={back}/><Arrival of={key} kind="form" head={known&&<>
        <Cap category={face?.categoryName??''} face={face}><Button variant="icon" tabIndex={-1}><X size={18}/></Button></Cap>
        <div className="lk-body"><div className="le-intro"><div className="li-identity"><span className="li-picture"><Glyph face={face}/></span><div className="li-known">{known.name}</div></div></div></div></>}>{content}</Arrival></aside>;
}
