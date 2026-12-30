import {test,expect,openSchema,stored} from './session';
import {join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import type {Page} from 'playwright/test';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

function controls(page:Page) {
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const input=(name:string)=>page.getByRole('dialog').getByLabel(name,{exact:true});
  const choose=async(label:string,name:string)=>{
    await page.getByRole('combobox',{name:label,exact:true}).click();
    await page.getByRole('option',{name,exact:true}).click();
  };
  const click=async(name:string)=>button(name).click({timeout:5000});
  return {button,click,choose,input};
}

test('Money from within a new product',async({fixture:studio})=>{
  const {page,root}=studio;
  const {revisionFor}=require('../../core/v2/commit.cjs');
  const {sha}=require('../../core/v2/recovery.cjs');
  const {button,click,input,choose}=controls(page);
  const docs=async()=>Promise.all((await studio.markdownFiles()).map(async path=>parseDoc(path,await readFile(join(root,path)))));
  const fixture={
    revisionAfterCancel:async()=>revisionFor(await Promise.all((await studio.markdownFiles()).map(async path=>
      [path,sha(await readFile(join(root,path)))]))),
    typeCount:async(name:string)=>(await docs()).filter(d=>d.kind==='type'&&d.name.toLowerCase()===name).length
  };
  await click('Create category');
  await input('Category name').fill('Product');
  await click('Add field');
  const callerName=input('Field name');
  await callerName.fill('Purchase price');
  await click('New type');
  await input('Type name').fill('Money');
  await click('Add field');
  await input('Field name').fill('Currency');
  await choose('Field type','Choice');
  await input('Options').fill('USD,EUR,GBP');
  await input('Options').press('Enter');
  await click('Apply field');
  await click('Add field');
  await input('Field name').fill('Amount');
  await choose('Field type','Decimal');
  await input('Precision').fill('2');
  await click('Apply field');
  await button('Move Amount up').press('Enter');
  await input('Validation').check();
  await expect(page.getByRole('switch',{name:'Unique'})).toHaveCount(0);
  await click('Edit Amount');
  await input('Minimum').fill('0');
  await click('Apply field');
  await input('Appearance').check();
  await input('Display template').fill('{amount} {currency}');
  await input('Sample Amount').fill('1250.00');
  await choose('Sample Currency','USD');
  const preview=page.getByRole('status',{name:'Display preview'});
  await expect(preview).toHaveText('1,250.00 USD');
  await input('Display template').fill('{amount.constructor()}');
  await expect(button('Use type')).toBeDisabled();
  await input('Display template').fill('{amount} {currency}');
  await click('Use type');
  await expect(callerName).toHaveValue('Purchase price');
  await expect(button('New type')).toBeFocused();
  await click('Apply field');
  await click('Add field');
  await callerName.fill('Selling price');
  await choose('Field type','Money');
  await click('Apply field');
  const beforeReview=await fixture.revisionAfterCancel();
  await click('Review changes');
  await expect(button('Confirm changes')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(button('Review changes')).toBeFocused();
  expect(await fixture.revisionAfterCancel()).toBe(beforeReview);
  await click('Review changes');
  await click('Confirm changes');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await fixture.typeCount('money')).toBe(1);
  const documents=await docs(),money=documents.find(d=>d.kind==='type');
  expect(money.attributes).toMatchObject([{key:'amount',type:'decimal',precision:2,min:'0'},{key:'currency',type:'enum',options:['USD','EUR','GBP']}]);
  const product=documents.find(d=>d.kind==='category');
  expect(product.attributes).toMatchObject([{key:'purchase_price',type:money.id},{key:'selling_price',type:money.id}]);
  await click('Create category');
  await input('Category name').fill('Books');
  await choose('Parent category','Product');
  await expect(button('Purchase price from Product')).toBeVisible();
  await click('Purchase price from Product');
  await expect(input('Category name')).toHaveValue('Product');
  await page.keyboard.press('Escape');
  await expect(input('Category name')).toHaveValue('Books');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog',{name:'Discard changes?'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input('Category name')).toHaveValue('Books');
  await click('Cancel');
  await click('Discard');
  expect(await docs()).toEqual(documents);
});

test('Weapons fields reach Swords without rewriting values, with paged warnings',async({fixture})=>{
  const {page,root}=fixture;
  const {button,click,input,choose}=controls(page);
  const put=async(kind:string,id:string,name:string,extra={})=>{
    const doc={lore:2,kind,id,name,body:'Keep this article.\n',...extra};
    const file=join(root,pathFor(doc));
    await mkdir(join(file,'..'),{recursive:true});
    await writeFile(file,formatDoc(doc));
    return file;
  };
  await put('category','weapons','Weapons');
  const swords=await put('category','swords','Swords',{parent:'weapons'});
  const files=await Promise.all(Array.from({length:55},(_,i)=>put('entity','s-'+i,'Sword '+i,{category:'swords'})));
  files.push(swords);
  const snapshot=()=>Promise.all(files.map(file=>readFile(file,'utf8')));
  const original=await snapshot();
  await expect(button('Sword 0')).toBeVisible();
  await openSchema(page);
  await click('Weapons');
  // What exists opens in the same panel as everywhere. No form covers the page.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const panel=page.locator('.la-side');
  await panel.getByRole('textbox',{name:'New field'}).fill('Damage');
  await page.keyboard.press('Enter');
  await choose('Type of Damage','Whole number');
  await click('Settings of Damage');
  await panel.getByRole('switch',{name:'Required'}).check();
  await expect(page.getByRole('dialog')).toContainText('55 values');
  await page.getByRole('dialog').getByRole('button',{name:'Change',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async()=>(await stored(root,{kind:'category',id:'weapons'})).attributes).toEqual([{key:'damage',name:'Damage',type:'integer',required:true}]);
  await openSchema(page);
  await page.getByRole('dialog').getByRole('button',{name:'Swords',exact:true}).click();
  await expect(panel.getByRole('row',{name:/Damage/})).toContainText('from Weapons');
  expect(await snapshot()).toEqual(original);
});

test('search finds a late type and identifies duplicate labels without scanning entity details',async({fixture})=>{
  const {page,root}=fixture;
  const {click,input}=controls(page);
  const folder=join(root,'types');
  await mkdir(folder);
  for(let start=0;start<1002;start+=50){
    await Promise.all(Array.from({length:Math.min(50,1002-start)},(_,offset)=>{
      const n=start+offset,id='type-'+String(n).padStart(4,'0');
      return writeFile(join(folder,id+'.md'),formatDoc({lore:2,kind:'type',id,name:n>=1000?'Late type':'Shared',body:''}));
    }));
  }
  const sentinel=join(root,'categories','products');
  await mkdir(join(sentinel,'objects'),{recursive:true});
  await writeFile(join(sentinel,'category.md'),formatDoc({lore:2,kind:'category',id:'products',name:'Products',body:''}));
  await writeFile(join(sentinel,'objects','ready.md'),formatDoc({lore:2,kind:'entity',category:'products',id:'ready',name:'Ready',body:''}));
  await click('Ready');
  await openSchema(page);
  await input('Data types').check();
  await input('Search').fill('Late type');
  const matches=page.getByRole('button',{name:'Late type'});
  await expect(matches).toHaveCount(2);
  await expect(matches.first()).toContainText('type-1000');
  await expect(matches.last()).toContainText('type-1001');
  await input('Categories').check();
  await click('Products');
  await page.locator('.la-side').getByRole('textbox',{name:'New field'}).fill('Quote');
  await page.keyboard.press('Enter');
  await click('Settings of Quote');
  await page.getByRole('combobox',{name:'Field type'}).click();
  await page.getByRole('searchbox',{name:'Search Field type'}).fill('Late type');
  await page.getByRole('option',{name:'Late type'}).filter({hasText:'type-1001'}).click();
  await expect.poll(async()=>(await stored(root,{kind:'category',id:'products'})).attributes[0].type).toBe('type-1001');
});

test('relation endpoints, inverse, weight and typed edge fields persist through nested menus',async({fixture})=>{
  const {page,root}=fixture;
  const {click,input,choose,button}=controls(page);
  await page.setViewportSize({width:390,height:844});
  await click('Create category');
  await input('Category name').fill('Teams');
  await click('Save');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openSchema(page);
  await input('Relations').check();
  await click('New relation');
  await input('Relation name').fill('Supports');
  await input('Inverse label').fill('Supported by');
  for(const label of ['Source','Target']){
    await choose(label,'Teams');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('combobox',{name:label})).toBeFocused();
  }
  await input('4').check();
  await click('Add field');
  await input('Field name').fill('Reviewers');
  await expect(page.getByRole('switch',{name:'Unique'})).toHaveCount(0);
  await choose('Field type','List');
  await choose('List item type','Map');
  await choose('Map value type','Link');
  await expect(page.getByRole('switch',{name:'Unique'})).toHaveCount(0);
  await choose('Target categories','Teams');
  await page.keyboard.press('Escape');
  await click('Apply field');
  await expect(button('Edit Reviewers')).toContainText('List of Map of Link');
  await click('Review changes');
  await click('Confirm changes');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const docs=await Promise.all((await fixture.markdownFiles()).map(async path=>parseDoc(path,await readFile(join(root,path)))));
  const teams=docs.find(d=>d.kind==='category').id;
  expect(docs.find(d=>d.kind==='relation')).toMatchObject({inverse:'Supported by',source:[teams],target:[teams],weight:4,
    attributes:[{name:'Reviewers',type:'list',items:{type:'map',values:{type:'reference',target:[teams]}}}]});
});

test('bundles, child rules and renderer persist, collisions block confirmation',async({fixture})=>{
  const {page,root}=fixture;
  const {click,input,choose,button}=controls(page);
  await openSchema(page);
  await input('Bundles').check();
  await click('New bundle');
  await input('Bundle name').fill('Stats');
  await click('Add field');
  await input('Field name').fill('Speed');
  await choose('Field type','Whole number');
  await input('Default').fill('10');
  await click('Apply field');
  await click('Review changes');
  await click('Confirm changes');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await click('Create category');
  await input('Category name').fill('Ships');
  await choose('Bundles','Stats');
  await page.keyboard.press('Escape');
  await expect(button('Speed from Stats')).toBeVisible();
  await input('Restrict child categories').check();
  await choose('Renderer','Card');
  await click('Add field');
  await input('Field name').fill('Speed');
  await click('Apply field');
  await click('Review changes');
  await expect(page.getByRole('heading',{name:/Blocking errors/})).toBeVisible();
  await expect(button('Confirm changes')).toBeDisabled();
  expect(await fixture.markdownFiles()).toHaveLength(2);
  await click('Cancel');
  await click('Remove Speed');
  await click('Review changes');
  await click('Confirm changes');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const docs=await Promise.all((await fixture.markdownFiles()).map(async path=>parseDoc(path,await readFile(join(root,path)))));
  const stats=docs.find(d=>d.kind==='field');
  expect(stats.attributes[0]).toMatchObject({name:'Speed',type:'integer',default:10});
  expect(docs.find(d=>d.kind==='category')).toMatchObject({bundles:[stats.id],allowedChildren:[],renderer:'card'});
});

test('discarding an inline caller removes its private types, not a sibling draft',async({fixture})=>{
  const {page}=fixture;
  const {click,input,choose,button}=controls(page);
  await click('Create category');
  await input('Category name').fill('Store');
  await click('Add field');
  await input('Field name').fill('Kept');
  await choose('Field type','Whole number');
  await input('Default').fill('10');
  await click('Apply field');
  await click('Add field');
  await input('Field name').fill('Discarded');
  await click('New type');
  await input('Type name').fill('Temporary');
  await click('Use type');
  await click('Cancel');
  await click('Discard');
  await click('Edit Kept');
  await expect(input('Default')).toHaveValue('10');
  await page.getByRole('combobox',{name:'Field type'}).click();
  await expect(page.getByRole('option',{name:'Temporary'})).toHaveCount(0);
  await page.getByRole('option',{name:'Text',exact:true}).click();
  await expect(input('Default')).toHaveValue('');
  await input('Field name').fill('Renamed');
  await expect(input('Field key')).toHaveValue('kept');
  await click('Apply field');
  await expect(button('Edit Renamed')).toContainText('Text');
  await click('Review changes');
  await click('Confirm changes');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await fixture.markdownFiles()).toHaveLength(2);
});

async function seedDefinitions(root:string,page:Page,definitions:Record<string,unknown>[]){
  const put=async(value:Record<string,unknown>)=>{
    const doc={lore:2,body:'Original article.\n',...value};
    const file=join(root,pathFor(doc));
    await mkdir(join(file,'..'),{recursive:true});
    await writeFile(file,formatDoc(doc));
  };
  for(const definition of definitions)await put(definition);
  await put({kind:'category',id:'records',name:'Records'});
  await put({kind:'entity',id:'ready',name:'Ready',category:'records'});
  await expect(controls(page).button('Ready')).toBeVisible();
}

test('a scalar child restriction can be extended and removed without splitting its ID',async({fixture:{page,root}})=>{
  await seedDefinitions(root,page,[
    {kind:'category',id:'child-one',name:'Child one'},
    {kind:'category',id:'child-two',name:'Child two'},
    {kind:'category',id:'owner',name:'Owner',allowedChildren:'child-one'}
  ]);
  const {click,choose}=controls(page);
  await openSchema(page);
  await click('Owner');
  const children=page.getByRole('combobox',{name:'Can contain'});
  const allowed=()=>stored(root,{kind:'category',id:'owner'}).then(doc=>doc.allowedChildren);
  await expect(children).toHaveText('Child one');
  await choose('Can contain','Child one');
  await page.keyboard.press('Escape');
  await expect(children).toHaveText('Nothing');
  await expect.poll(allowed).toEqual([]);
  await click('Undo last change');
  await expect.poll(allowed).toBe('child-one');
  await expect(children).toHaveText('Child one');
  await choose('Can contain','Child two');
  await page.keyboard.press('Escape');
  await expect(children).toHaveText('Child one, Child two');
  await choose('Can contain','Child one');
  await page.keyboard.press('Escape');
  await expect(children).toHaveText('Child two');
  await expect.poll(allowed).toEqual(['child-two']);
  await page.getByRole('switch',{name:'Only of chosen categories'}).uncheck();
  await expect.poll(allowed).toBeUndefined();
});

test('a nameless type opens under its ID and can be named without losing data',async({fixture:{page,root}})=>{
  const original={kind:'type',id:'type-cost',attributes:[{key:'amount',name:'Amount',type:'decimal',precision:2}]};
  await seedDefinitions(root,page,[original]);
  const {click,input,button}=controls(page);
  await openSchema(page);
  await input('Data types').check();
  await click('type-cost');
  await expect(button('Settings of Amount')).toBeVisible();
  await page.locator('.la-side').getByRole('textbox',{name:'Name',exact:true}).fill('Cost');
  await page.keyboard.press('Enter');
  await expect.poll(()=>stored(root,{kind:'type',id:'type-cost'})).toEqual({...original,name:'Cost',lore:2,body:'Original article.\n'});
});

test('only named category members offer uniqueness inside a collection',async({fixture:{page}})=>{
  const {click,input,choose}=controls(page);
  await click('Create category');
  await input('Category name').fill('Products');
  await click('Add field');
  await input('Field name').fill('Parts');
  await choose('Field type','List');
  await choose('List item type','Map');
  await expect(input('Default')).toHaveCount(0);
  await choose('Map value type','Group of fields');
  const unique=page.getByRole('switch',{name:'Unique'});
  await expect(unique).toHaveCount(1);
  await expect(page.getByRole('switch',{name:'Required'})).toHaveCount(1);
  await click('Add field');
  await input('Field name').fill('Serial number');
  await unique.check();
  await click('Apply field');
  await click('Apply field');
  await click('Review changes');
  await click('Confirm changes');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('malformed presentation hints survive a type rename alongside an unsaved new entity',async({fixture:{page,root}})=>{
  const original={kind:'type',id:'type-cost',name:'Cost',display:2026,editor:{layout:'custom'},
    attributes:[{key:'amount',name:'Amount',type:'decimal',precision:2}]};
  await seedDefinitions(root,page,[original]);
  const {click,input}=controls(page);
  await click('Create');
  await page.locator('.la-editor').getByRole('button',{name:'Article',exact:true}).click();
  const article=page.getByLabel('Article source');
  await article.fill('Keep this unsaved draft.');
  await openSchema(page);
  await input('Data types').check();
  await click('Cost');
  const panel=page.locator('.la-side');
  await expect(panel.getByLabel('Display template')).toHaveValue('{amount}');
  await expect(panel.getByRole('combobox',{name:'Editor'})).toHaveText('Inline');
  await panel.getByRole('textbox',{name:'Name',exact:true}).fill('New cost');
  await page.keyboard.press('Enter');
  await expect.poll(()=>stored(root,{kind:'type',id:'type-cost'})).toEqual({...original,name:'New cost',lore:2,body:'Original article.\n'});
  await expect(article).toHaveValue('Keep this unsaved draft.');
});

test('a dropped stream preserves the rename and inline type through authenticated recovery',async({fixture:{page,host,root}})=>{
  const {click,input,button}=controls(page);
  // Cut only the active event stream in preview. The real reconnect supplies
  // a fresh manifest. Electron uses the same editing flow over IPC.
  if(host==='browser'){
    await page.addInitScript(()=>{
      const send=window.fetch;
      window.fetch=(url,init)=>{
        if(url!=='/api/v2/events')return send(url,init);
        const stop=new AbortController();
        window.addEventListener('disconnect',()=>stop.abort(),{once:true});
        return send(url,{...init,signal:AbortSignal.any([stop.signal,init!.signal!])});
      };
    });
    await page.reload();
  }
  async function reconnect(){
    if(host==='browser'){
      await page.evaluate(()=>window.dispatchEvent(new Event('disconnect')));
      await expect(button('Retry')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(button('Rename project')).toBeDisabled();
      await expect(button('Retry')).toHaveCount(0,{timeout:8000});
    }
  }
  await click('Rename project');
  await input('Project name').fill('My draft title');
  await reconnect();
  await expect(input('Project name')).toHaveValue('My draft title');
  await click('Save');
  await expect(button('Rename project')).toHaveText('My draft title');
  await click('Create category');
  await input('Category name').fill('Products');
  await click('Add field');
  await input('Field name').fill('Price');
  await click('New type');
  await input('Type name').fill('Money');
  await click('Add field');
  await input('Field name').fill('Amount');
  await reconnect();
  await expect(input('Field name')).toHaveValue('Amount');
  await click('Apply field');
  await expect(input('Type name')).toHaveValue('Money');
  await click('Use type');
  await expect(input('Field name')).toHaveValue('Price');
  await click('Apply field');
  await expect(input('Category name')).toHaveValue('Products');
  await click('Review changes');
  await click('Confirm changes');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(parseDoc('project.md',await readFile(join(root,'project.md'))).name).toBe('My draft title');
});
