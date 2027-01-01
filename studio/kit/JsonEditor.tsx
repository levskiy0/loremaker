import { useLayoutEffect, useRef, useState } from 'react';
import { Annotation, Transaction } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { linter } from '@codemirror/lint';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { oneDark } from '@codemirror/theme-one-dark';
import { Braces, Maximize2, Minimize2 } from 'lucide-react';
import { Button } from './Controls';
import { useBackdrop } from './Overlays';
import './json.css';

const controlled=Annotation.define<boolean>();
const lintJson=jsonParseLinter();
export function jsonError(value:string) {
  if(!value.trim())return;
  try{JSON.parse(value)}
  catch(e){return 'Invalid JSON. '+(e instanceof Error?e.message:'Check the syntax.')}
}

// Reindent tokens without converting literals to JS numbers, reordering keys
// or changing escaped string content. Called only on validated JSON.
function format(source:string) {
  const parts:string[]=[];
  let depth=0,previous='';
  const line=()=>'\n'+'  '.repeat(Math.min(depth,32));
  for(const [token] of source.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g)){
    const close=token==='}'||token===']';
    const opened=previous==='{'||previous==='[';
    if(close)depth--;
    if(close?!opened:opened||previous===',')parts.push(line());
    if(previous===':')parts.push(' ');
    parts.push(token);
    if(token==='{'||token==='[')depth++;
    previous=token;
  }
  return parts.join('');
}

type Props={id:string,label:string,value:string,onChange:(value:string)=>void,error?:string};
export function JsonEditor({id,label,value,onChange,error}:Props) {
  const inline=useRef<HTMLDivElement>(null);
  const large=useRef<HTMLDivElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const instance=useRef<EditorView>(null);
  const update=useRef(onChange);
  const [expanded,expand]=useState(false);
  useLayoutEffect(()=>{update.current=onChange});
  useLayoutEffect(()=>{
    const editor=new EditorView({
      parent:inline.current!,doc:value,
      extensions:[
        lineNumbers(),highlightActiveLineGutter(),foldGutter(),history(),drawSelection(),
        indentUnit.of('  '),indentOnInput(),bracketMatching(),closeBrackets(),
        keymap.of([...closeBracketsKeymap,...defaultKeymap,...historyKeymap,...foldKeymap]),
        json(),oneDark,highlightActiveLine(),EditorView.lineWrapping,
        EditorView.contentAttributes.of({id,'aria-label':label,'aria-multiline':'true',spellcheck:'false'}),
        linter(view=>view.state.doc.toString().trim()?lintJson(view):[],{delay:250}),
        EditorView.updateListener.of(change=>{
          if(change.transactions.some(tr=>tr.docChanged&&!tr.annotation(controlled))){
            update.current(change.state.doc.toString());
          }
        })
      ]
    });
    instance.current=editor;
    return ()=>{editor.destroy();instance.current=null};
  },[id,label]);
  useLayoutEffect(()=>{
    const view=instance.current!;
    if(view.state.doc.toString()!==value){
      // Undo, reset and incoming props already belong to the caller's history.
      view.dispatch({changes:{from:0,to:view.state.doc.length,insert:value},
        annotations:[controlled.of(true),Transaction.addToHistory.of(false)]});
    }
    view.contentDOM.setAttribute('aria-invalid',String(!!error));
    if(error)view.contentDOM.setAttribute('aria-describedby',id+'-error');
    else view.contentDOM.removeAttribute('aria-describedby');
  },[id,value,error]);
  useLayoutEffect(()=>{
    if(!expanded)return;
    const overlay=dialog.current!, view=instance.current!, parent=inline.current!;
    const scroll=view.scrollDOM.scrollTop;
    large.current!.append(view.dom);
    overlay.showModal();
    view.requestMeasure();view.focus();view.scrollDOM.scrollTop=scroll;
    return ()=>{
      const y=view.scrollDOM.scrollTop;
      overlay.close();
      if(instance.current===view){
        parent.append(view.dom);view.requestMeasure();view.focus();view.scrollDOM.scrollTop=y;
      }
    };
  },[expanded]);
  // Its words live in the field below, so nothing is lost.
  const backdrop=useBackdrop(()=>expand(false),true);
  function formatJson(){
    const view=instance.current!;
    const source=view.state.doc.toString();
    if(!source.trim()||jsonError(source))return;
    const formatted=format(source);
    if(formatted!==source)view.dispatch({changes:{from:0,to:view.state.doc.length,insert:formatted},userEvent:'input.format'});
    view.focus();
  }
  function toolbar(wide:boolean){
    const action=(wide?'Collapse ':'Expand ')+label;
    return <div className="lj-tools">
      <Braces size={14}/><strong>{wide?label:'JSON'}</strong>
      <Button onClick={formatJson} disabled={!value.trim()||!!error} aria-label="Format JSON">Format</Button>
      <Button variant="icon" title={action} aria-label={action} onClick={()=>expand(!wide)}>
        {wide?<Minimize2 size={14}/>:<Maximize2 size={14}/>}
      </Button>
    </div>;
  }
  return <div className="lj-editor" data-invalid={!!error}>
    {toolbar(false)}
    <div ref={inline}/>
    <dialog className="lk-kit lj-large" ref={dialog} aria-label={label} {...backdrop.props}
      onCancel={e=>{e.preventDefault();e.stopPropagation();expand(false)}}>
      {toolbar(true)}
      <div className="lj-space" ref={large}/>
      {error&&<div role="alert" className="lk-warning">{error}</div>}
    </dialog>
  </div>;
}
