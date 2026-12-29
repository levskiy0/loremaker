import {test,expect} from './session';
import {dirname,join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

async function seed(root:string){
  for(const item of [
    {kind:'type',id:'money',name:'Money',attributes:[{key:'amount',name:'Amount',type:'decimal'},{key:'currency',name:'Currency',type:'enum',options:['EUR','USD']}]},
    {kind:'category',id:'product',name:'Product',attributes:[
      {key:'purchase_price',name:'Purchase price',type:'money'},{key:'selling_price',name:'Selling price',type:'money'}]},
    {kind:'category',id:'book',name:'Book',parent:'product',attributes:[{key:'pages',name:'Pages',type:'integer'}]},
    {kind:'entity',id:'dune',category:'book',name:'Dune'}
  ]){
    const file=join(root,pathFor(item));
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,formatDoc({lore:2,...item,body:''}));
  }
}

test('Money reaches two attributes',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  await expect(page.getByRole('button',{name:'Dune',exact:true}).first()).toBeVisible();
  const before=await fixture.markdownFiles();
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const diagram=page.getByRole('region',{name:'Data model',exact:true});
  const money=diagram.getByRole('button',{name:'Data type Money'});
  await expect(money).toHaveCount(1);
  await expect(diagram.locator('svg .lg-line')).toHaveCount(3);
  // Two different fields leave the box at two different heights.
  const starts=await diagram.locator('svg .lg-line').evaluateAll(lines=>lines.map(line=>line.getAttribute('d')!.split(' C')[0]));
  expect(new Set(starts).size).toBe(3);
  await money.click();
  const side=page.getByRole('complementary',{name:'Data type Money'});
  await expect(side.getByRole('region',{name:'Used by'}).getByRole('listitem')).toHaveText(['ProductPurchase price','ProductSelling price']);
  await side.getByRole('button',{name:'Product'}).first().click();
  await page.getByRole('complementary',{name:'Category Product'}).getByRole('region',{name:'Extended by'}).getByRole('button',{name:'Book'}).click();
  const book=page.getByRole('complementary',{name:'Category Book'});
  await expect(book.getByText('from Product')).toHaveCount(2);
  await expect(book.getByRole('region',{name:'Fields'}).locator('dl>div')).toHaveCount(3);
  await book.getByRole('button',{name:'Show around it'}).click();
  await expect(page.getByRole('heading',{name:'Around Book'})).toBeVisible();
  // Reading the schema never touches the project.
  expect(await fixture.markdownFiles()).toEqual(before);
});

test('a definition opens for editing in place and the picture follows the change',async({fixture})=>{
  const {page,root}=fixture;
  await seed(root);
  await expect(page.getByRole('button',{name:'Dune',exact:true}).first()).toBeVisible();
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Data model',exact:true}).click();
  const diagram=page.getByRole('region',{name:'Data model',exact:true});
  await diagram.getByRole('button',{name:/^Category Book/}).click();
  await page.getByRole('complementary',{name:'Category Book'}).getByRole('button',{name:'Edit'}).click();
  const editor=page.getByRole('dialog');
  await editor.getByLabel('Category name').fill('Printed book');
  await editor.getByRole('button',{name:/^Review|^Save/}).last().click();
  await page.getByRole('button',{name:'Confirm changes'}).click();
  await expect(diagram.getByRole('button',{name:/^Category Printed book/})).toBeVisible();
  await page.getByRole('checkbox',{name:'Data types'}).click();
  await expect(diagram.getByRole('button',{name:'Data type Money'})).toHaveCount(0);
});
