const {chromium,expect}=require('playwright/test');
const {home}=require('../../core/preview.cjs');
const {create}=require('../../prototype/starters.js');
const Lore=require('../../prototype/lore.js');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const assert=require('node:assert/strict');

function checkProject(){
  const model=create('Reference','architecture');
  const files=Lore.pack(model);
  assert.deepEqual(Lore.unpack(files),model);
  const methods=model.objects.filter(o=>o.group==='methods'&&o.parent==='booking');
  assert.equal(methods.length,4);
  for(const method of methods){
    assert.ok(model.links.some(l=>l.from===method.id));
    const props=Object.fromEntries(model.values.filter(v=>v.owner===method.id).map(v=>[v.key,v.value]));
    assert.ok(props.httpMethod && props.route.startsWith('/') && props.authorization);
    const responses=JSON.parse(props.responses);
    assert.ok(Object.keys(responses).some(code=>/^2/.test(code)));
    assert.ok(Object.keys(responses).some(code=>/^4/.test(code)));
    for(const [,param] of props.route.matchAll(/\{(\w+)\}/g)){
      assert.ok(JSON.parse(props.parameters).some(p=>p.in==='path'&&p.name===param&&p.required));
    }
  }
}
async function check(browser,url,width){
  const page=await browser.newPage({reducedMotion:'reduce',viewport:{width,height:980}});
  const errors=[];
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto(url+'?kit=api');
    const panel=page.locator('#drawer'), article=page.locator('#article');
    await expect(panel.getByRole('heading',{name:'Booking API'})).toBeVisible();
    await expect(panel.locator('.la-method')).toHaveCount(4);
    await panel.locator('.la-method').filter({hasText:'POST'}).click();
    await expect(panel).toContainText('Idempotency-Key');
    await expect(panel).toContainText('bookings:write');
    await expect(panel.locator('.la-response')).toContainText('bk_204');
    await button(panel,'409').click();
    await expect(panel.locator('.la-response')).toContainText('SEAT_TAKEN');
    await expect(panel.locator('.la-api')).toHaveCount(1);
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    await button(panel,'Open in Wiki').click();
    await expect(article.getByRole('table',{name:'Parameters'})).toContainText('seatId');
    expect(JSON.parse(await article.locator('.la-request pre').innerText())).toEqual({sailingId:'sl_82',seatId:'12A'});
    await button(article,'401').click();
    await expect(article.locator('.la-response')).toContainText('UNAUTHORIZED');
    await button(article,'201').click();
    await expect(article.locator('.la-response')).toContainText('Location');
    await button(article,'Booking API').click();
    await article.locator('.la-method').filter({hasText:'availability'}).click();
    await expect(article).toContainText('No request body');
    await expect(article).toContainText('query');
    await button(article,'Capacity service').click();
    await button(article,'Seat ledger').click();
    await button(article,'Booking API').click();
    await article.locator('.la-method').filter({hasText:'DELETE'}).click();
    await expect(article.locator('.la-response')).toContainText('No response body');
    expect(await article.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    await button(article,'Attributes and tags').click();
    const dialog=page.locator('#dialog');
    await dialog.getByRole('textbox',{name:'Route',exact:true}).fill('/v2/bookings/{bookingId}');
    await button(dialog,'Save').click();
    await expect(article).toContainText('/v2/bookings/{bookingId}');
    await button(article,'Booking API').click();
    await expect(article.locator('.la-method').last()).toContainText('/v2/bookings/{bookingId}');
    if(width>1000){
      await page.locator('#network').click();
      await button(page.locator('#viewport'),'Create booking').click();
      if(!await panel.isVisible())await page.locator('#details').click();
      await expect(panel.getByRole('heading',{name:'Create booking'})).toBeVisible();
      await button(panel,'Edit').click();
      const body='{"transaction":9007199254740993}';
      await dialog.getByRole('textbox',{name:'Request body'}).fill(body);
      await dialog.getByRole('textbox',{name:'Responses',exact:true}).fill('{"201":{"title":"Created","body":'+body+'}}');
      await dialog.getByRole('textbox',{name:'Parameters',exact:true}).fill('<invalid>');
      await button(dialog,'Save').click();
      await expect(panel.locator('.la-request pre')).toHaveText(body);
      await expect(panel.locator('.la-warning')).toBeVisible();
      await expect(panel.locator('.la-api pre').last()).toContainText(body);
    }
    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    expect(errors).toEqual([]);
    console.log('API overview, graph, contracts, Wiki links, editing and isolation passed at '+width);
  }finally{await page.close()}
}
(async()=>{
  checkProject();
  const app=await home(0);
  let browser;
  try{
    browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    for(const width of [1328,390])await check(browser,app.url,width);
  }finally{await browser?.close();await app.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
