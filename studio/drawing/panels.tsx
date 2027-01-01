import {useState,type ReactNode} from 'react';
import {Check,CircleAlert,ImagePlus,Link2,Link2Off,Plus,Search,Trash2,Unlink} from 'lucide-react';
import {Button,ColorPicker,Combobox,Field} from '../kit/Controls';
import {Dialog} from '../kit/Overlays';
import {NumberInput,RadioGroup,Switch} from '../kit/Inputs';
import {Group} from '../kit/Group';
import {SidePanel} from '../entities/SidePanel';
import {AssetPicker} from '../entities/AssetPicker';
import {RecordPicker} from '../pages/Pickers';
import {PageIcon,usePageActions} from '../pages/data';
import {DefinitionPicker,TextField,useSchema} from '../schema/controls';
import {isLiquid,isSolid,area,closed,convert,isAt,length,measure,metres,spanOf,stretch,tidy,type Drawing,type Patch,type Shape,type Sheet,type Unit} from './model';
import {inUnit} from './exchange';
import {kindNames,looks,lookOf,named,tools,unitNames} from './looks';
import {sizeKey,useNumbers,type Size} from './useDrawing';
import {troubles,type Issue} from './checks';

type Save=(patch:Patch)=>void;
const plain=(value:number)=>String(Number(value.toFixed(4)));
function Num({label,value,unit,min,placeholder,step,onChange}:{label:string,value?:number,unit?:string,min?:string,step?:string,placeholder?:string,onChange:(value?:number)=>void}){
  return <Field label={unit?label+', '+unit:label}><NumberInput label={label} mode="decimal" min={min} step={step} placeholder={placeholder} value={value===undefined?'':plain(value)}
    onChange={text=>onChange(text===''?undefined:Number(text))}/></Field>;
}
const without=(shape:Shape,key:keyof Shape):Shape=>{const next={...shape};delete next[key];return next};

export function ShapePanel({shape,drawing,sizes,name,editable,save,remove,openRecord,close}:{shape:Shape,drawing:Drawing,sizes:Map<string,Size>,name?:string,editable:boolean,save:Save,remove:()=>void,openRecord:()=>void,close:()=>void}){
  const {project}=useSchema(),{unit}=drawing,[linking,link]=useState<'record'|'field'>(),[painting,paint]=useState(false);
  const set=(patch:Partial<Shape>)=>{const next:Record<string,unknown>={...shape,...patch};for(const key of Object.keys(patch))if(patch[key as keyof Shape]===undefined)delete next[key];save({put:[next as Shape]})};
  const step=drawing.grid?.step?String(drawing.grid.step):'0.1',{icon:Icon}=tools[shape.type],size=shape.type==='dimension',sheets=drawing.sheets??[],here=sheets.find(sheet=>sheet.id===shape.sheet),plan=!here||here.kind==='plan';
  const usual=(value:number)=>String(metres(value,unit));
  const known=shape.field&&sizes.get(sizeKey(shape.field)),sized=(next:number)=>{const put=stretch(drawing.shapes??[],shape,next,here?.kind==='view');if(put.length)save({put})};
  const wanted=known?.value===undefined?undefined:convert(known.value,known.unit??unit,unit);
  return <SidePanel label={'Shape '+(name??tools[shape.type].name)} kind={tools[shape.type].name} icon={<Icon size={16}/>} close={close}
    name={size||shape.type==='text'?undefined:name||'No name'} rename={editable&&!shape.ref?next=>set({name:next.trim()||undefined}):undefined}
    actions={editable&&<Button variant="icon" aria-label="Delete shape" title="Delete shape" onClick={remove}><Trash2 size={16}/></Button>}>
    <fieldset className="la-form dw-form" disabled={!editable}>
      {!size&&shape.type!=='text'&&<Field label="Record">{shape.ref?<span className="dw-pair"><Button variant="secondary" onClick={openRecord}>{name??'Open'}</Button>
        <Button variant="icon" aria-label="Unlink the record" title="Unlink the record" onClick={()=>save({put:[{...without(shape,'ref'),...name&&{name}}]})}><Link2Off size={15}/></Button></span>:
        <Button variant="secondary" onClick={()=>link('record')}><Link2 size={14}/>Link a record</Button>}</Field>}
      {shape.type==='text'&&<Field label="Text"><textarea className="lk-input" aria-label="Text" rows={2} defaultValue={shape.text} key={shape.text} onBlur={event=>{if(event.target.value.trim()&&event.target.value!==shape.text)set({text:event.target.value})}}/></Field>}
      {looks[shape.type]&&<Field label="Look"><Combobox label="Look" value={lookOf(shape.type,shape.look)} options={looks[shape.type]!.map(([id,name])=>({id,name}))} onChange={look=>set({look})}/></Field>}
      {size&&<>
        <Num label="Length" unit={unit} value={tidy(spanOf(shape))} min="0" step={step} onChange={next=>{if(next)sized(next)}}/>
        <Field label="Property">{shape.field?<span className="dw-pair"><span className="dw-value">{known?known.name:'Not available'}</span>
          <Button variant="icon" aria-label="Unlink the property" title="Unlink the property" onClick={()=>save({put:[without(shape,'field')]})}><Unlink size={15}/></Button></span>:
          <Button variant="secondary" onClick={()=>link('field')}><Link2 size={14}/>Link a property</Button>}</Field>
        {shape.field&&<p className="lw-hint">{!known?'The record or its property is gone.':wanted===undefined?known.value===undefined?'The property is empty. Change the length to fill it.':'The unit '+known.unit+' cannot be turned into '+unit+'.':
          Math.abs(wanted-spanOf(shape))>Math.max(1e-6,wanted*1e-3)?'The record says '+measure(wanted,unit)+'.':'Change one and the other follows.'}</p>}
        {wanted!==undefined&&Math.abs(wanted-spanOf(shape))>Math.max(1e-6,wanted*1e-3)&&<Button variant="secondary" onClick={()=>sized(wanted)}>Fit the drawing to {measure(wanted,unit)}</Button>}
        <Num label="Aside" unit={unit} value={shape.offset??0} step={step} onChange={offset=>set({offset:offset||undefined})}/>
      </>}
      {shape.type==='item'&&<>{(['Width','Depth'] as const).map((label,i)=><Num key={label} label={here&&!plan&&i?'Height':label} unit={unit} min="0" step={step} value={shape.size![i]} onChange={value=>{if(value)set({size:i?[shape.size![0],value]:[value,shape.size![1]]})}}/>)}</>}
      {['wall','door','lift','line'].includes(shape.type)&&<Num label={shape.type==='wall'?'Thickness':'Width'} unit={unit} min="0" step={step} placeholder="Usual" value={shape.width} onChange={width=>set({width:width||undefined})}/>}
      {['item','lift','door'].includes(shape.type)&&<Num label="Turn" unit="°" step="15" value={shape.turn??0} onChange={turn=>set({turn:turn||undefined})}/>}
      {shape.type==='item'&&<><Field label="In a row"><NumberInput label="In a row" mode="integer" min="1" max="1000" value={String(shape.count??1)} onChange={value=>set({count:Number(value)>1?Number(value):undefined})}/></Field>
        {(shape.count??1)>1&&<Num label="Step" unit={unit} min="0" step={step} value={shape.step??tidy(shape.size![0]*1.2)} onChange={value=>set({step:value||undefined})}/>}</>}
      {plan&&!size&&!['text','place','route','line'].includes(shape.type)&&<Group id="shape/height" title="Seen from the side" label="Height">
        <Num label={isLiquid(shape)?'Surface above the floor':'Above the floor'} unit={unit} step={step} placeholder={shape.type==='door'&&shape.look==='window'?usual(.9):'On the floor'} value={shape.up} onChange={up=>set({up})}/>
        <Num label={isLiquid(shape)?'Depth':'Height'} unit={unit} min="0" step={step} placeholder={isLiquid(shape)?usual(.5):shape.type==='door'?usual(shape.look==='window'?1.2:2.1):isSolid(shape)||shape.type==='wall'?'To the ceiling':shape.type==='area'?'Flat':'Usual'} value={shape.high} onChange={high=>set({high:high||undefined})}/></Group>}
      {shape.type==='lift'&&<Field label="Leads to"><Combobox label="Leads to" placeholder="Nowhere yet" value={shape.to&&!isAt(shape.to)?shape.to.sheet:''} options={[{id:'',name:'Nowhere yet'},...sheets.filter(sheet=>sheet.kind==='plan'&&sheet.id!==shape.sheet).map(sheet=>({id:sheet.id,name:sheet.name??'Plan'}))]}
        onChange={sheet=>set({to:sheet?{sheet}:undefined})}/></Field>}
      {plan&&!shape.sheets&&sheets.filter(sheet=>sheet.kind==='plan').length>1&&!size&&<Field label="Shown on"><Combobox label="Shown on" value={shape.sheet??''} options={[{id:'',name:'Every floor'},...sheets.filter(sheet=>sheet.kind==='plan').map(sheet=>({id:sheet.id,name:sheet.name??'Plan'}))]}
        onChange={sheet=>set({sheet:sheet||undefined})}/></Field>}
      {!size&&shape.type!=='text'&&shape.type!=='door'&&<Field label="Color"><span className="dw-pair"><Button variant="secondary" aria-expanded={painting} onClick={()=>paint(!painting)}><i className="lk-swatch" style={{backgroundColor:shape.color??'transparent'}}/>{shape.color?'Own':'By its look'}</Button>
        {shape.color&&<Button onClick={()=>set({color:undefined})}>Reset</Button>}</span></Field>}
      {painting&&<ColorPicker id="shape-color" value={shape.color??''} onChange={color=>{if(/^#[0-9a-f]{6}$/i.test(color))set({color})}}/>}
      {closed(shape)&&<p className="lw-hint">Area {measure(area(shape.points!),unit+'²')}, outline {measure(length(shape.points!,true),unit)}</p>}
      {(shape.type==='line'||shape.type==='wall'||shape.type==='route')&&<p className="lw-hint">Length {measure(length(shape.points!),unit)}</p>}
    </fieldset>
    {linking==='record'&&<RecordPicker single title="Link a record" close={()=>link(undefined)} onPick={([id])=>save({put:[{...without(shape,'name'),ref:{project,id}}]})}/>}
    {linking==='field'&&<FieldPicker of={drawing.of?.id} unit={unit} length={spanOf(shape)} close={()=>link(undefined)} pick={(id,key)=>{link(undefined);save({put:[{...shape,field:{ref:{project,id},path:[key]}}]})}}/>}
  </SidePanel>;
}

export function FieldPicker({of,unit,length,pick,close}:{of?:string,unit:Unit,length:number,pick:(id:string,key:string)=>void,close:()=>void}){
  const {project}=useSchema(),[id,choose]=useState(of),[other,ask]=useState(!of),sizes=useNumbers(id?[{project,id}]:[]);
  if(other)return <RecordPicker single title="Whose property is it?" close={()=>{ask(false);if(!id)close()}} onPick={([next])=>{choose(next);ask(false)}}/>;
  const list=[...sizes].filter(([key])=>key.startsWith(id+'/'));
  return <Dialog open title="Link a property" onOpenChange={close}>
    <p>The length and the property change together from now on.</p>
    <div className="lq-list lp-picks" role="listbox" aria-label="Properties">{list.map(([key,size])=>{
      const fits=convert(1,size.unit??unit,unit)!==undefined;
      return <button type="button" role="option" aria-selected={false} aria-label={size.name} disabled={!fits} key={key} onClick={()=>pick(id!,key.slice(id!.length+1))}><i><Link2 size={15}/></i>
        <span><b>{size.name}</b><small>{!fits?'Its unit '+size.unit+' is not a length':size.value===undefined?'Empty. Becomes '+measure(length,unit):measure(size.value,size.unit??unit)}</small></span></button>})}
      {!list.length&&<p role="status">This record has no number to link. Add one to its category first.</p>}</div>
    <div className="lp-pickfoot"><Button onClick={()=>ask(true)}>Another record</Button><Button onClick={close}>Cancel</Button></div>
  </Dialog>;
}

export function SheetPanel({id,title,sheet,drawing,editable,save,redraw,remove,close}:{id:string,title:string,sheet:Sheet,drawing:Drawing,editable:boolean,save:Save,redraw:()=>void,remove:()=>void,close:()=>void}){
  const {unit,sheets=[]}=drawing,[choosing,choose]=useState(false),{rename}=usePageActions();
  const own=sheet.name??kindNames[sheet.kind],[name,type]=useState(own);
  const change=(patch:Partial<Sheet>)=>save({sheets:sheets.map(item=>{if(item.id!==sheet.id)return item;const next:Record<string,unknown>={...item,...patch};for(const key of Object.keys(next))if(next[key]===undefined)delete next[key];return next as Sheet})});
  const {base}=sheet,step=String(drawing.grid?.step??1);
  return <SidePanel label="Settings of the drawing" kind="Drawing" icon={<PageIcon kind="drawing"/>} close={close} noun="Drawing name" name={title} rename={editable?name=>rename(id,name):undefined}
    actions={editable&&sheets.length>1&&<Button variant="icon" aria-label="Delete sheet" title="Delete sheet" onClick={remove}><Trash2 size={16}/></Button>}>
    <fieldset className="la-form dw-form" disabled={!editable}>
      <TextField label="Sheet name" value={name} onChange={type} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}} onBlur={()=>{const next=name.trim();if(!next)type(own);else if(next!==own)change({name:next})}}/>
      {sheet.kind==='plan'&&<><Num label="Floor level" unit={unit} step={step} value={sheet.level??0} onChange={level=>change({level:level??0})}/>
        <Num label="Room height" unit={unit} min="0" step={step} placeholder="Usual" value={sheet.height} onChange={height=>change({height:height||undefined})}/></>}
      {sheet.line&&<><p className="lw-hint">Built from the plan. Change the plan and this view follows. Whatever you draw here lies on top.</p>
        <Num label="Seen as far as" unit={unit} min="0" step={step} placeholder={sheet.kind==='wall'?'Usual':'Everything'} value={sheet.depth} onChange={depth=>change({depth:depth||undefined})}/>
        <Button variant="secondary" onClick={redraw}>Draw its line again</Button></>}
      <Group id="drawing/picture" title="Picture below" label="Picture below" icon={<ImagePlus size={15}/>}>
        {base&&<><Num label="Picture width" unit={unit} min="0" step={step} value={base.width} onChange={width=>{if(width)change({base:{...base,width}})}}/>
          <Num label="From the left" unit={unit} step={step} value={base.at[0]} onChange={x=>change({base:{...base,at:[x??0,base.at[1]]}})}/><Num label="From the top" unit={unit} step={step} value={base.at[1]} onChange={y=>change({base:{...base,at:[base.at[0],y??0]}})}/>
          <Field label="Strength"><input type="range" aria-label="Strength" min="0.1" max="1" step="0.1" defaultValue={base.opacity??.6} onPointerUp={event=>change({base:{...base,opacity:Number(event.currentTarget.value)}})} onKeyUp={event=>change({base:{...base,opacity:Number(event.currentTarget.value)}})}/></Field></>}
        <span className="dw-pair"><Button variant="secondary" onClick={()=>choose(true)}><ImagePlus size={14}/>{base?'Change':'Choose a picture'}</Button>{base&&<Button onClick={()=>change({base:undefined})}>Remove</Button>}</span></Group>
      <Group id="drawing/all" title="Whole drawing" label="Whole drawing">
        <Field label="Unit"><Combobox label="Unit" value={unit} options={(Object.keys(unitNames) as Unit[]).map(id=>({id,name:unitNames[id]}))} onChange={next=>{if(next!==unit)save(inUnit(drawing,next as Unit))}}/></Field>
        <Num label="Grid step" unit={unit} min="0" step="0.5" value={drawing.grid?.step??1} onChange={step=>{if(step)save({set:{grid:{...drawing.grid,step}}})}}/>
        <Switch label="Snap to the grid" checked={drawing.grid?.snap!==false} onChange={snap=>save({set:{grid:{step:drawing.grid?.step??1,snap}}})}/>
        <DefinitionPicker label="New records go to" kind="category" placeholder="Ask every time" value={drawing.category} onChange={category=>save({set:{category:category||undefined}})}/>
        <DefinitionPicker label="A road means" kind="relation" placeholder="Ask every time" value={drawing.relation} onChange={relation=>save({set:{relation:relation||undefined}})}/>
      </Group>
    </fieldset>
    {choosing&&<Dialog open title="Picture below the drawing" onOpenChange={()=>choose(false)}><AssetPicker value={base?.asset} onChange={asset=>{if(asset)change({base:{at:[0,0],width:unit==='cm'||unit==='mm'?100:200,opacity:.6,...base,asset}});choose(false)}}/></Dialog>}
  </SidePanel>;
}

export function CheckPanel({issues,show,close}:{issues:Issue[],show:(issue:Issue)=>void,close:()=>void}){
  return <SidePanel label="Check of the plan" kind="Check" icon={<Check size={16}/>} close={close}>
    {!issues.length?<div className="dw-good"><Check size={22}/><strong>Nothing to fix</strong><p>Things in walls, things in the same place, narrow gaps, rooms without a way in and sizes that differ from their records were looked for.</p></div>:
      troubles.map(([code,title])=>{
        const list=issues.filter(issue=>issue.code===code);
        return !!list.length&&<Group key={code} id={'drawing-'+code} title={title} count={list.length} icon={<CircleAlert size={16}/>}><Troubles title={title} list={list} show={show}/></Group>;
      })}
  </SidePanel>;
}
function Troubles({title,list,show}:{title:string,list:Issue[],show:(issue:Issue)=>void}){
  const [limit,grow]=useState(20);
  return <><ul className="dw-list" aria-label={title}>{list.slice(0,limit).map((issue,i)=><li key={i}><button type="button" onClick={()=>show(issue)}><span>{issue.text}{issue.where&&<small>{issue.where}</small>}</span></button></li>)}</ul>
    {list.length>limit&&<Button onClick={()=>grow(limit+100)}><Plus size={14}/>Show more</Button>}</>;
}

export function ListPanel({shapes,nameOf,numbers,selected,pick,close}:{shapes:Shape[],nameOf:(shape:Shape)=>string|undefined,numbers:Map<string,number>,selected:Set<string>,pick:(id:string)=>void,close:()=>void}){
  const [text,setText]=useState(''),[limit,grow]=useState(200),wanted=text.trim().toLowerCase();
  const list=shapes.map(shape=>({shape,name:nameOf(shape)??shape.text??(shape.type==='dimension'?'Size':'')})).filter(item=>!wanted||item.name.toLowerCase().includes(wanted)||tools[item.shape.type].name.toLowerCase().includes(wanted))
    .sort((a,b)=>Number(!a.name)-Number(!b.name)||(numbers.get(a.shape.id)??1e9)-(numbers.get(b.shape.id)??1e9)||a.name.localeCompare(b.name));
  return <SidePanel label="Everything on this sheet" kind="On this sheet" icon={<PageIcon kind="drawing"/>} close={close}>
    <label className="lb-find dw-find"><Search size={14}/><input type="search" aria-label="Filter shapes" placeholder="Filter" value={text} onChange={event=>{setText(event.target.value);grow(200)}}/></label>
    <ul className="dw-list" aria-label="Shapes">{list.slice(0,limit).map(({shape,name}):ReactNode=>{const {icon:Icon,name:kind}=tools[shape.type];
      return <li key={shape.id}><button type="button" aria-current={selected.has(shape.id)||undefined} onClick={()=>pick(shape.id)}>{numbers.has(shape.id)?<b>{numbers.get(shape.id)}</b>:<Icon size={15}/>}<span>{name||named(shape)}</span>{name&&<small>{kind}</small>}</button></li>})}</ul>
    {!list.length&&<p role="status">{wanted?'Nothing matches.':'Nothing is drawn here yet.'}</p>}
    {list.length>limit&&<Button onClick={()=>grow(limit+200)}><Plus size={14}/>Show more</Button>}
  </SidePanel>;
}
