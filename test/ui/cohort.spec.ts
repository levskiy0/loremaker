import {test,expect,readSaved} from './session';
import {dirname,join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';

const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

test('create live and fixed cohorts from the project and inspect a saved member',async({fixture})=>{
  const {page,root}=fixture;
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  const combo=async(name:string,value:string)=>{
    await page.getByRole('combobox',{name,exact:true}).click();
    await page.getByRole('option',{name:value,exact:true}).click();
  };
  await expect(button('Create category')).toBeVisible();
  for(const item of [
    {kind:'category',id:'area',name:'Area',attributes:[{key:'region',name:'Region',type:'text',default:'EU'}]},
    {kind:'entity',id:'city',category:'area',name:'Париж'},
    {kind:'entity',id:'town',category:'area',name:'Kyoto',attributes:{region:'APAC'}}
  ]){
    const file=join(root,pathFor(item));
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,formatDoc({lore:2,...item,body:''}));
  }
  await expect(button('Париж')).toBeVisible();
  if(fixture.host==='browser')await page.setViewportSize({width:390,height:844});
  if(fixture.host==='browser')await button('Show structure').click();
  await expect(button('Cohorts')).toBeInViewport({ratio:1});
  await button('Cohorts').click();
  await button('New cohort').click();
  await field('Cohort name').fill('Europe');
  await field('Field').fill('region');
  await field('Value').fill('EU');
  await expect(page.getByText('1 member',{exact:true})).toBeVisible();
  await combo('Group by','Attribute');
  await field('Group field').fill('region');
  await expect(page.getByText('EU · 1',{exact:true})).toBeVisible();
  await expect(button('Save cohort')).toBeInViewport({ratio:1});
  await button('Save cohort').click();
  await expect(button('Europe')).toBeVisible();
  const path=(await fixture.markdownFiles()).find(key=>key.startsWith('cohorts/'))!;
  const saved=parseDoc(path,await readSaved(join(root,path)));
  expect(saved.filter).toEqual({op:'all',clauses:[{op:'eq',field:'region',value:'EU'}]});
  expect(saved.members).toBeUndefined();
  await button('New cohort').click();
  await field('Cohort name').fill('Manual');
  await combo('Membership','Static selection');
  await page.getByRole('checkbox',{name:'Kyoto',exact:true}).check();
  await expect(page.getByText('1 member',{exact:true})).toBeVisible();
  await button('Save cohort').click();
  await expect(button('Manual')).toBeVisible();
  await button('Europe').click();
  await page.getByRole('dialog').getByRole('button',{name:'Париж',exact:true}).click();
  await expect(page.getByRole('complementary',{name:'Inspector'})).toBeVisible();
});

test('nested filters retain decimal drafts and cannot save incomplete numbers',async({fixture})=>{
  const {page}=fixture;
  const failures:string[]=[];
  page.on('response',response=>{
    if(response.status()===400&&response.url().endsWith('/query'))failures.push(response.request().postData()??'');
  });
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  async function choose(name:string,value:string) {
    await page.getByRole('combobox',{name,exact:true}).click();
    await page.getByRole('option',{name:value,exact:true}).click();
  }
  if(fixture.host==='browser'){
    await page.setViewportSize({width:390,height:844});
    await button('Show structure').click();
  }
  await button('Cohorts').click();
  await button('New cohort').click();
  await field('Cohort name').fill('Nested values');
  for(let i=0;i<6;i++)await choose('Condition','All');
  await field('Field').fill('size');
  await choose('Value type','Number');
  await field('Value').fill('');
  await expect(field('Value')).toHaveValue('');
  await expect(button('Save cohort')).toBeDisabled();
  await field('Value').pressSequentially('-0.5');
  await expect(field('Value')).toHaveValue('-0.5');
  await expect(button('Save cohort')).toBeEnabled();
  await choose('Condition','Range');
  await field('Field').fill('size');
  await expect(button('Save cohort')).toBeDisabled();
  await field('Minimum').pressSequentially('-0.5');
  await field('Maximum').pressSequentially('1.25');
  await expect(field('Minimum')).toHaveValue('-0.5');
  await expect(field('Maximum')).toHaveValue('1.25');
  await expect(button('Save cohort')).toBeEnabled();
  await field('Maximum').fill('-');
  await expect(button('Save cohort')).toBeDisabled();
  await field('Maximum').fill('1.25');
  await expect(button('Save cohort')).toBeEnabled();
  expect(await page.getByRole('dialog').locator('.lk-body').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await button('Save cohort').click();
  await expect(button('Nested values')).toBeVisible();
  expect(failures).toEqual([]);
});

test('typed labels and comparison choices survive member paging and filter edits',async({fixture})=>{
  const {page,root}=fixture;
  const incomplete:string[]=[];
  page.on('request',request=>{
    if(request.url().endsWith('/query')&&request.postDataJSON()?.view?.groupBy==='attributes.')incomplete.push(request.url());
  });
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  const groupBy=page.getByRole('combobox',{name:'Group by',exact:true});
  async function group(value:string){
    await groupBy.click();
    await page.getByRole('option',{name:value,exact:true}).click();
  }
  const values=['0','false',0,false,'0 (number)','false (boolean)','number:0','boolean:false','"0"','x','y','z'];
  await expect(button('Create category')).toBeVisible();
  for(const item of [
    ...['text','number','boolean'].map(type=>({kind:'category',id:'type-'+type,name:type,
      attributes:[{key:'value',name:'Value',type}]})),
    ...values.map((value,i)=>({kind:'entity',id:'item-'+i,name:'Item '+i,attributes:{value},
      category:'type-'+(typeof value==='string'?'text':typeof value),tags:i?['visible']:['visible','first']})),
    {kind:'cohort',id:'all',name:'Universe',filter:{op:'tag',value:'visible'}},
    {kind:'cohort',id:'first',name:'Example',filter:{op:'tag',value:'first'}}
  ]){
    const file=join(root,pathFor(item));
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,formatDoc({lore:2,...item,body:''}));
  }
  await expect(button('Item 0')).toBeVisible();
  await button('Cohorts').click();
  await button('Universe').click();
  await group('Attribute');
  await field('Group field').fill('attributes.');
  await field('Group field').fill('attributes.value');
  await expect.soft(page.getByText('0 · 1',{exact:true})).toBeVisible();
  expect.soft(incomplete).toEqual([]);
  await button('Next members').click();
  await expect(button('Previous members')).toBeEnabled();
  await expect(groupBy).toHaveText('Attribute');
  await expect(field('Group field')).toHaveValue('attributes.value');
  for(const value of values)await expect(page.getByText(JSON.stringify(value)+' · 1',{exact:true})).toBeVisible();
  await group('Cohort');
  await page.getByText('Compare cohorts',{exact:true}).click();
  await button('Example').click();
  await expect(page.getByText('Example · 1',{exact:true})).toBeVisible();
  await button('Previous members').click();
  await expect(button('Next members')).toBeEnabled();
  await expect(groupBy).toHaveText('Cohort');
  await expect(page.getByText('Example · 1',{exact:true})).toBeVisible();
  await field('Tag').fill('');
  await expect(button('Save cohort')).toBeDisabled();
  await field('Tag').fill('first');
  await expect(page.getByText('Universe · 1',{exact:true})).toBeVisible();
  await expect(page.getByText('Example · 1',{exact:true})).toBeVisible();
});
