// Run against the static Storybook output, including real native top-layer focus.
const { chromium, expect } = require('playwright/test');

async function check(browser,base,width) {
  const page = await browser.newPage({viewport:{width,height:840},reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{
    if (response.status()>=400) errors.push(response.status()+' '+response.url());
  });
  await page.route('**/*',route=>{
    const url = route.request().url();
    if (url.startsWith(base+'/') || url.startsWith('data:')) return route.continue();
    errors.push('External request to '+url);
    return route.abort();
  });
  const button = name=>page.getByRole('button',{name,exact:true});
  const key = value=>page.keyboard.press(value);
  const dialog = page.locator('dialog:modal');
  try {
    await page.goto(base+'/?path=/story/lore-kit--catalog');
    await page.frameLocator('#storybook-preview-iframe').getByRole('table').waitFor();
    await page.goto(base+'/iframe.html?id=lore-kit--catalog&viewMode=story');
    await expect(page.getByRole('table')).toBeVisible();
    const scroll = await page.evaluate(()=>{
      const root = document.documentElement;
      return {
        scrollable:root.scrollHeight>root.clientHeight,
        gutter:window.innerWidth-root.clientWidth,
        thumb:getComputedStyle(root,'::-webkit-scrollbar-thumb').borderRadius
      };
    });
    expect(scroll.scrollable).toBe(true);
    expect(scroll.gutter).toBeGreaterThan(0);
    expect(scroll.thumb).toBe('999px');

    await page.goto(base+'/iframe.html?id=lore-kit--initially-open&viewMode=story');
    const choose = button('Pick category');
    await choose.press('Enter');
    await expect(dialog.getByRole('searchbox',{name:'Search Category'})).toBeFocused();
    await page.keyboard.type('storage');
    await key('Enter');
    const picker = dialog.getByRole('combobox',{name:'Category'});
    await expect(picker).toBeFocused();
    await expect(picker).toHaveText('Storage');
    await key('Escape');
    await expect(choose).toBeFocused();

    const edit = button('Edit template');
    await edit.press('Enter');
    const command = dialog.getByRole('menuitem',{name:'Services'});
    await expect(command).toBeFocused();
    await key('ArrowRight');
    await expect(dialog.getByRole('menuitem',{name:'Orders API'})).toBeFocused();
    await key('Escape');
    await expect(command).toBeFocused();
    await key('Escape');
    await expect(dialog.getByRole('button',{name:'Use template'})).toBeFocused();
    await key('Escape');
    await expect(edit).toBeFocused();
    await expect(dialog).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log('Local Storybook, '+scroll.gutter+'px scrollbar and native modal focus passed at '+width+'px');
  } finally {
    await page.close();
  }
}

(async()=>{
  const { preview } = await import('vite');
  const server = await preview({configFile:false,build:{outDir:'dist/storybook'},
    preview:{host:'127.0.0.1',port:0,open:false}});
  let browser;
  try {
    const base = 'http://127.0.0.1:'+server.httpServer.address().port;
    const chrome = process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'};
    browser = await chromium.launch({...chrome,ignoreDefaultArgs:['--hide-scrollbars']});
    for (const width of [390,1024,1440]) await check(browser,base,width);
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
