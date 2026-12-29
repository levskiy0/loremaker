import { useLayoutEffect, useState } from 'react';
import { ArrowLeft, CornerLeftUp, Layers3, Link2, Palette, PanelRightOpen, RotateCcw, SlidersHorizontal, Tags } from 'lucide-react';
import { showEntity, showSchema } from '../editor/main';
import type { EntityDrawerProps } from '../editor/EntityDrawer';
import type { SchemaDrawerProps } from '../editor/SchemaDrawer';
import { Button, ColorPicker, Combobox, Field, TagInput, Weight } from './Controls';
import './playground.css';

type Schema = ReturnType<SchemaDrawerProps['read']>;
type Example = {
  entity:EntityDrawerProps['initial'], schema:Schema, values:Record<string,string>
};
const blank:SchemaDrawerProps['blank'] = {
  name:'', description:'', kind:'Property', type:'Text', initial:'', unit:'', min:'', max:'',
  options:[], cost:'', needs:'', rank:'', ref:''
};
const booleans = [{id:'yes',name:'Yes'},{id:'no',name:'No'}];

const hexColor = /^#[0-9a-f]{6}$/i;

function articles(categories:Schema['categories']) {
  return [
    {id:'booking',name:'Booking API',color:categories.find(c=>c.id==='services')?.color},
    {id:'ledger',name:'Seat ledger',color:categories.find(c=>c.id==='stores')?.color}
  ];
}

function sample():Example {
  const categories:Schema['categories'] = [
    {id:'services',name:'Services',ancestry:['services'],color:'#96aaff',shape:'',effective:'circle'},
    {id:'stores',name:'Data stores',ancestry:['stores'],color:'#70cabb',shape:'',effective:'circle'}
  ];
  return {
    entity:{
      name:'Capacity service', group:'services', parent:'booking', tags:['seats','api'],
      description:'Checks the remaining seats on each sailing.', history:'',
      relations:[{verb:'reads',to:'ledger',weight:'3'}]
    },
    schema:{
      categories,articles:articles(categories),
      fields:[{...blank,group:'services',key:'timeout',name:'Timeout',type:'Number',unit:'ms',min:'1',initial:'500'}]
    },
    values:{timeout:'250'}
  };
}

function entityFields({schema,values}:Example):EntityDrawerProps['fields'] {
  return schema.fields.map(f=>{
    const numeric = f.type==='Number';
    const options = f.type==='Choice' ? f.options.map(name=>({id:name,name})) :
      f.type==='Reference' ? schema.articles : f.type==='Yes / No' ? booleans : undefined;
    const initial = options?.find(option=>option.id===f.initial)?.name ?? f.initial;
    const hint = initial ? 'Default · '+initial : 'Unset';
    return {
      key:f.key,group:f.group,name:f.name+(numeric && f.unit?' · '+f.unit:''),hint,
      value:values[f.key] ?? '',options:options && [{id:'',name:hint},...options],
      numeric,integer:!!+f.cost,min:f.min,max:f.max
    };
  });
}

export function Playground({dialog}:{dialog:HTMLDialogElement}) {
  const [example,setExample] = useState(sample);
  const {entity,schema} = example;
  const category = schema.categories.find(c=>c.id===entity.group)!;
  const [hex,setHex] = useState<string>();
  const valid = hex===undefined || hexColor.test(hex);
  const relation = entity.relations[0];
  function change(patch:Partial<Example['entity']>) {
    setExample({...example,entity:{...entity,...patch}});
  }
  function changeRelation(patch:Partial<typeof relation>) {
    change({relations:[{...relation,...patch},...entity.relations.slice(1)]});
  }
  function color(value:string) {
    setHex(value);
    if (!hexColor.test(value)) return;
    const categories = schema.categories.map(c=>c===category?{...c,color:value}:c);
    setExample({...example,schema:{...schema,categories,articles:articles(categories)}});
  }
  function edit(current:Example, returning=false) {
    showEntity(dialog,{
      title:'Edit entity · Temporary example',create:false,initial:current.entity,
      categories:current.schema.categories,targets:current.schema.articles,fields:entityFields(current),
      onSave(draft,values) {
        setHex(undefined);
        setExample({...current,entity:{...draft,name:draft.name.trim()},values:{...current.values,...values}});
        dialog.close();
      },
      onCustomize:()=>settings(current,true)
    });
    if (returning) dialog.querySelector<HTMLButtonElement>('.le-customize')?.focus();
  }
  function settings(current:Example, nested=false) {
    // SchemaDrawer reads the latest definitions synchronously after a save.
    let model = current;
    function update(patch:Partial<Schema>) {
      model = {...model,schema:{...model.schema,...patch}};
      setExample(model);
    }
    if (nested) dialog.close();
    showSchema(dialog,{
      group:model.entity.group,create:false,standalone:false,training:false,blank,booleans,
      types:['Number','Text','Yes / No','Choice','Reference'],kinds:['Property','Stat','Skill','Ability','Perk'],
      read:()=>model.schema,choices:options=>options,
      onShape(id,shape){
        const categories=structuredClone(model.schema.categories);
        categories.find(c=>c.id===id)!.shape=shape;
        for(const c of categories){
          c.inherited=categories.find(p=>p.id===c.ancestry.at(-2))?.effective;
          c.effective=c.shape||c.inherited||'circle';
        }
        update({categories});
      },
      onCreate({name,parent,color,shape}) {
        const {categories} = model.schema;
        const root = categories.find(c=>c.id===parent);
        const id = 'category-'+categories.length;
        const ancestry = [...(root?.ancestry ?? []),id];
        update({categories:[...categories,{id,name:root?root.name+' › '+name:name,color,ancestry,
          shape,inherited:root?.effective,effective:shape||root?.effective||'circle'}]});
        return id;
      },
      onSave(group,key,definition) {
        const {fields} = model.schema;
        const field = {...definition,group,key:key ?? 'field-'+fields.length};
        update({fields:key?fields.map(f=>f.key===key?field:f):[...fields,field]});
        return field.key;
      },
      onReturn:nested ? ()=>{dialog.close();edit(model,true)} : undefined,
      onDone:()=>dialog.close(),message:error=>String(error)
    });
  }
  useLayoutEffect(()=>{
    // The shared sheet mounts a separate React root after the workbench commits.
    const frame = requestAnimationFrame(()=>edit(example));
    return ()=>cancelAnimationFrame(frame);
  },[]);

  return <div className="lk-kit lp" role="main">
    <div className="lp-content">
      <header className="lp-bar">
        <img src="../brand/LORE.png" alt="LORE"/>
        <a href="?kit"><ArrowLeft size={15}/>Catalog</a>
        <a href="./">Home</a>
      </header>
      <div className="lp-notice">
        <span>Temporary example. Reload to discard changes.</span>
        <Button onClick={()=>{setHex(undefined);setExample(sample())}}><RotateCcw size={15}/>Reset demo</Button>
      </div>
      <div className="lp-heading">
        <div>
          <h2>{entity.name}</h2>
          <p>{entity.description}</p>
        </div>
        <Button variant="primary" autoFocus onClick={()=>edit(example)}><PanelRightOpen size={16}/>Edit entity</Button>
      </div>
      <section aria-label="Properties">
        <Field label="Category" htmlFor="kit-category" icon={Layers3}>
          <Combobox id="kit-category" label="Category" options={schema.categories} value={entity.group}
            onChange={group=>{setHex(undefined);change({group})}}/>
        </Field>
        <Field label="Color" htmlFor="kit-color" icon={Palette} error={valid?undefined:'Enter a six-digit hex color.'}>
          <ColorPicker id="kit-color" value={hex ?? category.color!} onChange={color}/>
        </Field>
        <Field label="Parent" htmlFor="kit-parent" icon={CornerLeftUp}>
          <Combobox id="kit-parent" label="Parent" options={[{id:'',name:'None'},...schema.articles]}
            value={entity.parent} onChange={parent=>change({parent})}/>
        </Field>
        <Field label="Tags" htmlFor="kit-tags" icon={Tags}>
          <TagInput id="kit-tags" value={entity.tags} onChange={tags=>change({tags})}/>
        </Field>
        <Button className="lp-settings" onClick={()=>settings(example)}><SlidersHorizontal size={15}/>Edit category attributes</Button>
      </section>
      <section>
        <h3><Link2 size={17}/>Outgoing relations</h3>
        {relation ? <>
          <Field label="Action" htmlFor="kit-action">
            <input id="kit-action" className="lk-input" placeholder="Action" value={relation.verb}
              onChange={e=>changeRelation({verb:e.target.value})}/>
          </Field>
          <Field label="Target" htmlFor="kit-target">
            <Combobox id="kit-target" label="Target" options={schema.articles} value={relation.to}
              onChange={to=>changeRelation({to})}/>
          </Field>
          <Field label="Weight">
            <Weight value={relation.weight} onChange={weight=>changeRelation({weight})}/>
          </Field>
          {entity.relations.length>1 && <p>Showing 1 of {entity.relations.length}. Edit the entity to see all relations.</p>}
        </> : <p>Edit the entity to add a relation.</p>}
      </section>
    </div>
  </div>;
}
