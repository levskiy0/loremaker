const {chromium,expect}=require('playwright/test');
const {home,preview}=require('../../core/preview.cjs');
const {writeProject,readProject}=require('../../core/project.cjs');
const {mkdtemp,rm}=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {create}=require('../../prototype/starters.js');
const Lore=require('../../prototype/lore.js');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function replaceCode(scope,label,text) {
  const field=scope.getByRole('textbox',{name:label,exact:true});
  await expect(field).toHaveClass(/cm-content/);
  await field.focus();
  await field.press('ControlOrMeta+a');
  await scope.page().keyboard.insertText(text);
}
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
    await expect(article.locator('.la-response')).toContainText('SEAT_TAKEN');
    await expect(article.getByRole('table',{name:'Parameters'})).toContainText('seatId');
    expect(JSON.parse(await article.locator('.la-request pre').innerText())).toEqual({sailingId:'sl_82',seatId:'12A'});
    await button(article,'401').click();
    await expect(article.locator('.la-response')).toContainText('UNAUTHORIZED');
    await button(article,'201').click();
    await expect(article.locator('.la-response')).toContainText('Location');
    await article.getByText('Response schema',{exact:true}).click();
    await expect(article.locator('.la-schema pre')).toContainText('"bookingId"');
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
      await replaceCode(dialog,'Request body',body);
      await replaceCode(dialog,'Responses','{"201":{"title":"Created","body":'+body+'}}');
      await replaceCode(dialog,'Parameters','{"missing":');
      await expect(button(dialog,'Save')).toBeDisabled();
      await replaceCode(dialog,'Parameters','{"wrong":"shape"}');
      await button(dialog,'Save').click();
      await expect(panel.locator('.la-request pre')).toHaveText(body);
      await expect(panel.locator('.la-warning')).toBeVisible();
      await expect(panel.locator('.la-api pre').last()).toContainText(body);
    }
    expect(await page.evaluate(async()=>[await indexedDB.databases(),localStorage.length,sessionStorage.length])).toEqual([[],0,0]);
    await page.goto(url+'?kit=api#method-create-booking');
    await page.reload();
    await expect(article.locator('[data-method-id="create-booking"]')).toContainText('/bookings');
    await expect(button(article,'Edit')).toBeInViewport({ratio:1});
    await expect(page.locator('#toggleTree')).toBeInViewport({ratio:1});
    expect(await page.locator('#toggleTree').evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('#reading').getBoundingClientRect().top || window.innerWidth>739)).toBe(true);
    expect(errors).toEqual([]);
    console.log('API overview, graph, contracts, Wiki links, editing and isolation passed at '+width);
  }finally{await page.close()}
}
async function wikiOnDisk(browser){
  const root=await mkdtemp(path.join(os.tmpdir(),'lore-article-'));
  let app,page;
  try{
    const model=create('Live methods','architecture');
    await writeProject(root,{files:[...Lore.pack(model)]},true);
    app=await preview(root);
    page=await browser.newPage({reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    await page.goto(app.url);
    const article=page.locator('#article'), editor=page.locator('#wikiEditor');
    const edit=button(article,'Edit');
    await page.locator('#wikiMode').click();
    await article.locator('.la-method').filter({hasText:'POST'}).click();
    await edit.click();
    const dirty=page.locator('#projectButton.hasChanges');
    const tag=editor.locator('#entity-tags');
    await tag.fill('#pending');
    await expect(dirty).toHaveCount(1);
    await page.keyboard.press('Escape');
    await button(page.getByRole('dialog'),'Discard').click();
    await expect(dirty).toHaveCount(0);
    await expect(edit).toBeFocused();
    const save=async()=>{
      const saved=page.waitForResponse(r=>r.request().method()==='POST');
      await page.keyboard.press('Control+s');
      expect((await saved).status()).toBe(200);
      await expect(edit).toBeFocused();
      await expect(dirty).toHaveCount(0);
      return (await readProject(root)).model;
    };
    await edit.click();
    await tag.fill('#priority');
    const tagged=await save();
    assert.equal(tagged.objects.find(o=>o.id==='create-booking').tags,'priority');
    await edit.click();
    await button(editor,'Expand Request body').click();
    const wide=page.getByRole('dialog',{name:'Request body'});
    await replaceCode(wide,'Request body','{');
    await page.keyboard.press('Control+s');
    await expect(wide).toBeVisible();
    await expect(button(editor,'Save')).toBeDisabled();
    const body='{"ref":9007199254740993}';
    await replaceCode(wide,'Request body',body);
    const next=await save();
    assert.equal(next.values.find(v=>v.owner==='create-booking'&&v.key==='requestBody').value,body);
    await page.reload();
    await page.locator('#wikiMode').click();
    await article.locator('.la-method').filter({hasText:'POST'}).click();
    await expect(article.locator('.la-request pre')).toContainText('9007199254740993');
    console.log('Wiki keyboard saves persist tags and expanded JSON to Markdown, cancel clears the close guard');
  }finally{
    await page?.close();
    await app?.close();
    await rm(root,{recursive:true,force:true});
  }
}
async function editWiki(browser,url,width){
  const page=await browser.newPage({viewport:{width,height:870},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  try{
    await page.goto(url);
    await button(page,'Architecture').click();
    await page.getByLabel('Project name').fill('Live API');
    await button(page,'Create project').click();
    const article=page.locator('#article'), editor=page.locator('#wikiEditor');
    const open=async()=>{
      await page.locator('#wikiMode').click();
      await article.locator('.la-method').filter({hasText:'POST'}).click();
    };
    await open();
    await button(article,'Edit').click();
    await expect(editor.locator('.cm-editor')).toHaveCount(3);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(editor.getByRole('textbox',{name:'Name',exact:true})).toBeFocused();
    await editor.getByRole('textbox',{name:'Description'}).fill('Updated in the article.');
    await editor.getByRole('textbox',{name:'Route',exact:true}).fill('/v2/bookings');
    await replaceCode(editor,'Request body','{"seatId":');
    await expect(editor.getByRole('alert')).toContainText(/JSON/);
    await expect(button(editor,'Save')).toBeDisabled();
    await button(editor,'Expand Request body').click();
    const wide=page.getByRole('dialog',{name:'Request body'});
    await replaceCode(wide,'Request body','{"seatId":"7B","ref":9007199254740993}');
    await button(wide,'Format JSON').click();
    await expect(wide.locator('.cm-line').filter({hasText:'9007199254740993'})).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(wide).toBeHidden();
    await expect(button(editor,'Save')).toBeEnabled();
    await page.locator('#network').click();
    await button(page.getByRole('dialog'),'Cancel').click();
    await expect(editor.locator('.cm-editor')).toHaveCount(3);
    expect(await editor.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    await button(editor,'Save').click();
    await expect(article).toContainText('/v2/bookings');
    await expect(article).toContainText('Updated in the article.');
    await button(page,'Home').click();
    await page.reload();
    await button(page.getByRole('listitem'),'Live API').click();
    await open();
    await expect(article.locator('.la-request pre')).toContainText('7B');
    await expect(article.locator('.la-request pre')).toContainText('9007199254740993');
    await button(article,'Edit').click();
    await button(editor,'Cancel').click();
    await expect(article).toContainText('/v2/bookings');
    expect(errors).toEqual([]);
    console.log('Inline Wiki edits, CodeMirror, expand, validation, dirty navigation and reload passed at '+width);
  }finally{await page.close()}
}
(async()=>{
  checkProject();
  const app=await home(0);
  let browser;
  try{
    browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    await wikiOnDisk(browser);
    for(const width of [1328,390]){await editWiki(browser,app.url,width);await check(browser,app.url,width)}
  }finally{await browser?.close();await app.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
