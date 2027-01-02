import {readSaved,test,expect,openRow,shown} from './session';
import type {Page} from 'playwright/test';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
async function write(root:string,...docs:Doc[]){
  for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}
}
async function docs(root:string):Promise<Doc[]>{
  const files=(await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md'));
  // A save swaps the file, so a listed one can be gone for a moment.
  return Promise.all(files.map(async file=>parseDoc(file,await readFile(join(root,file)).catch(()=>readSaved(join(root,file))))));
}
const bytes=async(root:string)=>{
  const hash=createHash('sha256');
  for(const file of (await readdir(root,{recursive:true})).filter(file=>file.endsWith('.md')).sort())hash.update(file).update(await readFile(join(root,file)));
  return hash.digest('hex');
};
const pages=(page:Page)=>page.getByRole('navigation',{name:'Project structure'});
const diagram=(page:Page)=>page.getByRole('region',{name:/^Process /});
const step=(page:Page,name:string|RegExp)=>diagram(page).getByRole('button',{name:typeof name==='string'?new RegExp('^'+name+', '):name});
const side=(page:Page)=>page.locator('.la-side');
const trial=(page:Page)=>page.getByRole('complementary',{name:'Try the process'});
async function choose(page:Page,label:string,option:string|RegExp){
  await side(page).getByRole('combobox',{name:label,exact:true}).click();
  await page.getByRole('option',{name:option}).first().click();
}
async function add(page:Page,kind:string){
  await page.getByRole('button',{name:'Add step'}).click();
  await page.getByRole('menuitem',{name:kind,exact:true}).click();
  await expect(side(page).getByRole('textbox',{name:'Name',exact:true})).toHaveText(kind);
}
async function name(page:Page,text:string){
  const field=side(page).getByRole('textbox',{name:'Name',exact:true});
  await field.fill(text);await field.press('Enter');
  await expect(step(page,text)).toBeVisible();
}

test('a process is put together from nothing and tried out without writing anything',async({fixture:{page,root}})=>{
  await pages(page).getByRole('button',{name:'Add to project'}).click();
  await page.getByRole('menuitem',{name:'Process',exact:true}).click();
  await expect(step(page,'Start')).toBeVisible();
  await expect(step(page,'Done')).toBeVisible();
  // A new step goes in front of the end by itself.
  await add(page,'Ask for data');
  await name(page,'Order details');
  await side(page).getByRole('button',{name:'New value'}).click();
  await side(page).getByLabel('Name of the new value').fill('Order ID');
  await side(page).getByLabel('Name of the new value').press('Enter');
  await expect(step(page,'Order details')).toContainText('Order ID');
  await add(page,'Choice');
  await name(page,'Condition of the parcel');
  const answers=side(page).getByRole('region',{name:'Answers'});
  await answers.getByLabel('Answer 1 text').fill('Unopened');
  await answers.getByLabel('Answer 1 text').press('Enter');
  await expect(diagram(page).getByText('Unopened')).toBeVisible();
  await expect(page.getByRole('button',{name:/to fix$/})).toHaveCount(0);
  await expect.poll(async()=>(await docs(root)).filter(doc=>doc.step).length).toBe(4);
  const next=(doc:Doc)=>doc.relations.map((edge:Doc)=>[edge.label,edge.target.id]);
  // The screen is ahead of the files. The label of the answer is the last edit.
  await expect.poll(async()=>(await docs(root)).some(doc=>doc.relations?.some((edge:Doc)=>edge.label==='Unopened'))).toBe(true);
  const saved=await docs(root),named=(text:string)=>saved.find(doc=>doc.name===text)!;
  expect(next(named('Start'))).toEqual([[undefined,named('Order details').id]]);
  expect(next(named('Order details'))).toEqual([[undefined,named('Condition of the parcel').id]]);
  expect(next(named('Condition of the parcel'))).toEqual([['Unopened',named('Done').id]]);
  const before=await bytes(root);
  await page.getByRole('button',{name:'Try it'}).click();
  await trial(page).getByRole('button',{name:'Start',exact:true}).click();
  await expect(trial(page).getByRole('button',{name:'Continue'})).toBeDisabled();
  await trial(page).getByLabel('Order ID',{exact:true}).fill('A-17');
  await trial(page).getByLabel('Order ID',{exact:true}).press('Tab');
  await trial(page).getByRole('button',{name:'Continue'}).click();
  await expect(step(page,'Condition of the parcel')).toHaveAttribute('aria-current','step');
  await trial(page).getByRole('button',{name:'Unopened'}).click();
  await expect(trial(page).getByRole('heading',{name:'Finished: Done'})).toBeVisible();
  await expect(trial(page).getByRole('list',{name:'Steps so far'}).getByRole('listitem')).toHaveCount(4);
  await trial(page).getByRole('button',{name:'Start again'}).click();
  await expect(trial(page).getByLabel('Order ID',{exact:true})).toHaveValue('');
  expect(await bytes(root)).toBe(before);
  // Deleting a step takes its arrows with it and one undo brings both back.
  await step(page,'Condition of the parcel').click();
  await page.getByRole('button',{name:'Try it'}).click();
  await step(page,'Condition of the parcel').click();
  await side(page).getByRole('button',{name:'Delete step'}).click();
  await expect(step(page,'Condition of the parcel')).toHaveCount(0);
  await expect(page.getByRole('button',{name:/to fix$/})).toBeVisible();
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(step(page,'Condition of the parcel')).toBeVisible();
  await expect(page.getByRole('button',{name:/to fix$/})).toHaveCount(0);
});

async function returns(root:string){
  const project=(await docs(root)).find(doc=>doc.kind==='project')!;
  const at=(id:string)=>({project:project.id,id});
  const then=(id:string,target:string,extra:Doc={})=>({id,type:'then',target:at(target),weight:1,...extra});
  await write(root,{...project,modules:[...new Set([...project.modules??[],'scenarios'])]},
    make('category','policy',{name:'Policies',attributes:[{key:'window',name:'Return window',type:'integer',unit:'day'}]}),
    make('category','step',{name:'Steps',role:'step'}),make('category','flow',{name:'Processes',role:'scenario'}),
    make('relation','then',{name:'Then',role:'transition',source:'step',target:'step'}),
    make('entity','eu',{name:'EU returns',category:'policy',attributes:{window:14}}),
    make('entity','us',{name:'US returns',category:'policy',attributes:{window:60}}),
    make('entity','refund',{name:'Return an order',category:'flow',scenario:{subject:'policy',
      inputs:[{key:'orderId',name:'Order ID',type:'text',required:true},{key:'age',name:'Days since delivery',type:'integer',unit:'day',required:true}],
      variables:[{key:'label',name:'Label',type:'text'}],outputs:[{key:'answer',name:'Answer',type:'text'}]}}),
    make('entity','r-start',{name:'Start',category:'step',parent:'refund',step:{type:'start'},relations:[then('a','r-ask')]}),
    make('entity','r-ask',{name:'Order',category:'step',parent:'refund',step:{type:'input',inputs:['orderId','age']},relations:[then('b','r-late')]}),
    make('entity','r-late',{name:'In time?',category:'step',parent:'refund',step:{type:'condition',
      when:{op:'lte',left:{input:'age'},right:{field:{ref:'subject',path:'window'}}}},relations:[then('c','r-label',{outcome:'true'}),then('d','r-no',{outcome:'false'})]}),
    make('entity','r-label',{name:'Print label',category:'step',parent:'refund',step:{type:'subscenario',call:at('label'),inputs:{order:{input:'orderId'}},outputs:{code:'label'}},relations:[then('e','r-out')]}),
    make('entity','r-out',{name:'Tell the customer',category:'step',parent:'refund',step:{type:'output',outputs:{answer:{input:'label'}}},relations:[then('f','r-end')]}),
    make('entity','r-end',{name:'Accepted',category:'step',parent:'refund',step:{type:'end'}}),
    make('entity','r-no',{name:'Refused',category:'step',parent:'refund',step:{type:'end'}}),
    make('entity','label',{name:'Make a label',category:'flow',scenario:{inputs:[{key:'order',name:'Order',type:'text',required:true}],variables:[],outputs:[{key:'code',name:'Code',type:'text'}]}}),
    make('entity','l-start',{name:'Begin',category:'step',parent:'label',step:{type:'start'},relations:[then('g','l-pick')]}),
    make('entity','l-pick',{name:'Carrier',category:'step',parent:'label',step:{type:'choice'},relations:[then('h','l-out',{outcome:'post',label:'Post'}),then('i','l-out',{outcome:'courier',label:'Courier'})]}),
    make('entity','l-out',{name:'Code',category:'step',parent:'label',step:{type:'output',outputs:{code:{input:'order'}}},relations:[then('j','l-end')]}),
    make('entity','l-end',{name:'Label ready',category:'step',parent:'label',step:{type:'end'}}));
}

test('edit and step through a return',async({fixture:{page,root}})=>{
  await returns(root);
  const calls:string[]=[];
  page.on('request',request=>{if(/\/action$/.test(new URL(request.url()).pathname))calls.push(request.url())});
  await openRow(page,'Return an order');
  await expect(step(page,'In time\\?')).toContainText('Days since delivery ≤ Return window');
  await expect(page.locator('body')).not.toContainText(/r-late|orderId/);
  const before=await bytes(root);
  await page.getByRole('button',{name:'Try it'}).click();
  // Without a policy nobody knows the window. The run says which value is missing.
  const start=async(days:string)=>{
    await trial(page).getByRole('button',{name:/^Start/}).click();
    await trial(page).getByLabel('Order ID',{exact:true}).fill('A-17');
    await trial(page).getByLabel('Days since delivery',{exact:true}).fill(days);
    await trial(page).getByLabel('Days since delivery',{exact:true}).press('Tab');
    await trial(page).getByRole('button',{name:'Continue'}).click();
  };
  await start('30');
  await expect(trial(page)).toContainText('Return window is not known');
  await expect(step(page,'In time\\?')).toHaveAttribute('aria-current','step');
  const subject=async(text:string)=>{
    await trial(page).getByRole('button',{name:/^(Choose|Change)$/}).click();
    await page.getByRole('dialog').getByRole('searchbox').fill(text);
    await page.getByRole('dialog').getByRole('option',{name:new RegExp('^'+text)}).first().click();
    await expect(trial(page)).toContainText('Runs for '+text);
  };
  await subject('EU returns');
  await start('30');
  await expect(trial(page).getByRole('heading',{name:'Finished: Refused'})).toBeVisible();
  // The same order under another policy takes the other way.
  await subject('US returns');
  await start('30');
  await expect(trial(page).getByRole('heading',{name:'Carrier'})).toBeVisible();
  await expect(step(page,'Print label')).toHaveAttribute('aria-current','step');
  await trial(page).getByRole('button',{name:'Courier'}).click();
  await expect(trial(page).getByRole('heading',{name:'Finished: Accepted'})).toBeVisible();
  await expect(trial(page).getByLabel('Results')).toContainText('AnswerA-17');
  await expect(trial(page).getByRole('list',{name:'Steps so far'})).toContainText('Courier');
  expect(await bytes(root)).toBe(before);
  // Looking at a called process never moves a run, and Back returns.
  await step(page,'Print label').dblclick();
  await expect(diagram(page)).toHaveAccessibleName('Process Make a label');
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(diagram(page)).toHaveAccessibleName('Process Return an order');
  await expect(trial(page)).toHaveCount(0);
  // The rule is changed in words and the next run follows it.
  await step(page,'In time\\?').click();
  await choose(page,'Condition 1 comparison','is more than');
  await expect(step(page,'In time\\?')).toContainText('Days since delivery > Return window');
  await page.getByRole('button',{name:'Try it'}).click();
  await subject('EU returns');
  await start('30');
  await expect(trial(page).getByRole('heading',{name:'Carrier'})).toBeVisible();
  await trial(page).getByRole('button',{name:'Stop'}).click();
  await expect(trial(page).getByRole('button',{name:'Start',exact:true})).toBeVisible();
  expect(calls).toEqual([]);
});

test('a condition is written without a single key or unit typed by hand',async({fixture:{page,root}})=>{
  await returns(root);
  await openRow(page,'Return an order');
  await step(page,'In time\\?').click();
  await side(page).getByRole('button',{name:'Add another'}).click();
  await choose(page,'Condition 2',/^Order ID/);
  await side(page).getByLabel('Condition 2 other side value').fill('A-17');
  await side(page).getByLabel('Condition 2 other side value').press('Enter');
  await expect(step(page,'In time\\?')).toContainText('and Order ID is A-17');
  const rule=async()=>(await docs(root)).find(doc=>doc.id==='r-late')?.step.when;
  await expect.poll(async()=>(await rule())?.of?.[1]).toEqual({op:'eq',left:{input:'orderId'},right:{value:'A-17',type:'text'}});
  await side(page).getByText('Any of these').click();
  await expect(step(page,'In time\\?')).toContainText('or Order ID is A-17');
  await side(page).getByRole('button',{name:'Remove condition 2'}).click();
  await expect.poll(async()=>(await rule())?.op).toBe('lte');
  await expect(side(page).getByRole('button',{name:'Remove condition 2'})).toHaveCount(0);
  // An arrow drawn from the free side of a decision asks nothing.
  await side(page).getByRole('button',{name:'Remove No'}).click();
  await expect(page.getByRole('button',{name:/to fix$/})).toBeVisible();
  await page.getByRole('button',{name:/to fix$/}).click();
  await expect(side(page).getByRole('note')).toHaveText('No arrow leads here.');
  await page.getByRole('button',{name:/to fix$/}).click();
  await expect(side(page).getByRole('note')).toHaveText('Connect what happens on “No”.');
  await choose(page,'No','Refused');
  await expect(page.getByRole('button',{name:/to fix$/})).toHaveCount(0);
});

test('processes are reached from a record and can be switched off and on again',async({fixture:{page,root}})=>{
  await returns(root);
  await shown(page,'Return an order');
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('Print label');
  await page.getByRole('option',{name:/Print label/}).first().click();
  await page.locator('.li-inspector').getByRole('button',{name:'Open process'}).click();
  await expect(diagram(page)).toHaveAccessibleName('Process Return an order');
  const project=(await docs(root)).find(doc=>doc.kind==='project')!;
  await write(root,{...project,modules:[]});
  await expect(page.getByRole('heading',{name:'Processes are turned off'})).toBeVisible();
  await page.getByRole('button',{name:'Turn on'}).click();
  await expect(step(page,'Order')).toBeVisible();
  // Deleting the page takes its steps along, and undo restores all of them.
  await page.getByRole('treeitem',{name:'Return an order'}).press('Delete');
  await expect(page.getByRole('dialog')).toContainText('Return an order and its steps');
  await page.getByRole('button',{name:'Delete entity'}).click();
  await expect(page.getByRole('treeitem',{name:'Return an order'})).toHaveCount(0);
  // The picture is ahead of the files.
  await expect.poll(async()=>(await docs(root)).filter(doc=>doc.parent==='refund').length).toBe(0);
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(page.getByRole('treeitem',{name:'Return an order'})).toBeVisible();
  await expect.poll(async()=>(await docs(root)).filter(doc=>doc.parent==='refund').length).toBe(7);
});

test('a quest plays as a conversation right from its card, and an answer can be taken back',async({example})=>{
  const {page,root}=await example('emberfall');
  await openRow(page,'Quests');
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Cards'}).click();
  const before=await bytes(root);
  await page.getByRole('button',{name:'Play The dark lighthouse'}).click();
  const feed=trial(page).getByRole('list',{name:'Steps so far'}),own=feed.locator('.lw-own');
  await expect(feed.getByRole('listitem').first()).toContainText('Mira Holt');
  await expect(feed).toContainText('Somebody took the lens.');
  await trial(page).getByRole('button',{name:'Run up the broken stairs'}).click();
  await expect(own).toHaveText(['Run up the broken stairs']);
  await expect(feed).toContainText('You lose an hour and a boot.');
  await expect(trial(page).locator('.lw-now')).toContainText('I already have my coat on.');
  await trial(page).getByRole('button',{name:'Only that the lens is gone'}).click();
  await expect(own).toHaveText(['Run up the broken stairs','Only that the lens is gone']);
  await expect(trial(page).getByLabel('Results')).toContainText('No');
  // One answer back keeps the first one and leads elsewhere.
  await trial(page).getByRole('button',{name:'One answer back'}).click();
  await expect(own).toHaveText(['Run up the broken stairs']);
  await trial(page).getByRole('button',{name:'The truth. Her partner did it'}).click();
  await expect(trial(page).getByLabel('Results')).toContainText('Yes');
  expect(await bytes(root)).toBe(before);
});

test('a fight counts life, charge and score, and every value stays in sight',async({example})=>{
  const {page,root}=await example('emberfall');
  await openRow(page,'Quests');
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Cards'}).click();
  const before=await bytes(root);
  await page.getByRole('button',{name:'Play The hound under the pier'}).click();
  const now=trial(page).getByLabel('Values now'),feed=trial(page).getByRole('list',{name:'Steps so far'}),line=trial(page).locator('.lw-now');
  const value=(name:string)=>now.locator('div',{has:page.getByText(name,{exact:true})}).locator('dd');
  await expect(value('Your life')).toHaveText('6 / 6');
  await expect(value('Hound life')).toHaveText('12 / 12');
  await expect(value('Score')).toHaveText('0');
  await expect(line).toContainText('Your life: 6. Flashes left: 2. The hound still has 12.');
  await trial(page).getByRole('button',{name:'Flash the lantern'}).click();
  await expect(value('Hound life')).toHaveText('7 / 12');
  await expect(value('Your life')).toHaveText('4 / 6');
  await expect(feed.getByLabel('What changed').first()).toContainText('Hound life 12');
  // The story keeps the numbers of its moment.
  await expect(feed).toContainText('Your life: 6. Flashes left: 2.');
  await expect(line).toContainText('Your life: 4. Flashes left: 1. The hound still has 7.');
  await trial(page).getByRole('button',{name:'Flash the lantern'}).click();
  // No charge is left: the answer is closed and says why.
  await expect(line.getByRole('button',{name:'Flash the lantern'})).toHaveCount(0);
  await expect(line).toContainText('Only when Lantern charge > 0');
  await trial(page).getByRole('button',{name:'One answer back'}).click();
  await expect(value('Lantern charge')).toHaveText('1 / 2');
  await trial(page).getByRole('button',{name:'Flash the lantern'}).click();
  await trial(page).getByRole('button',{name:'Strike with the blade'}).click();
  await expect(trial(page).getByRole('heading',{name:'Finished: Quiet under the pier'})).toBeVisible();
  await expect(feed).toContainText('You kept 2 life. Score: 7.');
  expect(await bytes(root)).toBe(before);
});

test('a duel in a ring shows both blows as they are counted and comes back to the next move',async({example})=>{
  const {page,root}=await example('emberfall');
  await openRow(page,'Quests');
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Cards'}).click();
  const before=await bytes(root);
  await page.getByRole('button',{name:'Play The drowned captain'}).click();
  const now=trial(page).getByLabel('Values now'),feed=trial(page).getByRole('list',{name:'Steps so far'}),line=trial(page).locator('.lw-now');
  // Only what lasts stands among the values. The numbers of a round are in its story.
  await expect(now.locator('dt')).toHaveText(['Your health','Captain’s health','Flasks']);
  await expect(line).toContainText('Your health: 20. The captain: 30. His blow is 8, his guard is 0.');
  const answer=(name:RegExp)=>line.getByRole('button',{name}).click();
  await answer(/^Block/);
  await expect(feed).toContainText('Attack 2 − guard 0 = 2 damage. The captain has 28 left.');
  await expect(feed).toContainText('Blow 8 − block 6 = 2 damage. You have 18 left.');
  await expect(line).toContainText('Your health: 18. The captain: 28. His blow is 5, his guard is 1.');
  await answer(/^Strike hard/);
  await expect(feed).toContainText('Blow 7 − block 0 = 7 damage. You have 11 left.');
  await answer(/^Drink/);
  // A blow that ends in the guard does not heal him.
  await expect(feed).toContainText('Attack 0 − guard 5 = 0 damage. The captain has 19 left.');
  await expect(line).toContainText('Your health: 17. The captain: 19. His blow is 8, his guard is 0.');
  // Every move stands in every round, so the next one waits for the new count.
  for(const [name,left] of [[/^Block/,17],[/^Strike hard/,8],[/^Drink/,8],[/^Block/,6]] as [RegExp,number][]){
    const rounds=await feed.getByText(/The captain has \d+ left/).count();
    await answer(name);
    await expect(feed.getByText(/The captain has \d+ left/)).toHaveCount(rounds+1);
    await expect(line).toContainText('The captain: '+left+'.');
  }
  await expect(line).toContainText('Only when Flasks > 0');
  await answer(/^Strike hard/);
  // Nine is more than the six he has left: the last blow wins.
  await expect(trial(page).getByRole('heading',{name:/^Finished: The ship is yours/})).toBeVisible();
  expect(await bytes(root)).toBe(before);
});

test('a number is named, changed by an answer and limited without leaving the process',async({example})=>{
  const {page,root}=await example('emberfall');
  await openRow(page,'The dark lighthouse');
  const saved=async(name:string)=>(await docs(root)).find(doc=>doc.name===name)!;
  await step(page,'How do you go up\\?').click();
  const costs=side(page).getByRole('group',{name:'Answer 2 changes'});
  await costs.getByRole('button',{name:'Change a value'}).click();
  // The process only keeps a yes or no so far, so a number is made here.
  await costs.getByRole('combobox',{name:'Value to change'}).click();
  await page.getByRole('option',{name:'New number…'}).click();
  await costs.getByLabel('Name of the new number').fill('Strength');
  await costs.getByLabel('Name of the new number').press('Enter');
  await expect(costs.getByRole('combobox',{name:'What happens to Strength'})).toBeVisible();
  await costs.getByRole('combobox',{name:'What happens to Strength'}).click();
  await page.getByRole('option',{name:'Take away'}).click();
  const by=costs.getByRole('spinbutton',{name:'Strength by value'});
  await expect(by).toHaveValue('1');
  await by.press('ArrowUp');
  await expect.poll(async()=>(await saved('How do you go up?'))?.relations[1].changes).toEqual([{key:'strength',op:'subtract',by:{value:2,type:'integer'}}]);
  await page.getByRole('button',{name:'Values',exact:true}).click();
  const own=side(page).getByRole('group',{name:'Strength',exact:true});
  await own.getByRole('spinbutton',{name:'Strength starts at'}).fill('5');
  await own.getByRole('spinbutton',{name:'Strength starts at'}).press('Enter');
  await own.getByRole('spinbutton',{name:'Strength at most'}).fill('3');
  await own.getByRole('spinbutton',{name:'Strength at most'}).press('Enter');
  // A start above the limit is shown before anybody plays.
  await expect(page.getByRole('button',{name:/to fix$/})).toBeVisible();
  await own.getByRole('spinbutton',{name:'Strength at most'}).fill('5');
  await own.getByRole('spinbutton',{name:'Strength at most'}).press('Enter');
  await expect(page.getByRole('button',{name:/to fix$/})).toHaveCount(0);
  await expect.poll(async()=>(await saved('The dark lighthouse'))?.scenario.variables[1]).toEqual({key:'strength',name:'Strength',type:'integer',value:5,max:5});
  await page.getByRole('button',{name:'Try it'}).click();
  await expect(async()=>{
    await trial(page).getByRole('button',{name:/^Start/}).first().click({timeout:3000});
    await trial(page).getByRole('button',{name:'Run up the broken stairs'}).click({timeout:3000});
    await expect(trial(page).getByLabel('Values now')).toContainText('Strength3 / 5',{timeout:3000});
  }).toPass();
});

test('a step gets a speaker and a line, and loses the speaker again',async({example})=>{
  const {page,root}=await example('emberfall');
  await openRow(page,'The dark lighthouse');
  await step(page,'The stairs give way').click();
  const saved=async()=>(await docs(root)).find(doc=>doc.name==='The stairs give way')!;
  await side(page).getByRole('button',{name:'Nobody, it is told'}).click();
  await page.getByRole('dialog',{name:'Who speaks'}).getByRole('searchbox').fill('Mira');
  await page.getByRole('dialog').getByRole('option',{name:/^Mira Holt/}).first().click();
  await expect.poll(async()=>(await saved())?.step.speaker?.id).toBe('npc-mira');
  await expect(diagram(page).getByRole('button',{name:/^The stairs give way, /})).toContainText('Mira Holt');
  await side(page).getByRole('textbox',{name:'Line'}).fill('I told you about the third step.');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await saved())?.description).toBe('I told you about the third step.');
  await page.getByRole('button',{name:'Try it'}).click();
  // The file is written first. A trial begun before the page has read it asks to start over.
  await expect(async()=>{
    await trial(page).getByRole('button',{name:/^Start/}).first().click({timeout:3000});
    await trial(page).getByRole('button',{name:'Run up the broken stairs'}).click({timeout:3000});
    await expect(trial(page).getByRole('list',{name:'Steps so far'}).getByRole('listitem').nth(2)).toContainText('Mira HoltI told you about the third step.',{timeout:3000});
  }).toPass();
  await page.getByRole('button',{name:'Try it'}).click();
  await step(page,'The stairs give way').click();
  await side(page).getByRole('button',{name:'Nobody speaks'}).click();
  await expect.poll(async()=>'speaker' in ((await saved())?.step??{speaker:1})).toBe(false);
});

test('a conversation fits a phone',async({example})=>{
  const {page}=await example('emberfall');
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Show structure'}).click();
  await openRow(page,'Quests');
  await page.getByRole('group',{name:'Project view'}).getByRole('button',{name:'Cards'}).click();
  await page.getByRole('button',{name:'Play The dark lighthouse'}).click();
  await trial(page).getByRole('button',{name:'Run up the broken stairs'}).click();
  await trial(page).getByRole('button',{name:'The truth. Her partner did it'}).click();
  await expect(trial(page).getByRole('heading',{name:/^Finished/})).toBeInViewport();
  const box=(await trial(page).boundingBox())!;
  expect(box.x).toBe(0);expect(box.width).toBe(390);expect(Math.round(box.y+box.height)).toBeLessThanOrEqual(844);
  expect(await trial(page).evaluate(node=>[...node.querySelectorAll('*')].every(item=>item.getBoundingClientRect().right<=391))).toBe(true);
  await page.screenshot({path:'dist/phone-talk.png'});
});

test('a closed answer stays visible and says what it needs',async({fixture:{page,root}})=>{
  await returns(root);
  const all=await docs(root),pick=all.find(doc=>doc.id==='l-pick')!;
  pick.relations[1].when={op:'eq',left:{input:'order'},right:{value:'VIP'}};
  await write(root,pick);
  await openRow(page,'Make a label');
  await page.getByRole('button',{name:'Try it'}).click();
  await trial(page).getByRole('button',{name:'Start',exact:true}).click();
  await expect(trial(page).getByRole('button',{name:'Post'})).toBeVisible();
  await expect(trial(page).getByRole('button',{name:'Courier'})).toHaveCount(0);
  await expect(trial(page).locator('.lw-closed')).toContainText(/CourierOnly when .*Order.*VIP/);
});

test('a quest that waits for something says what, and can be tried anyway',async({example})=>{
  const {page}=await example('emberfall');
  await openRow(page,'Into the Quiet Deep');
  await page.getByRole('button',{name:'Try it'}).click();
  await trial(page).getByRole('button',{name:'Start',exact:true}).click();
  await expect(trial(page)).toContainText(/It needs: .*The dark lighthouse.*Level ≥ 3/);
  await trial(page).getByRole('button',{name:'Play anyway'}).click();
  await expect(trial(page).getByRole('list',{name:'Steps so far'})).toContainText('No wind, and still the ship moves.');
});

test('an answer given while a save is still being read waits for it and counts once',async({example},info)=>{
  test.skip(info.project.name!=='browser','the desktop app has no requests to answer for');
  const {page}=await example('emberfall');
  await openRow(page,'The dark lighthouse');
  await page.getByRole('button',{name:'Try it'}).click();
  // What the project answers while it reads its files again, for a start and for an answer.
  const refused:Record<string,number>={};
  await page.route('**/api/v2/query',async route=>{
    const type=route.request().postData()?.match(/scenario(Start|Choose)/)?.[0];
    if(!type||(refused[type]??0)>1)return route.continue();
    refused[type]=(refused[type]??0)+1;
    await route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'INDEX_PENDING'})});
  });
  await trial(page).getByRole('button',{name:'Start',exact:true}).click();
  await trial(page).getByRole('button',{name:'Run up the broken stairs'}).click();
  await expect(trial(page).locator('.lw-own')).toHaveText(['Run up the broken stairs']);
  expect(refused).toEqual({scenarioStart:2,scenarioChoose:2});
});
