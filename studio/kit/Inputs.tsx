import {useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode,type KeyboardEvent} from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import { Button, type Option } from './Controls';

type BooleanProps = {
  label:string, checked:boolean, onChange:(value:boolean)=>void, disabled?:boolean, hideLabel?:boolean
};
function Toggle({label,checked,onChange,disabled,hideLabel,mixed=false,kind}:BooleanProps & {
  mixed?:boolean, kind:'checkbox'|'switch'
}) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{ref.current!.indeterminate = mixed});
  return <label className={'lk-toggle lk-'+kind}>
    <input ref={ref} type="checkbox" role={kind} aria-label={label} checked={checked}
      disabled={disabled} onChange={event=>onChange(event.target.checked)}/>
    <span aria-hidden="true">{kind==='checkbox' && (mixed?<Minus size={13}/>:checked?<Check size={13}/>:null)}</span>
    {!hideLabel && label}
  </label>;
}
export function Checkbox(props:BooleanProps & {mixed?:boolean}) {
  return <Toggle {...props} kind="checkbox"/>;
}
export function Switch(props:BooleanProps) {
  return <Toggle {...props} kind="switch"/>;
}
export function RadioGroup({label,options,value,onChange,segmented}:{
  label:string, options:(Option & {disabled?:boolean})[], segmented?:boolean, value:string, onChange:(id:string)=>void
}) {
  const group = useId();
  return <div className={segmented?"lk-radios lk-segmented":"lk-radios"} role="radiogroup" aria-label={label}>
    {options.map(item=><label className="lk-toggle lk-radio" key={item.id}>
      <input type="radio" name={group} checked={item.id===value} disabled={item.disabled}
        onChange={()=>onChange(item.id)}/><span aria-hidden="true"/>{item.name}
    </label>)}
  </div>;
}

type AffixProps = Omit<ComponentProps<'input'>,'prefix'> & {prefix?:ReactNode,suffix?:ReactNode};
export function AffixedInput({prefix,suffix,...props}:AffixProps) {
  return <div className="lk-affixed">
    {prefix && <span>{prefix}</span>}
    <input type="text" {...props}/>
    {suffix && <span>{suffix}</span>}
  </div>;
}

// Keep decimal digits as text across commits. Scaling to a common precision also
// avoids changing a high precision value or introducing binary drift on a step.
function scaled(value:string,places:number) {
  const [whole,fraction=''] = value.split('.');
  return BigInt(whole+fraction.padEnd(places,'0'));
}
function fractional(value:string) {
  return value.split('.')[1]?.length ?? 0;
}
function add(value:string,step:string,direction:number) {
  const places = Math.max(fractional(value),fractional(step));
  const sum = scaled(value,places)+BigInt(direction)*scaled(step,places);
  if (!places) return String(sum);
  const digits = (sum<0n?-sum:sum).toString().padStart(places+1,'0');
  return (sum<0n?'-':'')+digits.slice(0,-places)+'.'+digits.slice(-places);
}

// The next exact decimal, or nothing outside the limits or for exponents.
export function stepped(value:string,direction:number,step='1',min?:number,max?:number) {
  const text = value.replace(',','.') || '0';
  if (!/^-?\d+(\.\d+)?$/.test(text)) return;
  const next = add(text,step,direction);
  if (min!==undefined && direction<0 && Number(next)<min || max!==undefined && direction>0 && Number(next)>max) return;
  return next;
}
// One control: the value, its unit and both steps. Holding a step repeats it.
export function Stepper({label,value,onStep,step,min,max,unit,children}:{
  label:string, value:string, onStep:(value:string)=>void, step?:string, min?:number, max?:number, unit?:string, children:ReactNode
}) {
  const latest = useRef(()=>{});
  const timer = useRef(0);
  const held = useRef(false);
  const stop = ()=>clearTimeout(timer.current);
  useLayoutEffect(()=>stop,[]);
  // The arrow keys work like the two buttons. Shift makes ten steps at once.
  function arrow(event:KeyboardEvent<HTMLElement>) {
    const direction = event.key==='ArrowUp'?1:event.key==='ArrowDown'?-1:0;
    if (!direction || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    let next:string|undefined;
    for (let i=event.shiftKey?10:1,from:string|undefined=value;i>0 && from!==undefined;i--) {
      from = stepped(from,direction,step,min,max);
      next = from ?? next;
    }
    if (next!==undefined) onStep(next);
  }
  return <div className="lk-number" onKeyDown={arrow}>
    {children}
    {unit && <span className="lk-unit" aria-hidden="true">{unit}</span>}
    {[-1,1].map(direction=>{
      const next = stepped(value,direction,step,min,max);
      const run = ()=>{if (next!==undefined) onStep(next)};
      return <Button key={direction} variant="icon" disabled={next===undefined} tabIndex={-1}
        aria-label={(direction<0?'Decrease ':'Increase ')+label}
        ref={node=>{if (node?.matches(':active')) latest.current = run}}
        onPointerDown={event=>{
          if (event.button) return;
          latest.current = run;
          held.current = false;
          const repeat = ()=>{held.current = true;latest.current();timer.current = window.setTimeout(repeat,70)};
          timer.current = window.setTimeout(repeat,420);
        }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
        onMouseDown={event=>event.preventDefault()} onClick={()=>{if (!held.current) run();held.current = false}}>
        {direction<0?<Minus size={14}/>:<Plus size={14}/>}
      </Button>;
    })}
  </div>;
}

type NumberProps = {
  id?:string, label:string, mode:'integer'|'decimal', value:string, onChange:(value:string)=>void,
  min?:string, max?:string, step?:string, disabled?:boolean, placeholder?:string
};
export function NumberInput({id,label,mode,value,onChange,min,max,disabled,placeholder,
  step=mode==='integer'?'1':'0.1'}:NumberProps) {
  const uid = useId();
  const [draft,setDraft] = useState<string>();
  const [error,setError] = useState<string>();
  const text = draft ?? value;
  const number = text.replace(',','.');
  const increment = mode==='integer'?step.replace(/\.0+$/,''):step;
  function validate(input=number) {
    if (input==='') return;
    if (mode==='integer' && !/^[+-]?\d+$/.test(input)) return 'Enter a whole number.';
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(input) || !Number.isFinite(Number(input))) return 'Enter a number.';
    const places = Math.max(fractional(input),fractional(min ?? ''),fractional(max ?? ''));
    if (min && scaled(input,places)<scaled(min,places)) return 'Minimum is '+min+'.';
    if (max && scaled(input,places)>scaled(max,places)) return 'Maximum is '+max+'.';
  }
  function reset() {
    setDraft(undefined);
    setError(undefined);
  }
  function candidate(direction:number) {
    if (validate() || !/^\+?(?:\d+(?:\.\d+)?|\.\d+)$/.test(increment) || scaled(increment,fractional(increment))<=0n) return;
    const next = add(number || '0',increment,direction);
    if (!validate(next)) return next;
  }
  function commit(direction=0) {
    const message = validate();
    if (message) return setError(message);
    const next = direction ? candidate(direction) : number.replace(/^\+/,'');
    if (next===undefined) return;
    if (next!==value) onChange(next);
    reset();
  }
  return <>
    <div className="lk-number">
      <input type="text" role="spinbutton" id={id} aria-label={label} value={text} placeholder={placeholder}
        inputMode={mode==='integer'?'numeric':'decimal'} disabled={disabled} autoComplete="off"
        aria-valuemin={min?Number(min):undefined} aria-valuemax={max?Number(max):undefined}
        aria-valuenow={number && !validate()?Number(number):undefined} aria-valuetext={text}
        aria-invalid={!!error} aria-describedby={error?uid:undefined}
        onChange={event=>{setDraft(event.target.value);setError(undefined)}}
        onBlur={()=>{if (draft!==undefined) commit()}}
        onKeyDown={event=>{
          if (event.nativeEvent.isComposing) return;
          if (event.key==='Escape' && draft!==undefined) {
            event.stopPropagation();
            event.preventDefault();
            reset();
          } else if (['ArrowUp','ArrowDown','Enter'].includes(event.key)) {
            event.preventDefault();
            commit(event.key==='ArrowUp'?1:event.key==='ArrowDown'?-1:0);
          }
        }}/>
      {[-1,1].map(direction=><Button key={direction} variant="icon" disabled={disabled || candidate(direction)===undefined}
        aria-label={(direction<0?'Decrease ':'Increase ')+label}
        onMouseDown={event=>event.preventDefault()} onClick={()=>commit(direction)}>
        {direction<0?<Minus size={15}/>:<Plus size={15}/>}
      </Button>)}
    </div>
    {error && <div className="lk-error" id={uid} role="alert">{error}</div>}
  </>;
}
