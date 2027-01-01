const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { watchTree } = require('./watch-tree.cjs');
const { readProject, writeProject, snapshot } = require('./project.cjs');

const assets = new Map(['index.html','style.css','editor.css','vendor/force.min.js','folder.js',
  'lore.js','starters.js','world.js','board.js','preview.js','game.js','host.js','editor.js','sea.png'].map(name =>
  ['/studio/' + name, 'prototype/' + name]));
assets.set('/studio/', 'prototype/index.html');
assets.set('/brand/LORE.png', 'brand/LORE.png');
assets.set('/sketches/atlas.png', 'sketches/atlas.png');
const mime = { '.js':'text/javascript', '.html':'text/html', '.css':'text/css', '.png':'image/png', '.webp':'image/webp' };

async function receive(request, limit = 20000000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw Error('Request too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Events only invalidate the view. Readers always fetch a complete validated snapshot.
function watchProject(root, notify) {
  let pending, watcher;
  const mark = () => {
    clearTimeout(pending);
    pending = setTimeout(notify, 200);
  };
  try {
    watcher = watchTree(root, name => {
      if (!name || (name.endsWith('.md') && /^(?:project\.md|categories[\\/]|quests[\\/]|images[\\/])/.test(name))) mark();
    });
    watcher.onError(mark);
  } catch { /* Some network volumes only support the periodic check. */ }
  const periodic = setInterval(mark, 15000);
  periodic.unref();
  return () => { watcher?.close(); clearTimeout(pending); clearInterval(periodic); };
}

// Home has its own origin and an explicit asset map. It never receives a disk root.
const homeAssets = new Map();
for (const [url, file] of assets) {
  if (url !== '/studio/index.html') homeAssets.set(url.replace('/studio/', '/home/'), file);
}
for (const name of ['home.js','home.css']) homeAssets.set('/home/build/'+name, 'prototype/build/'+name);

async function serve(port, hostname, files, api) {
  let origin;
  const server = createServer(async (request, response) => {
    const send = (status, data) => {
      response.writeHead(status, { 'Content-Type':'application/json; charset=utf-8' });
      response.end(JSON.stringify(data));
    };
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; form-action 'none'");
    if ('http://' + request.headers.host !== origin ||
        (request.headers.origin && request.headers.origin !== origin)) return send(403, {});
    try {
      const route = request.url.split('?')[0];
      if (request.method === 'GET' && files.has(route)) {
        const file = files.get(route);
        let bytes = await readFile(path.join(__dirname, '..', file));
        if (file === 'prototype/index.html') {
          const entry = api ? 'editor' : 'home';
          if (files.has('/studio/build/editor.js') || !api) {
            bytes = bytes.toString()
              .replace('<!-- Home styles -->','<link rel="stylesheet" href="build/'+entry+'.css">')
              .replace('<!-- Home script -->','<script src="build/'+entry+'.js"></script>');
          }
        }
        // The name of a built file carries its content, so a browser never has to ask again.
        if (file.startsWith('dist/studio/assets/')) response.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
        response.writeHead(200, { 'Content-Type':mime[path.extname(file)] });
        return response.end(bytes);
      }
      if (!api) return send(404, {});
      await api({request,response,send,route,origin});
    } catch (error) {
      if (!response.headersSent) send(409, {error:api ? error.message : 'Launcher asset missing. Run npm run home:build.'});
    }
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  origin = 'http://' + hostname + ':' + server.address().port;
  return {
    origin,
    close() {
      server.closeAllConnections();
      return new Promise(resolve => server.close(resolve));
    }
  };
}

async function home(port = 4242) {
  // A preview on the same port at a later date still uses 127.0.0.1, never localhost.
  const server = await serve(port, 'localhost', homeAssets);
  return {url:server.origin+'/home/', close:server.close};
}

function v2api(session, streams) {
  const { dispatch } = require('./session.cjs');
  let receiving = 0;
  return async ({ request, response, send, route, origin }) => {
    if (request.url !== route) return send(403, { error: 'ACCESS_DENIED' });
    if (route === '/api/v2/events' && request.method === 'GET') {
      if (streams.size >= 16) return send(429, { error: 'BUSY' });
      let initial, off;
      // A dormant session may need to reopen the index. Count and release
      // the connection even if the caller leaves before the first event.
      const release = () => {
        streams.delete(response);
        off?.();
        off = undefined;
      };
      streams.add(response);
      response.once('close', release);
      try {
        const check = session.deliveryGuard();
        try {
          initial = await dispatch(session, 'query', { type: 'manifest' });
          if (response.destroyed || response.writableEnded) return release();
          off = session.subscribe(event => {
            if (!response.write('data: ' + JSON.stringify(event) + '\n\n')) response.end();
          });
        } finally {
          check();
        }
      } catch (error) {
        release();
        if (response.destroyed || response.writableEnded) return;
        if (error.code === 'ACCESS_DENIED') return send(403, { error: error.code });
        throw error;
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
      response.write('data: ' + JSON.stringify(initial) + '\n\n');
      return;
    }
    const match = /^\/api\/v2\/(query|preview|commit|cancel|review|decide|revert|action|asset)$/.exec(route);
    if (!match || request.method !== 'POST') return send(404, {});
    if (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json')
      return send(403, { error: 'ACCESS_DENIED' });
    const controller = new AbortController();
    response.on('close', () => controller.abort());
    let body;
    const limit = ({ preview: 16, asset: 12 }[match[1]] ?? 1) * 1024 * 1024;
    if (receiving + limit > 32 * 1024 * 1024) return send(429, { error: 'BUSY' });
    receiving += limit;
    try { body = await receive(request, limit); }
    catch { return send(400, { error: 'INVALID_QUERY' }); }
    finally { receiving -= limit; }
    try {
      const check = session.deliveryGuard();
      let result;
      try { result = await dispatch(session, match[1], body, controller.signal); }
      finally { check(); }
      send(200, result);
    } catch (error) {
      const status = { ACCESS_DENIED: 403, FORBIDDEN: 403, INVALID_QUERY: 400, NOT_FOUND: 404, BUSY: 429 }[error.code] || 409;
      send(status, { error: error.code });
    }
  };
}

// Only Vite outputs named by the local build are public. No directory fallback,
// project files, source maps, launcher bundles or Storybook on this origin.
function studioAssets() {
  const files = new Map();
  const manifest = path.join(__dirname, '../dist/studio/manifest.json');
  if (!existsSync(manifest)) return files; // The query API also runs headlessly.
  const build = JSON.parse(readFileSync(manifest, 'utf8'));
  for (const chunk of Object.values(build)) {
    for (const file of [chunk.file, ...chunk.css || [], ...chunk.assets || []]) {
      if (/^assets\/[a-zA-Z0-9_.-]+\.(?:css|js|png|webp)$/.test(file)) files.set('/studio/' + file, 'dist/studio/' + file);
    }
  }
  files.set('/studio/', 'dist/studio/index.html');
  files.set('/studio/index.html', 'dist/studio/index.html');
  return files;
}

async function preview(input, port = 0, profile, options) {
  const { identify, localSession } = require('./session.cjs');
  const info = await identify(input);
  const { root, version } = info;
  if (options?.expectedVersion !== undefined && version !== options.expectedVersion)
    throw Error('Reopen the folder to switch project formats.');
  if (version === 1) {
    if (profile !== undefined || options?.workspace?.length) throw Error('A scoped preview requires a v2 project.');
    await readProject(root);
  }
  const files = version === 2 ? studioAssets() : new Map(assets);
  const session = version === 2 && await localSession(info, profile, options);
  const token = randomBytes(32).toString('hex');
  const streams = new Set();
  // A scoped preview can run unbuilt. Never load the Home adapter on this origin.
  const editor = ['build/editor.js', 'build/editor.css'];
  if (!session && editor.every(file=>existsSync(path.join(__dirname,'../prototype',file)))) {
    for (const file of editor) files.set('/studio/'+file, 'prototype/'+file);
  }
  const handle = session && v2api(session, streams);
  let knowledge;
  const server = await serve(port, '127.0.0.1', files, async ({request,response,send,route,origin}) => {
    // Agent profiles have their own tokens and can only read knowledge.
    if (session && route === '/api/v2/knowledge') {
      return (knowledge ??= require('../mcp/v2.cjs').knowledgeApi(root, options)).handle(request, response, send);
    }
    if (request.headers.authorization !== 'Bearer ' + token) return send(403, {error:'Open the preview link provided by LORE.'});
    if (handle) {
      try { return await handle({request,response,send,route,origin}); }
      catch {
        if (!response.headersSent) send(409, { error: 'SESSION_FAILED' });
        return;
      }
    }
    if (route === '/api/project' && request.method === 'GET') return send(200, snapshot(await readProject(root)));
    if (route === '/api/project' && request.method === 'POST' &&
        request.headers['content-type'] === 'application/json' && request.headers.origin === origin) {
      return send(200, snapshot(await writeProject(root, await receive(request))));
    }
    if (route === '/api/events' && request.method === 'GET') {
      response.writeHead(200, { 'Content-Type':'text/event-stream', 'Connection':'keep-alive' });
      response.write(': connected\n\n');
      streams.add(response);
      response.on('close', () => streams.delete(response));
      return;
    }
    send(404, {});
  }).catch(async error => { if (session) await session.close(); throw error; });
  const unwatch = !session && watchProject(root, () => {
    for (const client of streams) client.write('data: refresh\n\n');
  });
  return {
    root, version, url:server.origin + '/studio/#' + token,
    async close() {
      if (unwatch) unwatch();
      for (const stream of streams) stream.end();
      await Promise.all([server.close(), session && session.close(), knowledge?.close()]);
    }
  };
}
module.exports = {home, preview, watchProject};
