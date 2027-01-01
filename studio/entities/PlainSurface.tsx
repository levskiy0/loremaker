import {useEffect,useRef} from 'react';
import {EditorContent,useEditor} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {Placeholder} from '@tiptap/extensions';
import type {JSONContent} from '@tiptap/core';
import type {PlainProps} from './PlainText';

// Words only: no marks, no blocks, and every line is a line of the value.
const kit=StarterKit.configure({blockquote:false,bold:false,bulletList:false,code:false,codeBlock:false,dropcursor:false,gapcursor:false,hardBreak:false,heading:false,
  horizontalRule:false,italic:false,link:false,listItem:false,listKeymap:false,orderedList:false,strike:false,underline:false,trailingNode:false});
const doc=(text:string):JSONContent=>({type:'doc',content:text.split('\n').map(line=>({type:'paragraph',...line&&{content:[{type:'text',text:line}]}}))});

export default function PlainSurface({label,value,lines,invalid,mono,placeholder='—',caret,className='',onChange,onBlur,onKeyDown}:PlainProps){
  const box=useRef<HTMLDivElement>(null),told=useRef(value),calls=useRef({onChange,onBlur});
  calls.current={onChange,onBlur};
  const editor=useEditor({extensions:[kit,Placeholder.configure({placeholder})],content:doc(value),injectCSS:false,shouldRerenderOnTransaction:false,enableInputRules:false,enablePasteRules:false,
    editorProps:{attributes:{role:'textbox','aria-label':label,'aria-multiline':String(!!lines)},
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
    onCreate:({editor})=>{
      const at=caret===undefined?undefined:caret+1;
      editor.commands.focus(at===undefined?'end':Math.min(at,editor.state.doc.content.size-1),{scrollIntoView:false});
    },
    onUpdate:({editor})=>{told.current=editor.getText({blockSeparator:'\n'});calls.current.onChange(told.current)},
    onBlur:()=>calls.current.onBlur?.()});
  // A value that was set from outside, such as an edit taken back.
  useEffect(()=>{if(editor&&value!==told.current){told.current=value;editor.commands.setContent(doc(value),{emitUpdate:false})}},[value,editor]);
  useEffect(()=>{box.current?.querySelector('[role=textbox]')?.setAttribute('aria-invalid',String(!!invalid))},[editor,invalid]);
  return <div ref={box} className={'lk-plain '+className} data-mono={mono||undefined} onKeyDown={onKeyDown}><EditorContent editor={editor}/></div>;
}
