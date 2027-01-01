import {useEffect,useReducer,useRef,useState,type ReactNode} from 'react';
import {EditorContent,useEditor,useEditorState,type Editor} from '@tiptap/react';
import {BubbleMenu,FloatingMenu} from '@tiptap/react/menus';
import {Placeholder} from '@tiptap/extensions';
import {Bold,Check,Code,Heading2,Heading3,Italic,Link2,List,ListChecks,ListOrdered,Plus,Quote,SquareCode,Strikethrough,Table2,Trash2,type LucideIcon} from 'lucide-react';
import {Button} from '../kit/Controls';
import {extensions,keeps,read,write} from './markdown';
import {ordered,useStaged} from './inline';
import './richtext.css';

const media=(query:string)=>typeof matchMedia!=='undefined'&&matchMedia(query).matches;

// `line` is a sentence or two: words get a format, and Enter finishes it.
type Props={text:string,label:string,placeholder:string,editable:boolean,full?:boolean,line?:boolean,start?:boolean,
  save:(before:string,next:string)=>Promise<unknown>,fallback:ReactNode,openSource:()=>void};
// The text is edited where it is read. There is no second look for editing.
export default function RichText(props:Props){
  // Decided once per text from outside. What is typed here always fits.
  const typed=useRef<string>(undefined),known=useRef<{text:string,keeps:boolean}>(undefined);
  if(props.text!==typed.current&&known.current?.text!==props.text)known.current={text:props.text,keeps:keeps(props.text)};
  const lost=known.current?.keeps===false;
  // A click that came before the editor was ready still counts.
  useEffect(()=>{if(lost&&props.start)props.openSource()},[lost]);
  return lost?<>{props.fallback}</>:<Surface {...props} typed={typed}/>;
}
function Surface({text,label,placeholder,editable,full,line,start,save,typed}:Props & {typed:{current?:string}}){
  const before=useRef(text),origin=useRef(text),last=useRef(text),wait=useRef<ReturnType<typeof setTimeout>>(undefined);
  const collect=useRef(()=>{});
  // Runs before the staged text is flushed when the record is left.
  useEffect(()=>()=>collect.current(),[]);
  const [ordering]=useState(()=>ordered(before,(from,next)=>saving.current(from,next)));
  const saving=useRef(save);saving.current=save;
  const staged=useStaged(text,ordering,undefined,1200);
  const [focused,focus]=useState(false);
  const [initial]=useState(()=>({extensions:[...extensions,Placeholder.configure({placeholder})],content:read(text).toJSON()}));
  const editor=useEditor({...initial,editable,autofocus:start?'end':false,injectCSS:false,enableInputRules:line?['bold','italic','code','link']:true,shouldRerenderOnTransaction:false,
    editorProps:{attributes:{role:'textbox','aria-multiline':'true','aria-label':label,'aria-readonly':String(!editable)},
      handleKeyDown:(_,event)=>{
        // A short text works like a field: Escape takes back what was typed.
        if(line&&event.key==='Escape'&&!event.isComposing)back.current();
        if(event.key==='Escape'||event.key==='Enter'&&(line?!event.isComposing:event.metaKey||event.ctrlKey)){event.preventDefault();event.stopPropagation();(event.target as HTMLElement).blur();return true}
        return false;
      }},
    onUpdate:({editor})=>{
      const put=()=>{
        clearTimeout(wait.current);wait.current=undefined;collect.current=()=>{};
        const next=write(editor.state.doc,origin.current);
        if(next!==last.current){last.current=typed.current=next;staged.change(next)}
      };
      collect.current=put;
      // A very long article is read out when typing pauses.
      if(origin.current.length<20_000)put();else{clearTimeout(wait.current);wait.current=setTimeout(put,300)}
    },
    // The empty line after a table or code is there from the start.
    onCreate:({editor})=>editor.view.dispatch(editor.state.tr.setMeta('addToHistory',false)),
    onFocus:()=>{entered.current=last.current;focus(true)},onBlur:()=>{focus(false);collect.current();void flush.current()}});
  const entered=useRef(text),back=useRef(()=>{});
  back.current=()=>{
    clearTimeout(wait.current);wait.current=undefined;collect.current=()=>{};
    if(last.current===entered.current)return;
    editor?.chain().setContent(read(entered.current).toJSON(),{emitUpdate:false}).run();
    last.current=typed.current=entered.current;
    staged.change(entered.current);
  };
  const flush=useRef(staged.flush);
  flush.current=staged.flush;
  function show(next:string){
    origin.current=last.current=before.current=next;
    const at=editor?.state.selection.from??0;
    editor?.chain().setMeta('addToHistory',false).setContent(read(next).toJSON(),{emitUpdate:false}).setTextSelection(Math.min(at,editor.state.doc.content.size)).run();
  }
  // Undo, an agent or another window changed the text.
  useEffect(()=>{if(!staged.dirty&&staged.value!==last.current)show(staged.value)},[staged.value,staged.dirty]);
  useEffect(()=>{if(editor&&editor.isEditable!==editable)editor.setEditable(editable,false)},[editor,editable]);
  const box=useRef<HTMLDivElement>(null),[clipped,clip]=useState(false);
  useEffect(()=>{
    const node=box.current;
    if(full||line||!node)return;
    const watch=new ResizeObserver(()=>clip(node.scrollHeight>node.clientHeight+4));
    watch.observe(node);if(node.firstElementChild)watch.observe(node.firstElementChild);
    return ()=>watch.disconnect();
  },[editor,full]);
  const [scroller,findScroller]=useState<HTMLElement|Window>();
  useEffect(()=>{
    let node=box.current?.parentElement;
    while(node&&!/auto|scroll/.test(getComputedStyle(node).overflowY))node=node.parentElement;
    findScroller(node??window);
  },[editor]);
  if(!editor)return null;
  // The tools float beside the words they act on, so the page never moves.
  const place={scrollTarget:scroller,shift:{padding:8},flip:true,hide:true} as const;
  return <>
    {full&&<Contents editor={editor}/>}
    <div ref={box} className="lrt-text" data-full={full||undefined} data-line={line||undefined} data-editable={editable||undefined} data-clipped={!focused&&clipped||undefined}><EditorContent editor={editor}/></div>
    {editable&&scroller&&<BubbleMenu editor={editor} appendTo={()=>document.body} className="lk-kit lrt-bubble" options={{...place,placement:'top'}}
      shouldShow={({editor,element,view,state})=>(view.hasFocus()||element.contains(document.activeElement))&&editor.isEditable&&
        (!state.selection.empty&&!!state.doc.textBetween(state.selection.from,state.selection.to)||!!full&&editor.isActive('table'))}><Tools editor={editor} full={full} line={line}/></BubbleMenu>}
    {editable&&full&&scroller&&<FloatingMenu editor={editor} appendTo={()=>document.body} className="lk-kit lrt-insert" options={{...place,flip:false,...media('(max-width:700px)')?{placement:'right-start',offset:8}:{placement:'left-start',offset:6}}}
      shouldShow={({view,state})=>{const {$anchor,empty}=state.selection;return view.hasFocus()&&view.editable&&empty&&$anchor.depth===1&&$anchor.parent.type.name==='paragraph'&&!$anchor.parent.childCount}}><Insert editor={editor}/></FloatingMenu>}
    {staged.error&&<div role="alert" className="lk-error lrt-error">{staged.error}
      {/somewhere else/.test(staged.error)&&<span onMouseDown={event=>event.preventDefault()}><Button onClick={()=>{before.current=text;void staged.flush()}}>Keep mine</Button>
        <Button onClick={()=>{staged.cancel();show(text)}}>Take the other text</Button></span>}</div>}
  </>;
}

function Contents({editor}:{editor:Editor}){
  const headings=useEditorState({editor,selector:({editor})=>{
    const list:{text:string,at:number}[]=[];
    editor.state.doc.forEach((node,at)=>{if(node.type.name==='heading'&&node.childCount)list.push({text:node.textContent,at})});
    return list;
  }});
  return headings.length>1?<nav aria-label="Contents">{headings.map(({text,at})=><a key={at} href="#article" onClick={event=>{
    event.preventDefault();
    (editor.view.nodeDOM(at) as HTMLElement|null)?.scrollIntoView({block:'start',behavior:media('(prefers-reduced-motion: reduce)')?'auto':'smooth'});
    if(editor.isEditable)editor.chain().setTextSelection(at+1).focus(undefined,{scrollIntoView:false}).run();
  }}>{text}</a>)}</nav>:null;
}

// An empty line offers what can stand in it.
const blocks:[string,LucideIcon,(chain:ReturnType<Editor['chain']>)=>ReturnType<Editor['chain']>][]=[
  ['Heading',Heading2,chain=>chain.toggleHeading({level:2})],['Subheading',Heading3,chain=>chain.toggleHeading({level:3})],
  ['Bulleted list',List,chain=>chain.toggleBulletList()],['Numbered list',ListOrdered,chain=>chain.toggleOrderedList()],['Checklist',ListChecks,chain=>chain.toggleTaskList()],
  ['Table',Table2,chain=>chain.insertTable({rows:3,cols:3,withHeaderRow:true})],['Quote',Quote,chain=>chain.toggleBlockquote()],['Code block',SquareCode,chain=>chain.toggleCodeBlock()]];
function Insert({editor}:{editor:Editor}){
  const [open,toggle]=useState(false);
  // Typing or moving on closes the list.
  useEffect(()=>{const close=()=>toggle(false);editor.on('transaction',close);editor.on('blur',close);return ()=>{editor.off('transaction',close);editor.off('blur',close)}},[editor]);
  return <div onMouseDown={event=>event.preventDefault()}>
    <Button variant="icon" aria-label="Add a block" title="Add a block" aria-expanded={open} onClick={()=>toggle(!open)}><Plus size={16}/></Button>
    {open&&<div className="lk-menu lrt-blocks" role="group" aria-label="Blocks">{blocks.map(([name,Icon,go])=><button type="button" key={name} onClick={()=>{toggle(false);go(editor.chain().focus()).run()}}><Icon size={15}/>{name}</button>)}</div>}
  </div>;
}

function Tools({editor,full,line}:{editor:Editor,full?:boolean,line?:boolean}){
  const on=useEditorState({editor,selector:({editor})=>({bold:editor.isActive('bold'),italic:editor.isActive('italic'),strike:editor.isActive('strike'),code:editor.isActive('code'),
    h2:editor.isActive('heading',{level:2}),h3:editor.isActive('heading',{level:3}),bullet:editor.isActive('bulletList'),ordered:editor.isActive('orderedList'),tasks:editor.isActive('taskList'),
    quote:editor.isActive('blockquote'),block:editor.isActive('codeBlock'),table:editor.isActive('table'),words:!editor.state.selection.empty,link:editor.isActive('link')})});
  const [address,setAddress]=useState<string>(),[,redraw]=useReducer((n:number)=>n+1,0);
  const run=(go:(chain:ReturnType<Editor['chain']>)=>ReturnType<Editor['chain']>)=>()=>{go(editor.chain().focus()).run();redraw()};
  const tool=(name:string,Icon:LucideIcon,active:boolean,go:Parameters<typeof run>[0])=><Button variant="icon" aria-label={name} title={name} aria-pressed={active} onClick={run(go)}><Icon size={15}/></Button>;
  if(address!==undefined)return <form className="lrt-tools" onMouseDown={e=>e.stopPropagation()} onSubmit={event=>{
      event.preventDefault();
      const href=address.trim(),full=/^[a-z][a-z\d+.-]*:/i.test(href)?href:'https://'+href;
      if(!href)run(chain=>chain.extendMarkRange('link').unsetLink())();
      else if(editor.state.selection.empty&&!on.link)run(chain=>chain.insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href:full}}]}))();
      else run(chain=>chain.extendMarkRange('link').setLink({href:full}))();
      setAddress(undefined);
    }}><input autoFocus className="lk-input" aria-label="Link address" placeholder="Paste an address" value={address} onChange={event=>setAddress(event.target.value)}
      onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setAddress(undefined);editor.commands.focus()}}} onBlur={()=>setAddress(undefined)}/>
    <Button type="submit" variant="icon" aria-label="Set link" title="Set link" onMouseDown={event=>event.preventDefault()}><Check size={15}/></Button></form>;
  // A press on a tool must not take the caret out of the text.
  const cells=on.table&&<><Button onClick={run(chain=>chain.addRowAfter())}>+ Row</Button><Button onClick={run(chain=>chain.addColumnAfter())}>+ Column</Button>
    <Button onClick={run(chain=>chain.deleteRow())}>− Row</Button><Button onClick={run(chain=>chain.deleteColumn())}>− Column</Button>
    {tool('Delete table',Trash2,false,chain=>chain.deleteTable())}</>;
  if(full&&on.table&&!on.words)return <div className="lrt-tools" role="toolbar" aria-label="Table" onMouseDown={event=>event.preventDefault()}>{cells}</div>;
  return <div className="lrt-tools" role="toolbar" aria-label="Formatting" onMouseDown={event=>event.preventDefault()}>
    {!line&&tool('Heading',Heading2,on.h2,chain=>chain.toggleHeading({level:2}))}
    {full&&tool('Subheading',Heading3,on.h3,chain=>chain.toggleHeading({level:3}))}
    {tool('Bold',Bold,on.bold,chain=>chain.toggleBold())}
    {tool('Italic',Italic,on.italic,chain=>chain.toggleItalic())}
    {full&&tool('Strikethrough',Strikethrough,on.strike,chain=>chain.toggleStrike())}
    {tool('Code',Code,on.code,chain=>chain.toggleCode())}
    <Button variant="icon" aria-label="Link" title="Link" aria-pressed={on.link} onClick={()=>setAddress(String(editor.getAttributes('link').href??''))}><Link2 size={15}/></Button>
    {!line&&<><i/>
      {tool('Bulleted list',List,on.bullet,chain=>chain.toggleBulletList())}
      {tool('Numbered list',ListOrdered,on.ordered,chain=>chain.toggleOrderedList())}
      {tool('Checklist',ListChecks,on.tasks,chain=>chain.toggleTaskList())}</>}
    {full&&<>{tool('Quote',Quote,on.quote,chain=>chain.toggleBlockquote())}{tool('Code block',SquareCode,on.block,chain=>chain.toggleCodeBlock())}
      {cells&&<><i/>{cells}</>}</>}
  </div>;
}
