import {useState,type ReactNode} from 'react';
import {TrendingUp,Workflow} from 'lucide-react';
import {Button} from './kit/Controls';
import {readDocument,type Operation} from './host';
import {useWorkspace} from './entities/data';
import {useSchema} from './schema/controls';

export type Feature='scenarios'|'progression';
export const features:Record<Feature,{name:string,text:string,icon:ReactNode}>={
  scenarios:{name:'Processes',text:'Steps, decisions and answers that can be tried out before anybody relies on them.',icon:<Workflow size={26}/>},
  progression:{name:'Skill trees',text:'Points, ranks and what has to come first, for characters and for people in training.',icon:<TrendingUp size={26}/>}
};
// Off by default. Switching off keeps every record, switching on finds them again.
export function useFeatures(){
  const {client,write,notice}=useWorkspace(),{project}=useSchema();
  const switching=async(set:Partial<Record<Feature,boolean>>,base:string):Promise<{ops:Operation[],undo:Operation[]}>=>{
    const {ops}=await client.query({type:'features',set});
    return {ops,undo:ops.length?[{op:'put',doc:await readDocument(client,{project,id:project},base)}]:[]};
  };
  const turn=(feature:Feature,on:boolean)=>write('features',base=>switching({[feature]:on},base),features[feature].name+(on?' are on':' are off'))
    .catch((error:Error)=>notice('Not changed. '+error.message));
  return {turn,switching};
}
export function FeatureOff({feature}:{feature:Feature}){
  const {turn}=useFeatures(),{editable}=useSchema();
  const [busy,setBusy]=useState(false),{name,text,icon}=features[feature];
  return <div className="ls-empty">{icon}<h1>{name} are turned off</h1><p>{text} Nothing in the project is lost while they are off.</p>
    <Button variant="primary" disabled={!editable||busy} onClick={()=>{setBusy(true);void turn(feature,true).finally(()=>setBusy(false))}}>Turn on</Button></div>;
}
