import '@testing-library/jest-dom/vitest';
import {useState} from 'react';
import {afterEach,describe,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {boundKeys,curl,layoutOf,money,multiply,sum,type Row} from '../../studio/presentations/model';
import {parseCell,pasteCells,RecordGrid,type RecordColumn} from '../../studio/presentations/RecordGrid';
import {highlight} from '../../studio/presentations/Parts';
import {recordColumns} from '../../studio/presentations/lists';

vi.mock('../../studio/entities/PlainText',async original=>({...await original<object>(),...await import('./plain')}));
Object.assign(Element.prototype,{scrollIntoView(){}});
afterEach(cleanup);
const columns:RecordColumn[]=[{key:'name',label:'Name',required:true},{key:'type',label:'Type'},{key:'required',label:'Required',type:'boolean'},{key:'size',label:'Size',type:'integer'}];

describe('money arithmetic',()=>{
  test('adds decimals without binary drift',()=>{
    expect(sum(['0.1','0.2'])).toBe('0.3');
    expect(sum(['10','-2.55',3,'not a number',undefined])).toBe('10.45');
    expect(sum(['-0.01'])).toBe('-0.01');
    expect(sum([])).toBe('0');
    // Prices with a different number of digits, in any order.
    expect([sum(['1.5','0.25']),sum(['0.25','1.5']),sum(['0.001','2','0.10'])]).toEqual(['1.75','1.75','2.101']);
    expect([sum(['99999999999999999999.99','0.01']),sum(['-5','2.5','2.5'])]).toEqual(['100000000000000000000.00','0.0']);
    expect(sum(['9007199254740993','0.01'])).toBe('9007199254740993.01');
  });
  test('multiplies quantity by price exactly',()=>{
    expect(multiply(3,'19.99')).toBe('59.97');
    expect(multiply('0.5','-0.05')).toBe('-0.025');
    expect(multiply(2,undefined)).toBe('0');
  });
  test('groups thousands and keeps at least two decimals',()=>{
    expect(money('1234567.5','EUR')).toBe('1 234 567.50 EUR');
    expect(money('-1000')).toBe('-1 000.00');
    expect(money('0.125')).toBe('0.125');
  });
});

describe('layouts',()=>{
  test('an unknown layout reads as an article',()=>{
    for(const presentation of [undefined,{kind:'spaceship'},{kind:'constructor'},{kind:4}])expect(layoutOf({presentation}).kind).toBe('article');
  });
  test('only fields of the page itself leave the property list',()=>{
    expect(boundKeys({kind:'column',type:'sql',references:'rel-fk',note:'',primaryKey:'pk'})).toEqual(['sql','pk']);
    expect(boundKeys({kind:'process',owner:'runner'})).toEqual([]);
    expect(boundKeys({kind:'profile',subtitle:'role',facts:['email','role']})).toEqual(['role','email']);
  });
  test('flat records become a grid and nested ones stay in the editor',()=>{
    const line={id:'line',lore:2,kind:'type',name:'Line',body:'',attributes:[{key:'item',name:'Item',type:'text',required:true},{key:'price',name:'Price',type:'decimal'}]} as any;
    const list=(items:unknown)=>({key:'lines',name:'Lines',type:'list',items}) as any;
    expect(recordColumns(list('line'),{line})?.map(c=>[c.key,c.type,c.required])).toEqual([['item','text',true],['price','decimal',undefined]]);
    expect(recordColumns(list('text'),{})).toBeUndefined();
    expect(recordColumns({key:'a',name:'A',type:'text'} as any,{})).toBeUndefined();
    expect(recordColumns(list('line'),{line:{...line,attributes:[...line.attributes,{key:'tags',name:'Tags',type:'list',items:'text'}]}})).toBeUndefined();
  });
});

describe('request command',()=>{
  test('quotes the body and names every required input',()=>{
    const text=curl('POST','/people','Bearer · write',[{name:'Trace',in:'header'},{name:'dry',in:'query',required:true},{name:'page',in:'query'}],{example:'{"name":"O\'Brien"}'});
    expect(text).toContain("curl -X POST 'https://api.example.com/people?dry=…'");
    expect(text).toContain("-H 'Trace: …'");
    expect(text).toContain("-H 'Authorization: Bearer $TOKEN'");
    expect(text).toContain("-d '{\"name\":\"O'\\''Brien\"}'");
    expect(text).not.toContain('page=');
    expect(curl('GET','/','',[])).toBe("curl 'https://api.example.com/'");
  });
  test('a body names its own type, JSON when nothing is said',()=>{
    expect(curl('POST','/files','',[],{contentType:'text/csv',example:'a,b'})).toContain("'Content-Type: text/csv'");
    expect(curl('POST','/files','',[],{example:'{}'})).toContain("'Content-Type: application/json'");
    expect(curl('GET','/files','',[])).toBe("curl 'https://api.example.com/files'");
  });
  test('highlighting never changes the text',()=>{
    const source='{"a\\"b": [1, -2.5e3, true, null, "x: 1"]}';
    render(<pre data-testid="json">{highlight(source)}</pre>);
    expect(screen.getByTestId('json')).toHaveTextContent(source);
    expect(screen.getByTestId('json').querySelectorAll('[data-token=key]')).toHaveLength(1);
  });
});

describe('cells',()=>{
  test('typed values are checked before they reach a file',()=>{
    const parse=(type:RecordColumn['type'],raw:string,more={})=>parseCell({key:'x',label:'X',type,...more},raw);
    expect(parse('integer',' 12 ')).toBe(12);
    expect(()=>parse('integer','1.5')).toThrow('whole number');
    expect(()=>parse('integer','90071992547409931')).toThrow('whole number');
    expect(parse('decimal','1,50')).toBe('1.50');
    expect(()=>parse('decimal','1e3')).toThrow('number');
    expect(parse('boolean','Yes')).toBe(true);
    expect(parse('boolean','optional')).toBe(false);
    expect(()=>parse('date','2026-02-30T')).toThrow('YYYY-MM-DD');
    expect(parse('enum','Query',{options:[{id:'q',name:'Query'}]})).toBe('q');
    expect(()=>parse('text',' ',{required:true})).toThrow('X is required.');
    expect(parse('text',' ')).toBeUndefined();
  });
  test('a paste fills from the active cell and rejects a bad row as a whole',()=>{
    const rows=[{name:'a',type:'t'},{name:'b'}];
    expect(pasteCells(rows,columns,{row:1,column:0},'x\tint\tyes\t4\r\ny\t\tno\t')).toEqual([{name:'a',type:'t'},{name:'x',type:'int',required:true,size:4},{name:'y',required:false}]);
    expect(rows[1]).toEqual({name:'b'});
    expect(()=>pasteCells(rows,columns,{row:0,column:3},'1\nmany')).toThrow('Row 2 · Size');
    expect(()=>pasteCells(rows,columns,{row:2,column:1},'int')).toThrow('Name is required');
  });
});

function Harness({initial,save}:{initial:Row[],save:(rows:Row[])=>Promise<void>}){
  const [rows,set]=useState(initial);
  return <RecordGrid label="Parameters" noun="parameter" columns={columns} rows={rows} editable onChange={async next=>{await save(next);set(next)}}/>;
}
const cell=(name:string)=>screen.getByRole('gridcell',{name});
describe('record grid',()=>{
  test('Tab saves a cell and continues, Escape restores it',async()=>{
    const user=userEvent.setup(),save=vi.fn(async()=>{});
    render(<Harness initial={[{name:'id',type:'uuid'}]} save={save}/>);
    await user.click(cell('id · Name'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(cell('id · Name')).toHaveFocus();
    await user.dblClick(cell('id · Name'));
    await user.keyboard('entifier{Tab}');
    await waitFor(()=>expect(cell('identifier · Type')).toHaveFocus());
    expect(save).toHaveBeenLastCalledWith([{name:'identifier',type:'uuid'}]);
    await user.keyboard('{Enter}');
    await user.clear(screen.getByRole('textbox',{name:'Type'}));
    await user.keyboard('lost{Escape}');
    expect(cell('identifier · Type')).toHaveTextContent('uuid');
    expect(cell('identifier · Type')).toHaveFocus();
    expect(save).toHaveBeenCalledTimes(1);
  });
  test('a new row needs its first cell and never leaves an empty record',async()=>{
    const user=userEvent.setup(),save=vi.fn(async()=>{});
    render(<Harness initial={[]} save={save}/>);
    await user.click(screen.getByRole('button',{name:'Add parameter'}));
    await user.keyboard('{Enter}');
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole('grid')).toBeNull();
    await user.click(screen.getByRole('button',{name:'Add parameter'}));
    await user.keyboard('limit{Tab}');
    await waitFor(()=>expect(save).toHaveBeenCalledWith([{name:'limit'}]));
    expect(cell('limit · Type')).toHaveFocus();
  });
  test('a refused save returns the typed text to its cell',async()=>{
    const user=userEvent.setup();
    render(<Harness initial={[{name:'id'}]} save={async()=>{throw Error('The project changed.')}}/>);
    await user.dblClick(cell('id · Type'));
    await user.keyboard('text{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('The project changed.');
    expect(screen.getByRole('textbox',{name:'Type'})).toHaveValue('text');
  });
  test('an invalid number stays open with its reason',async()=>{
    const user=userEvent.setup(),save=vi.fn(async()=>{});
    render(<Harness initial={[{name:'id'}]} save={save}/>);
    await user.dblClick(cell('id · Size'));
    await user.keyboard('big{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number.');
    expect(save).not.toHaveBeenCalled();
  });
  test('space toggles, arrows travel and Alt moves a row',async()=>{
    const user=userEvent.setup(),save=vi.fn(async()=>{});
    render(<Harness initial={[{name:'a'},{name:'b'}]} save={save}/>);
    cell('a · Name').focus();
    await user.keyboard('{ArrowRight}{ArrowRight} ');
    await waitFor(()=>expect(save).toHaveBeenLastCalledWith([{name:'a',required:true},{name:'b'}]));
    cell('a · Name').focus();
    fireEvent.keyDown(cell('a · Name'),{key:'ArrowDown',altKey:true});
    await waitFor(()=>expect(save).toHaveBeenLastCalledWith([{name:'b'},{name:'a',required:true}]));
    await user.keyboard('{Delete}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Name is required.');
  });
  test('readers get values without any editing control',()=>{
    render(<RecordGrid label="Parameters" noun="parameter" columns={columns} rows={[{name:'id'}]}/>);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    fireEvent.doubleClick(cell('id · Name'));
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
