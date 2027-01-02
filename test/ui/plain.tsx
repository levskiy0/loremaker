import {useEffect,useRef} from 'react';
import type {PlainProps} from '../../studio/entities/PlainText';

// This test page has no layout, and the real editor cannot type without one. An
// ordinary field keeps the same agreement here. The editor itself is tested in a browser.
export function PlainText({label,value,select,still,caret,invalid,placeholder,readOnly,node,onChange,onFocus,onBlur,onKeyDown}:PlainProps){
  const field=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{
    if(still||readOnly)return;
    field.current!.focus();
    if(select)field.current!.select();else field.current!.setSelectionRange(caret??value.length,caret??value.length);
  },[]);
  return <textarea ref={box=>{field.current=box;node?.(box)}} aria-label={label} aria-invalid={invalid||undefined} placeholder={placeholder} readOnly={readOnly} value={value}
    onChange={event=>onChange(event.target.value)} onFocus={onFocus} onBlur={event=>onBlur?.(event.nativeEvent)} onKeyDown={onKeyDown}/>;
}
export const usePlainText=()=>{};
