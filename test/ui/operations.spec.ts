import {test,expect,stored,drag,openRow,shown} from './session';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {dirname,join} from 'node:path';
import type {Page} from 'playwright/test';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function put(root:string,docs:Doc[]){for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}}
const invoices=make('category','invoices',{name:'Invoices',attributes:[{key:'total',name:'Total',type:'decimal',precision:2,unit:'EUR'},
  {key:'due',name:'Due',type:'date'},{key:'state',name:'State',type:'enum',options:['Draft','Waiting','Approved','Rejected']}]});
const invoice=(id:string,total:string,due:string,state:string)=>make('entity',id,{name:'Invoice '+id,category:'invoices',attributes:{total,due,state}}) as Doc & {id:string};
const bills=[invoice('a1','1200.10','2026-01-05','Approved'),invoice('a2','300.20','2026-01-20','Waiting'),invoice('a3','99.90','2026-03-02','Waiting')];
const sheet=(widgets:Doc[]=[])=>make('sheet','money',{name:'Money',order:1,view:{mode:'dashboard',layout:'force',widgets},placements:[],links:[]}) as Doc & {id:string};
const widget=(page:Page,name:string)=>page.getByRole('listitem',{name,exact:true}).and(page.locator('.lw-card'));
const settings=(page:Page)=>page.getByRole('complementary',{name:'Widget settings'});
const binding={category:'invoices'};

test('a dashboard is built from one kind of records and leads back to them',async({fixture:{page,root}})=>{
  await put(root,[invoices,...bills,sheet()]);
  await openRow(page,'Money');
  await page.getByRole('combobox',{name:'Records'}).click();
  await page.getByRole('option',{name:'Invoices'}).click();
  await page.getByRole('button',{name:'Build the dashboard'}).click();
  // The sum is exact to the cent, not a rounded float.
  await expect(widget(page,'Invoices · Total')).toContainText('1\u202f600.20\u00a0EUR');
  await expect(widget(page,'Invoices')).toContainText('3');
  await expect(widget(page,'Invoices · list').getByRole('row')).toHaveCount(4);
  // A bar opens the very records it counted.
  await widget(page,'Invoices · State').getByRole('button',{name:/Waiting/}).click();
  const records=page.getByRole('complementary',{name:'Records'});
  await expect(records.getByRole('listitem')).toHaveText([/Invoice a2/,/Invoice a3/]);
  await records.getByRole('button',{name:'Invoice a2'}).click();
  await expect(page.getByRole('complementary').getByRole('heading',{name:'Invoice a2'})).toBeVisible();
  // Two steps back: the record closes and the list is still there.
  await page.getByRole('button',{name:/^Close/}).last().click();
  await expect(records).toBeVisible();
  // The empty month between two others is drawn as a gap.
  await expect(widget(page,'Invoices · Due').getByRole('group',{name:'Chart'}).getByRole('button')).toHaveCount(3);
  const {view}=await stored(root,sheet());
  expect(JSON.stringify(view)).not.toContain('1600');
});
test('a widget is set up in the panel while it shows the result',async({fixture:{page,root}})=>{
  await put(root,[invoices,...bills,sheet([{id:'sum',kind:'sum',binding,field:'total'},{id:'count',kind:'count',binding}])]);
  await openRow(page,'Money');
  const sum=widget(page,'Invoices · Total');
  await sum.getByRole('button',{name:'Invoices · Total',exact:true}).click();
  const panel=settings(page);
  await panel.getByLabel('Critical from',{exact:true}).fill('1000');
  await page.keyboard.press('Enter');
  await expect(sum).toContainText('Critical');
  await panel.getByRole('button',{name:'Filter'}).click();
  await page.getByRole('button',{name:'Add filter'}).click();
  await page.getByRole('combobox',{name:'Filter field'}).click();
  await page.getByRole('option',{name:'State'}).click();
  await page.getByRole('checkbox',{name:'Waiting'}).check();
  await expect(sum).toContainText('400.10\u00a0EUR');
  await expect(sum).not.toContainText('Critical');
  await page.keyboard.press('Escape');
  await panel.getByRole('combobox',{name:'Show as'}).click();
  await page.getByRole('option',{name:'Breakdown'}).click();
  // The filter and the limit stay, and what a breakdown has no use for is gone.
  await expect.poll(async()=>(await stored(root,sheet())).view.widgets[0]).toEqual({id:'sum',kind:'status',binding,group:'state',threshold:{critical:1000},
    predicate:{op:'all',clauses:[{op:'in',field:'attributes.state',values:['Waiting']}]}});
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(widget(page,'Invoices · Total')).toBeVisible();
});
test('widgets are moved and resized with the keyboard and the mouse',async({fixture:{page,root}})=>{
  await put(root,[invoices,...bills,sheet([{id:'sum',title:'Money in',kind:'sum',binding,field:'total'},{id:'count',title:'How many',kind:'count',binding},{id:'list',title:'All of them',kind:'list',binding}])]);
  await openRow(page,'Money');
  const order=async()=>((await stored(root,sheet())).view.widgets as Doc[]).map(item=>item.id+':'+(item.grid?.w??'-'));
  await expect(widget(page,'Money in')).toContainText('EUR');
  const before=(await widget(page,'Money in').boundingBox())!.width;
  await widget(page,'Money in').getByRole('separator').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async()=>(await widget(page,'Money in').boundingBox())!.width).toBeGreaterThan(before*1.2);
  await widget(page,'How many').getByRole('button',{name:'Actions for How many'}).click();
  await page.getByRole('menuitem',{name:'Move earlier'}).click();
  await expect.poll(order).toEqual(['count:-','sum:4','list:-']);
  await drag(page,widget(page,'All of them').locator('header'),widget(page,'How many'));
  await expect.poll(order).toEqual(['list:-','count:-','sum:4']);
  const grip=(await widget(page,'How many').getByRole('separator').boundingBox())!,card=(await widget(page,'How many').boundingBox())!;
  await page.mouse.move(grip.x+5,grip.y+20);await page.mouse.down();
  await page.mouse.move(card.x+card.width*2,grip.y+20,{steps:5});await page.mouse.up();
  await expect.poll(async()=>(await order())[1]).toBe('count:6');
});
test('a widget let go between two others lands next to the closest one',async({fixture:{page,root}})=>{
  await put(root,[invoices,...bills,sheet([{id:'sum',title:'Money in',kind:'sum',binding,field:'total'},{id:'count',title:'How many',kind:'count',binding},{id:'list',title:'All of them',kind:'list',binding}])]);
  await openRow(page,'Money');
  await expect(widget(page,'All of them').getByRole('row')).toHaveCount(4);
  await expect(widget(page,'Money in')).toContainText('EUR');
  const from=(await widget(page,'All of them').locator('header').boundingBox())!,to=(await widget(page,'Money in').boundingBox())!;
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();
  await page.mouse.move(from.x+from.width/2,from.y-20,{steps:4});
  await page.mouse.move(to.x+to.width+4,to.y+to.height/2,{steps:12});await page.mouse.move(to.x+to.width+5,to.y+to.height/2+6,{steps:3});
  await page.mouse.up();
  await expect.poll(async()=>((await stored(root,sheet())).view.widgets as Doc[]).map(item=>item.id)).toEqual(['list','sum','count']);
});
test('a waiting record is decided on the dashboard and undone',async({fixture:{page,root}})=>{
  await put(root,[invoices,...bills,sheet([{id:'wait',title:'To approve',kind:'approvals',binding,field:'state',pending:['Waiting'],decisions:{approve:'Approved',reject:'Rejected'},columns:['total']}])]);
  await openRow(page,'Money');
  const wait=widget(page,'To approve');
  await wait.getByRole('button',{name:'Approved: Invoice a2'}).click();
  await expect(wait).not.toContainText('Invoice a2');
  await expect.poll(async()=>(await stored(root,bills[1])).attributes).toEqual({total:'300.20',due:'2026-01-20',state:'Approved'});
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(wait).toContainText('Invoice a2');
});
test('a widget whose field is gone says so and can be repaired',async({fixture:{page,root}})=>{
  await put(root,[invoices,...bills,sheet([{id:'old',title:'Old total',kind:'sum',binding,field:'gone'},{id:'odd',title:'Odd',kind:'sum',binding}])]);
  await openRow(page,'Money');
  await expect(widget(page,'Old total')).toContainText('The field it was built on is gone');
  await expect(widget(page,'Odd').getByRole('button',{name:'Set up'})).toBeVisible();
  await widget(page,'Old total').getByRole('button',{name:'Old total',exact:true}).click();
  await settings(page).getByRole('combobox',{name:'Add up'}).click();
  await page.getByRole('option',{name:'Total'}).click();
  await expect(widget(page,'Old total')).toContainText('1\u202f600.20');
});
test('a dashboard reads as one column on a phone',async({fixture:{page,root}})=>{
  await page.setViewportSize({width:390,height:844});
  await put(root,[invoices,...bills,sheet([{id:'sum',title:'Money in',kind:'sum',binding,field:'total'},{id:'count',title:'How many',kind:'count',binding},{id:'list',title:'All of them',kind:'list',binding,columns:['total','due','state']}])]);
  await page.getByRole('button',{name:/structure|sidebar|Show/i}).first().click();
  await openRow(page,'Money');
  await expect(widget(page,'All of them')).toContainText('Invoice a3');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for(const name of ['Money in','How many','All of them']){const box=(await widget(page,name).boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(390)}
});

test('an outside action leaves only after its exact text was approved, and only once',async({fixture:{page,root}})=>{
  const sent:Doc[]=[],known=new Set<string>();
  let lose=false;
  const server=createServer(async(request,response)=>{
    const chunks:Buffer[]=[];
    for await(const chunk of request)chunks.push(chunk as Buffer);
    const body=JSON.parse(Buffer.concat(chunks).toString());
    if(request.url==='/read')return response.end(JSON.stringify({events:[]}));
    if(request.url==='/status')return response.end(JSON.stringify({state:known.has(body.key)?'succeeded':'unknown'}));
    sent.push(body.action);known.add(body.key);
    if(lose)return response.destroy();
    response.end(JSON.stringify({state:'succeeded',receipt:'r1'}));
  });
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
  try{
    const state=process.env.LORE_STATE_DIR!;
    await mkdir(state,{recursive:true});
    await writeFile(join(state,'connectors.json'),JSON.stringify({[root]:[{id:'mail',type:'http',endpoint:'http://127.0.0.1:'+(server.address() as {port:number}).port,status:true,actions:{'send-reply':{effect:'Sends one email',idempotent:true}}}]}));
    await put(root,[invoices,...bills,sheet([{id:'out',kind:'approvals',binding:{outbox:true}}])]);
    const stage=(target:string,text:string)=>page.evaluate(async([target,text])=>{
      const step={type:'stage',action:{provider:'mail',actionId:'send-reply',target,args:{text},expectedVersion:null}};
      const desktop=(window as any).loreDesktop;
      if(desktop){const reply=await desktop.v2.action(step);if(reply?.error)throw Error(JSON.stringify(reply.error));return}
      const token=Object.values(sessionStorage).find(value=>/^[a-f0-9]{64}$/.test(value));
      const reply=await fetch('/api/v2/action',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(step)});
      if(!reply.ok)throw Error(await reply.text());
    },[target,text]);
    await shown(page,'Money');
    await stage('ana@example.test','Paid today');
    await openRow(page,'Money');
    const outbox=widget(page,'External actions'),panel=page.getByRole('complementary',{name:'Action'});
    await outbox.getByRole('button',{name:/ana@example.test/}).click();
    await expect(panel).toContainText('Sends one email.');
    await panel.getByRole('button',{name:'Edit'}).click();
    await panel.getByRole('textbox',{name:'text'}).fill('Paid on Friday');
    await panel.getByRole('button',{name:'Save changes'}).click();
    // Editing sends nothing. The new text is shown before it can be approved.
    await expect(panel).toContainText('Paid on Friday');
    expect(sent).toEqual([]);
    await panel.getByRole('button',{name:'Approve and send'}).click();
    await expect(panel).toContainText('Done');
    expect(sent.map(action=>[action.target,action.args.text])).toEqual([['ana@example.test','Paid on Friday']]);
    await expect(outbox).toContainText('No action waits');
    // A lost answer is not a failure and is never sent a second time.
    lose=true;
    await stage('ben@example.test','Hello');
    await outbox.getByRole('button',{name:/ben@example.test/}).click();
    await panel.getByRole('button',{name:'Approve and send'}).click();
    await expect(panel).toContainText('Delivery unknown');
    await panel.getByRole('button',{name:'Ask the receiver'}).click();
    await expect(panel).toContainText('Checked with the receiver');
    expect(sent).toHaveLength(2);
  }finally{server.closeAllConnections();await new Promise(done=>server.close(done))}
});

test('saving never makes the page jump',async({fixture:{page,root}})=>{
  await put(root,[invoices,...bills,sheet([{id:'sum',title:'Money in',kind:'sum',binding,field:'total'},{id:'count',title:'How many',kind:'count',binding}])]);
  await openRow(page,'Money');
  await expect(widget(page,'Money in')).toContainText('EUR');
  await page.evaluate(()=>{
    const seen=new Set<string>();
    (window as any).tops=()=>[...seen];
    const look=()=>{seen.add([Math.round(document.querySelector('.lw-grid')!.getBoundingClientRect().top),
      // The buttons of the page and its cards stay too.
      ...['.ls-tools button','.lw-page header button','.lw-card [role=separator]'].map(name=>document.querySelectorAll(name).length)].join());requestAnimationFrame(look)};
    look();
  });
  for(const id of ['count','sum','count']){
    await widget(page,id==='sum'?'Money in':'How many').getByRole('button',{name:/^Actions for/}).click();
    await page.getByRole('menuitem',{name:'Move earlier'}).click();
    await expect.poll(async()=>((await stored(root,sheet())).view.widgets as Doc[])[0].id).toBe(id);
    await page.waitForTimeout(400);
  }
  expect(await page.evaluate(()=>(window as any).tops())).toHaveLength(1);
});
test('a check that drags on is told without moving the page',async({fixture:{page,root}},info)=>{
  test.skip(info.project.name!=='browser','The window talks to its host past the network.');
  await put(root,[invoices,...bills,sheet([{id:'sum',title:'Money in',kind:'sum',binding,field:'total'}])]);
  await openRow(page,'Money');
  await expect(widget(page,'Money in')).toContainText('EUR');
  const places=()=>page.evaluate(()=>['.lw-grid','.ls-tools button','.ls-modes button'].flatMap(name=>[...document.querySelectorAll(name)].map(node=>{const {x,y,width}=node.getBoundingClientRect();return [x,y,width].map(Math.round).join()})));
  const before=await places();
  // A large project takes its time to look through what another program wrote.
  let checking=true;
  await page.route(/api\/v2\/query/,async route=>{
    if(!checking||route.request().postDataJSON().type!=='manifest')return route.continue();
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),stale:true,editable:false}});
  });
  await put(root,[{...bills[0],name:'Renamed outside'}]);
  const line=page.getByText('Checking for changes');
  await expect(line).toBeVisible();
  await page.waitForTimeout(3000);
  expect(await places()).toEqual(before);
  checking=false;
  await put(root,[{...bills[0],name:'Renamed again'}]);
  await expect(line).toBeHidden();
  expect(await places()).toEqual(before);
});
