import {describe,expect,test} from 'vitest';
import {amount,complete,filled,inSlice,lacks,periodName,predicateOf,resized,rulesFrom,starter,titleOf,widthOf} from '../../studio/ops/widgets';
import type {Binding} from '../../studio/views/rowModel';
import type {Widget} from '../../studio/pages/types';

const column=(key:string,type:string,options?:string[]):Binding=>({key,label:key,type,definition:{key,name:key,type,options}} as unknown as Binding);
const invoices=[column('total','decimal'),column('due','date'),column('state','enum',['Draft','Waiting','Approved','Rejected']),column('from','reference')];
const base:Widget={id:'w',kind:'count',binding:{category:'invoices'}};

describe('a widget keeps only what its kind understands',()=>{
  test('another kind fills its own gaps and drops foreign settings',()=>{
    const list=complete({...base,kind:'list',threshold:{warn:3}},invoices);
    expect(list.columns).toEqual(['total','due']);
    const total=complete({...list,kind:'sum'},invoices);
    expect(total).toEqual({...base,kind:'sum',threshold:{warn:3},field:'total'});
    expect(complete({...total,kind:'trend'},invoices)).toEqual({...base,kind:'trend',threshold:{warn:3},field:'total',date:'due',interval:'month'});
  });
  test('approval guesses which answers mean waiting, yes and no',()=>{
    expect(complete({...base,kind:'approvals'},invoices)).toMatchObject({field:'state',pending:['Waiting'],decisions:{approve:'Approved',reject:'Rejected'}});
    // A decision never puts the record back among the waiting ones.
    const odd=complete({...base,kind:'approvals'},[column('state','enum',['One','Two','Three'])]);
    expect(odd).toMatchObject({pending:['One'],decisions:{approve:'Two',reject:'Three'}});
    expect(complete({...base,kind:'approvals'},[column('state','enum',['One','Two'])]).decisions).toBeUndefined();
  });
  test('russian answers are told apart too',()=>{
    expect(complete({...base,kind:'approvals'},[column('state','enum',['Черновик','На согласовании','Одобрен','Отклонён'])])).toMatchObject({pending:['На согласовании'],decisions:{approve:'Одобрен',reject:'Отклонён'}});
  });
  test('a field that is gone is replaced, and a missing one is explained',()=>{
    expect(complete({...base,kind:'sum',field:'old'},invoices).field).toBe('total');
    expect(lacks(complete({...base,kind:'sum'},[column('note','text')]))).toContain('no number');
    expect(lacks(complete({...base,kind:'trend'},[]))).toContain('no date');
    expect(lacks({...base,binding:{}})).toContain('Choose');
    expect(lacks({...base,binding:{outbox:true}})).toBeUndefined();
  });
  test('the first page shows only widgets that can answer',()=>{
    expect(starter('invoices',invoices).map(widget=>widget.kind)).toEqual(['count','sum','status','trend','approvals','list']);
    expect(starter('notes',[column('note','text')]).map(widget=>widget.kind)).toEqual(['count','list']);
  });
});
test('money is written exactly, without rounding',()=>{
  expect(amount('12345678901234567.80','EUR')).toBe('12\u202f345\u202f678\u202f901\u202f234\u202f567.80\u00a0EUR');
  expect([amount('-1200.00'),amount('0'),amount(999),amount(undefined)]).toEqual(['-1\u202f200','0','999','—']);
});
test('empty periods are drawn, and a very long gap is not',()=>{
  const months=filled([{key:'2025-11',count:1},{key:'2026-02',count:2}]);
  expect(months.map(item=>[item.key,item.count])).toEqual([['2025-11',1],['2025-12',0],['2026-01',0],['2026-02',2]]);
  expect(filled([{key:'2025-12-29',count:1},{key:'2026-01-12',count:1}],'week').map(item=>item.key)).toEqual(['2025-12-29','2026-01-05','2026-01-12']);
  expect(filled([{key:'1900-01-01',count:1},{key:'2026-01-01',count:1}],'day')).toHaveLength(2);
  expect(periodName('2026','year')).toBe('2026');
});
test('a bar leads to exactly the records it counted',()=>{
  const month:Widget={...base,kind:'trend',date:'due'},group:Widget={...base,kind:'status',group:'from'};
  expect([inSlice(month,{key:'2026-02',label:''},{due:'2026-02-28'}),inSlice(month,{key:'2026-02',label:''},{due:'2026-03-01'})]).toEqual([true,false]);
  expect(inSlice({...month,interval:'week'},{key:'2025-12-29',label:''},{due:'2026-01-04T22:00:00Z'})).toBe(true);
  expect(inSlice(group,{key:'ana',label:''},{from:{ref:{project:'p',id:'ana'}}})).toBe(true);
  expect([inSlice(group,{key:null,label:''},{from:null}),inSlice(group,{key:'ana',label:''},{from:null})]).toEqual([true,false]);
  // "No" is an answer, not an empty field.
  expect([inSlice(group,{key:false,label:''},{from:false}),inSlice(group,{key:null,label:''},{from:false})]).toEqual([true,false]);
});
test('a filter made elsewhere survives an edit of the simple one',()=>{
  const foreign={op:'none' as const,clauses:[{op:'eq' as const,field:'attributes.state',value:'Draft'}]},own={op:'in' as const,field:'attributes.state',values:['Waiting']};
  const {rules,rest}=rulesFrom({op:'all',clauses:[own,foreign]},invoices);
  expect([rules.length,rest]).toEqual([1,[foreign]]);
  expect(predicateOf(rules,rest)).toEqual({op:'all',clauses:[own,foreign]});
  expect(predicateOf([],[])).toBeUndefined();
});
test('titles and widths have sensible defaults',()=>{
  expect(titleOf({...base,kind:'status',group:'state'},'Invoices',{state:{name:'State'}})).toBe('Invoices · State');
  expect(titleOf({...base,title:'Mine'},'Invoices')).toBe('Mine');
  expect([widthOf(base),widthOf(resized(base,8)),widthOf(resized(base,7)),widthOf(resized(base,100))]).toEqual([3,8,6,12]);
});

test('sums stay sums and counts stay counts when a period is empty',()=>{
  const bucket=(key:string,rest={})=>({key,label:key,count:1,...rest});
  expect(filled([bucket('2026-01'),bucket('2026-03')])[1]).toEqual({key:'2026-02',label:'2026-02',count:0});
  expect(filled([bucket('2026-01',{sum:'5'}),bucket('2026-03',{sum:'1'})])[1]).toEqual({key:'2026-02',label:'2026-02',count:0,sum:'0'});
});
test('periods read as their month or day in any time zone',()=>{
  expect(periodName('2026-01')).toMatch(/26/);
  expect(periodName('2026-01')).not.toBe(periodName('2026-02'));
  expect(periodName('2026-03-09','week')).toMatch(/9/);
  expect(periodName('2026','year')).toBe('2026');
});
test('a feed and outside actions need no records, everything else names what it lacks',()=>{
  const with_=(rest:Partial<Widget>)=>lacks({...base,...rest} as Widget);
  expect([with_({binding:{outbox:true}}),with_({binding:{connector:'mail'}}),with_({})]).toEqual([undefined,undefined,undefined]);
  expect([with_({binding:{}}),with_({kind:'status'}),with_({kind:'trend'}),with_({kind:'approvals'}),with_({kind:'approvals',field:'state',pending:[]})].every(Boolean)).toBe(true);
  expect(with_({kind:'approvals',field:'state',pending:['Waiting']})).toBeUndefined();
  expect([titleOf({...base,binding:{connector:'mail'}}),titleOf({...base,binding:{outbox:true}})]).toEqual(['Activity','External actions']);
});
