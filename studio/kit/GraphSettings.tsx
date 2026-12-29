import { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { Button, Weight } from './Controls';
import { Switch } from './Inputs';
import './graph-settings.css';

const toggles = [
  ['grid', 'Dot grid'],
  ['bridges', 'Links between categories'],
  ['verbs', 'Show actions on arrows']
] as const;
type Settings = {grid:boolean, bridges:boolean, verbs:boolean, weight:string};
export type GraphSettingsProps = {
  initial:Settings;
  onChange:(patch:Partial<Settings>)=>void;
  onClose:()=>void;
};

export function GraphSettings({initial,onChange,onClose}:GraphSettingsProps) {
  const [settings,setSettings] = useState(initial);
  function update(patch:Partial<Settings>) {
    setSettings(current=>({...current,...patch}));
    onChange(patch);
  }
  return <>
    <div className="lk-graph-title">
      <SlidersHorizontal size={16} aria-hidden="true"/>
      <strong>Graph view</strong>
      <Button variant="icon" aria-label="Close graph settings" onClick={onClose}><X size={16}/></Button>
    </div>
    <div className="lk-graph-switches">
      {toggles.map(([key,label])=><Switch key={key} label={label} checked={settings[key]}
        onChange={value=>update({[key]:value})}/>)}
    </div>
    <div className="lk-graph-weight">
      <strong>Minimum weight</strong>
      <Weight label="Minimum weight" value={settings.weight} onChange={weight=>update({weight})}/>
      <small>Click the active node to see weaker links.</small>
    </div>
  </>;
}
