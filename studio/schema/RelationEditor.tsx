import {useState} from 'react';
import {ArrowRightLeft} from 'lucide-react';
import {Field,Weight} from '../kit/Controls';
import {Switch} from '../kit/Inputs';
import {DefinitionPicker,Sheet,TextField,useSchema} from './controls';
import {Fields,FieldScope,type EditorProps} from './TypeBuilder';
import {asList,type Definition} from './model';

export function RelationEditor({draft,onSave,onCancel=()=>{},busy,error,isNew}:EditorProps){
  const [doc,setDoc]=useState(draft);
  const {editable}=useSchema();
  const patch=(changes:Partial<Definition>)=>setDoc({...doc,...changes});
  return <Sheet title={isNew?'New relation':'Edit relation'} icon={ArrowRightLeft} onClose={onCancel}
    busy={busy} dirty={draft!==doc} error={error} action="Review changes" disabled={busy||!editable||!doc.name?.trim()||draft===doc}
    onSubmit={()=>onSave({...doc,name:doc.name.trim()})}>
    <TextField initial label="Relation name" required value={doc.name} onChange={name=>patch({name})}/>
    <TextField label="Inverse label" value={doc.inverse} onChange={inverse=>patch({inverse:inverse||undefined})}/>
    {(['source','target'] as const).map(key=><DefinitionPicker multiple key={key} label={key==='source'?'Source':'Target'}
      kind="category" value={asList(doc[key])} placeholder="Any category" options={[{id:'entity',name:'Any entity'},{id:'project',name:'Project'}]}
      onChange={ids=>patch({[key]:ids.length?ids:undefined})}/>)}
    <Field label="Weight"><Weight value={String(doc.weight??1)} onChange={value=>patch({weight:Number(value)})}/></Field>
    <Switch label="Prevent cycles" checked={!!doc.acyclic} onChange={acyclic=>patch({acyclic})}/>
    <FieldScope.Provider value="relation">
      <Fields title="Edge fields" fields={doc.attributes} onChange={attributes=>patch({attributes})}/>
    </FieldScope.Provider>
  </Sheet>;
}
