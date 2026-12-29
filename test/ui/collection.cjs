// Build first. Run on a temporary Home origin with an isolated Chrome profile.
const {chromium,expect} = require('playwright/test');
const {home} = require('../../core/preview.cjs');
const role = (scope,type,name)=>scope.getByRole(type,{name,exact:true});
const button = (scope,name)=>role(scope,'button',name);

async function check(browser,url) {
  const page = await browser.newPage({viewport:{width:1240,height:850},reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  const panel = role(page,'dialog','Table views');
  const click = name=>button(panel,name).click();
  const field = name=>role(panel,'textbox',name);
  const combo = name=>role(panel,'combobox',name);
  const wiki = page.locator('#article');
  const rows = panel.locator('tr[data-row]');
  async function choose(label,name) {
    await combo(label).click();
    await role(panel,'option',name).click();
  }
  async function action(id) {
    await page.locator('#projectButton').click();
    await page.locator('#'+id).click();
  }
  async function create(starter,title) {
    await button(page,starter).click();
    await page.getByLabel('Project name').fill(title);
    await button(page,'Create project').click();
    await expect(page.locator('#projectName')).toHaveText(title);
  }
  try {
    await page.goto(url);
    await create('Blank project','Roster');
    await action('tableViews');
    await expect(field('Category name')).toBeFocused();
    await field('Category name').fill('Employees');
    await click('Create category');
    await field('View name').fill('Team');
    await click('Columns');
    await click('Remove Description');
    await field('Header for Name').fill('Employee');
    for (const [name,type] of [['Years','Integer'],['Active','Checkbox'],['Lead','Reference']]) {
      await field('New attribute name').fill(name);
      await choose('New attribute type',type);
      await click('Create attribute');
      await expect(field('Header for '+name)).toHaveValue(name);
    }
    await field('New attribute name').fill('Years');
    await click('Create attribute');
    await expect(panel.getByRole('alert')).toContainText(/duplicate attribute/i);
    await field('New attribute name').fill('');
    await click('Move Active up');
    await click('Columns');
    await click('Paste rows');
    const paste = field('Pasted rows');
    const text = 'Years\tEmployee\tActive\tExtra\n5\tAda\tYes\t1\n2.5\tLin\tNo\t2';
    await paste.fill(text);
    await expect(role(panel,'checkbox','First row contains headers')).toBeChecked();
    await expect(combo('Map column 2')).toHaveText('Employee');
    await choose('Map column 4','Skip');
    await click('Add 2 rows');
    await expect(panel.getByRole('alert')).toContainText(/Row 3.*whole number/);
    await expect(button(panel,'Save')).toBeDisabled();
    await paste.fill(text.replace('2.5','2'));
    await choose('Map column 4','Skip');
    await click('Add 2 rows');
    await expect(rows).toHaveCount(2);
    await expect(role(panel,'checkbox','Active for Ada')).toBeChecked();
    await choose('Lead for Lin','Ada');
    await field('Years for Ada').fill('-');
    await click('Save');
    await expect(panel.getByRole('alert')).toContainText(/number/);
    await field('Years for Ada').press('Escape');
    await expect(field('Years for Ada')).toHaveValue('5');
    await click('Add row');
    const added = field('Employee for New entity');
    await expect(added).toBeFocused();
    await added.fill('Neal');
    await added.press('Enter');
    await click('Save as');
    await field('View name').fill('Directory');
    await click('Columns');
    await click('Remove Years');
    await click('Columns');
    await click('Save');
    await expect(panel).toBeHidden();
    await button(page,'Home').click();
    await page.reload();
    await button(page.getByRole('listitem'),'Roster').click();
    await action('tableViews');
    await expect(rows).toHaveCount(3);
    await expect(field('Years for Lin')).toHaveValue('2');
    await expect(combo('Lead for Lin')).toHaveText('Ada');
    await expect(panel.getByRole('columnheader')).toHaveText(['Employee','Active','Years','Lead']);
    await choose('Saved views','Directory');
    await expect(field('Years for Ada')).toHaveCount(0);
    await page.setViewportSize({width:390,height:844});
    await expect(button(panel,'Save')).toBeInViewport();
    expect(await panel.locator('.lc-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    await click('Paste rows');
    await paste.fill('Kai\n\nMira\n');
    await click('Add 2 rows');
    await expect(rows).toHaveCount(5);
    await click('Cancel');
    await action('tableViews');
    await expect(rows).toHaveCount(3);
    await click('New view');
    await expect(field('View name')).toBeFocused();
    await expect(combo('Category')).toHaveText('All categories');
    await click('Cancel');
    await action('tableViews');
    await click('Save and open Ada');
    await expect(role(wiki,'heading','Ada')).toBeVisible();
    await page.setViewportSize({width:1240,height:850});
    await button(wiki,'View as table').click();
    await choose('Category','Employees');
    await click('Link existing');
    await choose('Link existing entity','Lin');
    await click('Paste rows');
    await paste.fill('Paris\nAlex');
    await click('Add 2 rows');
    await click('Save');
    await button(wiki,'View as table').click();
    await expect(rows).toHaveCount(3);
    await click('Details for Lin');
    await panel.getByRole('button',{name:/Unlink Ada.*Lin/}).click();
    await expect(rows).toHaveCount(2);
    await click('Save');
    await action('undoCollection');
    await button(wiki,'View as table').click();
    await expect(rows).toHaveCount(3);
    await click('Delete view');
    await button(role(page,'dialog','Delete view?'),'Delete view').click();
    await click('Save');
    await action('tableViews');
    await expect(rows).toHaveCount(5);
    await click('Cancel');
    await button(page,'Home').click();

    await create('Architecture','API');
    await page.locator('#wikiMode').click();
    await button(wiki,'View as table').click();
    await choose('Source','Children');
    await choose('Category','API methods');
    await click('Columns');
    await choose('Add column','Parameters');
    await click('Columns');
    await expect(rows).toHaveCount(4);
    const json = field('Parameters for Check availability');
    const original = await json.inputValue();
    expect(original).toContain('\n');
    await json.fill(original.replace('Sailing','Cruise'));
    await click('Save');
    await button(wiki,'View as table').click();
    await expect(json).toHaveValue(original.replace('Sailing','Cruise'));
    await click('Cancel');
    expect(errors).toEqual([]);
    console.log('Table views, Excel mapping, atomic errors, references, mobile cancel, reload, Wiki links, undo and multiline text passed');
  } finally {await page.close()}
}
(async()=>{
  const app=await home(0);
  let browser;
  try {
    browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
    await check(browser,app.url);
  } finally {await browser?.close();await app.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
