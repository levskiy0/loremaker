import {Field} from '../kit/Controls';
import {JsonEditor,jsonError} from '../kit/JsonEditor';

export default function Structured({id,label,value,validate,onChange}:{
  id:string,label:string,value:string,validate:boolean,onChange:(text:string)=>void
}){
  const error=validate?jsonError(value):undefined;
  return <Field label={label} htmlFor={id} error={error}>
    <JsonEditor id={id} label={label} value={value} error={error} onChange={onChange}/>
  </Field>;
}
