import {useEffect,useLayoutEffect,useRef} from 'react';

// A name that is typed right where it stands. It wears the class of the words
// it replaces, so its size, its font and everything around it stay in place.
export function NameText({label,value,className='',done}:{label:string,value:string,className?:string,done:(text?:string)=>void}){
  const box=useRef<HTMLSpanElement>(null),over=useRef(false);
  useLayoutEffect(()=>{
    const node=box.current!;
    node.textContent=value;
    take();
  },[]);
  // A menu that closes takes the focus back to its button. That is not a
  // person leaving: only a press elsewhere or the Tab key is.
  const left=useRef(false),taken=useRef(0);
  function take(){
    const node=box.current;
    if(!node||over.current)return;
    node.focus({preventScroll:true});
    getSelection()?.selectAllChildren(node);
  }
  useEffect(()=>{
    const leave=(event:Event)=>{
      if(event.type==='pointerdown'?!box.current?.contains(event.target as Node):(event as KeyboardEvent).key==='Tab')left.current=true;
    };
    for(const type of ['pointerdown','keydown'])document.addEventListener(type,leave,true);
    return ()=>{for(const type of ['pointerdown','keydown'])document.removeEventListener(type,leave,true)};
  },[]);
  const finish=(text?:string)=>{
    if(over.current)return;
    over.current=true;
    const next=text?.replace(/\s+/g,' ').trim();
    done(next&&next!==value?next:undefined);
  };
  return <span ref={box} className={className} data-typing role="textbox" aria-label={label} contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false}
    onClick={event=>event.stopPropagation()} onDoubleClick={event=>event.stopPropagation()} onBlur={event=>{
      const text=event.currentTarget.textContent??'';
      if(left.current||text!==value)finish(text);
      // At once, so no letter is missed. A menu that insists gets a frame to finish.
      else if(taken.current++<2)queueMicrotask(take);else requestAnimationFrame(take);
    }}
    onPaste={event=>{event.preventDefault();document.execCommand('insertText',false,event.clipboardData.getData('text/plain').replace(/\s+/g,' '))}}
    onKeyDown={event=>{
      event.stopPropagation();
      if(event.nativeEvent.isComposing)return;
      if(event.key==='Enter'){event.preventDefault();finish(event.currentTarget.textContent??'')}
      if(event.key==='Escape'){event.preventDefault();finish()}
    }}/>;
}
