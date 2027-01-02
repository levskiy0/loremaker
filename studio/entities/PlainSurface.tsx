import {useEffect,useLayoutEffect,useRef} from 'react';
import {EditorContent,useEditor} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {Placeholder} from '@tiptap/extensions';
import type {JSONContent} from '@tiptap/core';
import type {PlainProps} from './PlainText';

// Words only: no marks, no blocks, and every line is a line of the value.
const kit=StarterKit.configure({blockquote:false,bold:false,bulletList:false,code:false,codeBlock:false,dropcursor:false,gapcursor:false,hardBreak:false,heading:false,
  horizontalRule:false,italic:false,link:false,listItem:false,listKeymap:false,orderedList:false,strike:false,underline:false,trailingNode:false});
const doc=(text:string):JSONContent=>({type:'doc',content:text.split('\n').map(line=>({type:'paragraph',...line&&{content:[{type:'text',text:line}]}}))});

export default function PlainSurface({label,value,lines,invalid,mono,placeholder='—',caret,className='',select,still,textClass,readOnly,node,onChange,onFocus,onBlur,onKeyDown}:PlainProps){
  const box=useRef<HTMLDivElement>(null),told=useRef(value),calls=useRef({onChange,onFocus,onBlur,node});
  calls.current={onChange,onFocus,onBlur,node};
  const editor=useEditor({editable:!readOnly,extensions:[kit,Placeholder.configure({placeholder})],content:doc(value),injectCSS:false,shouldRerenderOnTransaction:false,enableInputRules:false,enablePasteRules:false,
    editorProps:{attributes:{role:'textbox','aria-label':label,'aria-multiline':String(!!lines),spellcheck:'false',...textClass&&{class:textClass}},
      // The editor has no use for Escape, but would mark it as used up. It belongs to the owner too.
      handleDOMEvents:{keydown:(_,event)=>event.key==='Escape'&&!event.isComposing},
      // What is pasted comes as words, on one line unless the field has several.
      handlePaste:(view,event)=>{
        const text=event.clipboardData?.getData('text/plain')??'';
        if(lines&&/\n/.test(text))return false;
        view.dispatch(view.state.tr.insertText(text.replace(/\s+/g,' ')).scrollIntoView());
        return true;
      },
      // Enter belongs to whoever owns the field. A new line is made with Shift.
      handleKeyDown:(view,event)=>{
        if(event.key!=='Enter'||event.isComposing)return false;
        if(lines&&event.shiftKey){view.dispatch(view.state.tr.split(view.state.selection.from).scrollIntoView());return true}
        return true;
      }},
    onUpdate:({editor})=>{told.current=editor.getText({blockSeparator:'\n'});calls.current.onChange(told.current)},
    onFocus:()=>calls.current.onFocus?.(),onBlur:({event})=>{if(!gone.current)calls.current.onBlur?.(event)}});
  // A field that is taken away loses its focus too. Nobody left it, and after Escape that would save the words.
  const gone=useRef(false);
  useLayoutEffect(()=>{gone.current=false;return ()=>{gone.current=true}},[]);
  // At once, not a frame later: the next letter is already on its way.
  useLayoutEffect(()=>{
    if(still||!editor)return;
    const {size}=editor.state.doc.content;
    editor.commands.setTextSelection(select?{from:1,to:Math.max(1,size-1)}:Math.min(caret===undefined?size-1:caret+1,size-1));
    editor.view.focus();
  },[editor]);
  // A value that was set from outside, such as an edit taken back.
  useEffect(()=>{if(editor&&value!==told.current){told.current=value;editor.commands.setContent(doc(value),{emitUpdate:false})}},[value,editor]);
  useEffect(()=>{box.current?.querySelector('[role=textbox]')?.setAttribute('aria-invalid',String(!!invalid))},[editor,invalid]);
  useEffect(()=>{calls.current.node?.(box.current?.querySelector<HTMLElement>('[role=textbox]')??null);return ()=>calls.current.node?.(null)},[editor]);
  // A form that is switched off switches its fields off, and an editor is no field to the browser.
  useEffect(()=>{const may=!readOnly&&!box.current?.closest('fieldset:disabled');if(editor&&editor.isEditable!==may)editor.setEditable(may,false)});
  return <div ref={box} className={'lk-plain '+className} data-mono={mono||undefined} onKeyDown={onKeyDown}><EditorContent editor={editor}/></div>;
}
