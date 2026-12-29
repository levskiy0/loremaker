import {expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {Drafts} from '../../studio/entities/Drafts';
import {Property} from '../../studio/entities/Presentation';

it('undo and redo stay on the full project ref, preserving eight drafts at capacity',()=>{
  const drafts=new Drafts();
  const ref={project:'a',id:'sword'};
  drafts.put(ref,'rev1',{name:'One'});
  drafts.put(ref,'rev1',{body:'Утро'});
  expect(drafts.read({...ref,project:'b'})).toBeUndefined();
  drafts.undo(ref);
  expect(drafts.read(ref)?.patch).toEqual({name:'One'});
  drafts.redo(ref);
  expect(drafts.read(ref)?.patch).toEqual({name:'One',body:'Утро'});
  for(let i=1;i<8;i++)drafts.put({...ref,id:String(i)},'rev2',{name:String(i)});
  expect(()=>drafts.put({...ref,id:'extra'},'rev3',{name:'Overflow'})).toThrow(/save/i);
  expect(drafts.read(ref)?.base).toBe('rev1');
  expect(()=>drafts.put(ref,'rev3',{name:'New'})).toThrow(/revision/i);
  drafts.undo(ref);
  drafts.put(ref,'rev1',{tags:['early']});
  drafts.redo(ref);
  expect(drafts.read(ref)?.patch).toEqual({name:'One',tags:['early']});
  drafts.drop(ref);
  drafts.put({...ref,id:'extra'},'rev3',{name:'Fits'});
  expect(drafts.read({...ref,id:'extra'})?.patch.name).toBe('Fits');
});

it('shared defaults render in the inspector and Wiki property view',()=>{
  const text='word'.repeat(6144);
  const props={origin:'Items',file:'items/category.md',types:{},value:{state:'valid' as const,explicit:false,shared:true}};
  const field={key:'note',name:'Note',type:'text',default:text};
  const rendered=renderToStaticMarkup(<Property {...props} field={field}/>);
  expect(rendered.includes(text)).toBe(true);
  expect(renderToStaticMarkup(<Property {...props} field={field} resolvedDefault="expanded"/>)).toContain('expanded');
});
