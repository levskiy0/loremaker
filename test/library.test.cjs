const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { projectsPage } = require('../studio/home/library.ts');
const { home, preview } = require('../core/preview.cjs');

test('Home serves only launcher assets, with no filesystem or project API', async t => {
  const app = await home(0);
  t.after(() => app.close());
  const { origin, port, hash } = new URL(app.url);
  assert.equal(hash, '');
  await assert.rejects(home(Number(port)), { code:'EADDRINUSE' });
  for (const route of [app.url, origin+'/home/editor.js', origin+'/brand/LORE.png']) {
    assert.equal((await fetch(route)).status, 200, route);
  }
  for (const route of ['/api/project', '/api/events', '/studio/', '/project.md', '/home/index.html',
    '/.git/config', '/home/../README.md', '/examples/approval/project.md', '/home/vendor/../lore.js.map']) {
    assert.equal((await fetch(origin+route)).status, 404, route);
  }
  assert.equal((await fetch(app.url, {method:'POST'})).status, 404);
  assert.equal((await fetch(app.url, {headers:{Origin:'https://example.org'}})).status, 403);
});

test('Authenticated single-project previews have no library or root switching routes', async t => {
  const app = await preview(path.resolve(__dirname, '../examples/approval'));
  t.after(() => app.close());
  const { origin, hash } = new URL(app.url);
  const headers = { Authorization:'Bearer '+hash.slice(1) };
  for (const route of ['/home/', '/home/build/home.js', '/studio/build/home.js', '/api/recents', '/api/open']) {
    assert.equal((await fetch(origin+route,{headers})).status, 404, route);
  }
  const response = await fetch(origin+'/api/project?root=../sea-of-glass', {headers});
  assert.match(new Map((await response.json()).files).get('project.md'), /Согласование закупки/);
});

test('The library keeps matching names independent, sorts recents and bounds every results page', () => {
  const items = Array.from({length:53}, (_,i) => ({
    id:String(i), name:i<2?'Полярная звезда':'Travel '+i, opened:i, starred:i===1
  }));
  const recent = projectsPage(items, 'Home', '', 0);
  assert.equal(recent.rows.length, 50);
  assert.equal(recent.rows[0].id, '52');
  assert.deepEqual(projectsPage(items, 'Home', '', 1).rows.map(row=>row.id), ['2','1','0']);
  assert.deepEqual(projectsPage(items, 'Search', '  ЗВЕЗДА ', 0).rows.map(row=>row.id), ['1','0']);
  assert.deepEqual(projectsPage(items, 'Starred', '', 0).rows.map(row=>row.id), ['1']);
  assert.equal(projectsPage(items, 'Browse', '', 0).rows[0].name, 'Travel 2');
});
