import {expect,test} from 'vitest';
import {connect,describe as say,disconnect,explainIssue,freeOutcome,keyFrom,redrawFlow,redrawStep,summary,type Names,type StepDoc} from '../../studio/flow/model';
import type {Flow,FlowStep} from '../../studio/pages/types';

const ref=(id:string)=>({project:'p',id});
const names:Names={record:id=>({eu:'EU returns',first:'First quest',fence:'Fencing'})[id],field:path=>path==='windowDays'?'Return window':undefined,
  variable:key=>key==='age'?{key,name:'Days since delivery',type:'integer'}:undefined,option:(_,value)=>value==='vip'?'VIP customer':undefined};
const age={op:'lte',left:{input:'age'},right:{field:{ref:ref('eu'),path:'windowDays'}}};
test('reads a condition as a sentence',()=>{
  expect(say(age,names)).toBe('Days since delivery ≤ Return window of EU returns');
  expect(say({op:'all',of:[{op:'eq',left:{completed:ref('first')},right:{value:true}},{op:'any',of:[{op:'gte',left:{rank:{tree:ref('t'),node:'fence'}},right:{value:2}},{op:'gt',left:{field:{ref:'subject',path:'stats.level'}},right:{value:3,unit:'lvl'}}]}]},names))
    .toBe('First quest is completed and (Fencing ≥ 2 or Level > 3 lvl)');
  expect(say({op:'eq',left:{completed:ref('first')},right:{value:false}},names)).toBe('First quest is not completed');
  expect(say({op:'eq',left:{input:'kind'},right:{value:'vip'}},names)).toBe('Kind is VIP customer');
  expect([say(undefined,names),say({op:'eq',left:{input:'age'}},names)]).toEqual(['','']);
});
test('a sentence keeps brackets, answers and missing parts honest',()=>{
  const one={op:'eq',left:{input:'age'},right:{value:3}};
  expect(say({op:'all',of:[{op:'any',of:[one]},one]},names)).toBe('Days since delivery is 3 and Days since delivery is 3');
  expect(say({op:'any',of:[one,one]},names)).toBe('Days since delivery is 3 or Days since delivery is 3');
  // Only "is yes" and "is no" turn into words about completion.
  expect(say({op:'eq',left:{input:'paid'},right:{value:true}},names)).toBe('Paid is yes');
  expect(say({op:'eq',left:{input:'paid'},right:{value:''}},names)).toBe('Paid is …');
  expect(say({op:'eq',left:{completed:ref('first')},right:{input:'paid'}},names)).toBe('First quest is Paid');
  expect(say({op:'eq',left:{field:{ref:'subject',path:'home.city'}},right:{value:'Rome'}},names)).toBe('City is Rome');
});
const step=(relations:unknown[]=[])=>({lore:2,kind:'entity',id:'s',category:'c',body:'',relations}) as unknown as StepDoc;
test('an arrow replaces the one that left the same way, answers add up',()=>{
  const once=connect(step([{id:'x',type:'owns',weight:3,target:ref('z')}]),'then',ref('a'),'step','next','e1');
  const twice=connect(once,'then',ref('b'),'step','next','e2');
  expect(twice.relations).toEqual([{id:'x',type:'owns',weight:3,target:ref('z')},{id:'e1',type:'then',target:ref('b'),weight:1}]);
  const yes=connect(step(),'then',ref('a'),'condition','true','e1'),both=connect(yes,'then',ref('b'),'condition','false','e2');
  expect(both.relations!.map((edge:any)=>[edge.outcome,edge.target.id])).toEqual([['true','a'],['false','b']]);
  const answers=connect(connect(step(),'then',ref('a'),'choice','','e1','Yes'),'then',ref('a'),'choice','','e2','Maybe');
  expect(answers.relations!.map((edge:any)=>[edge.outcome,edge.label])).toEqual([['e1','Yes'],['e2','Maybe']]);
  expect(disconnect(both,edge=>edge.target?.id==='a').relations).toHaveLength(1);
});
test('removing an arrow keeps every other one',()=>{
  const both=connect(connect(step(),'then',ref('a'),'condition','true','e1'),'then',ref('b'),'condition','false','e2');
  expect(disconnect(both,edge=>edge.target?.id==='a').relations!.map((edge:any)=>edge.id)).toEqual(['e2']);
  // The same outcome of another kind of link is not the same arrow.
  const other=connect(step([{id:'x',type:'uses',weight:1,target:ref('z')}]),'then',ref('a'),'step','next','e1');
  expect(other.relations).toHaveLength(2);
});
test('offers the way out that is still free',()=>{
  expect([freeOutcome('condition',[]),freeOutcome('condition',['true']),freeOutcome('condition',['false','true']),freeOutcome('step',['next']),freeOutcome('choice',['a']),freeOutcome('end',[])]).toEqual(['true','false','unknown','next','',undefined]);
});
test('makes a key out of any name',()=>{
  expect([keyFrom('Order ID',[]),keyFrom('Сумма счёта',[]),keyFrom('Order ID',['order_id','order_id_2']),keyFrom('2nd try',[]),keyFrom('漢字',[]),keyFrom('Café',[])])
    .toEqual(['order_id','summa_scheta','order_id_3','v_2nd_try','value','cafe']);
});
test('explains problems and steps in words',()=>{
  const flow={id:'f',inputs:[{key:'age',name:'Days since delivery',type:'integer'}],variables:[],outputs:[],steps:{q:{id:'q',kind:'condition',when:age,transitions:[]},c:{id:'c',kind:'choice',transitions:[]},i:{id:'i',kind:'input',inputs:['age'],transitions:[]}}} as unknown as Flow;
  const issue=(code:string,step?:string,detail?:string)=>explainIssue({code,flow:'f',step,detail},flow);
  expect(issue('MISSING_OUTCOME','q','false')).toBe('Connect what happens on “No”.');
  expect(issue('MISSING_OUTCOME','c')).toBe('Add at least one answer.');
  expect(issue('UNDECLARED_VARIABLE','i','old_key')).toBe('“Old key” is not in the list of values.');
  expect(issue('SOMETHING_NEW')).not.toMatch(/[A-Z]_/);
  expect([summary(flow.steps.q,flow,names),summary(flow.steps.i,flow,names),summary(flow.steps.c,flow,names)])
    .toEqual(['Days since delivery ≤ Return window of EU returns','Days since delivery','0 answers']);
});

test('an edit of a step is drawn the way the project will answer it',()=>{
  const step:FlowStep={id:'s',name:'Ask',kind:'condition',when:{op:'eq'},transitions:[{id:'1',to:'a',outcome:'true',order:0},{id:'2',to:'b',outcome:'false',order:1}]};
  expect(redrawStep(step,doc=>doc)).toEqual(step);
  expect(redrawStep(step,doc=>({...doc,name:'New',step:{...doc.step,type:'choice',speaker:ref('mara')}}))).toMatchObject({name:'New',kind:'choice',speaker:ref('mara'),when:{op:'eq'}});
  expect(redrawStep(step,doc=>connect(doc,'then',ref('c'),'condition','true','3'),'then').transitions.map(({id,to})=>[id,to])).toEqual([['1','c'],['2','b']]);
  expect(redrawStep(step,doc=>disconnect(doc,edge=>edge.id==='1')).transitions.map(({id})=>id)).toEqual(['2']);
  const flow={id:'f',inputs:[],variables:[],outputs:[],steps:{}} as Flow;
  expect(redrawFlow({flow},old=>({...old,inputs:[{key:'age',type:'integer'}],subject:'people'}))).toEqual({subject:'people',flow:{...flow,inputs:[{key:'age',type:'integer'}],requires:undefined}});
});
