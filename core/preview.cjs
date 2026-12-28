const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { watch, existsSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { readProject, writeProject, snapshot } = require('./project.cjs');

const assets = new Map(['index.html','style.css','editor.css','vendor/force.min.js','folder.js',
  'lore.js','starters.js','world.js','board.js','preview.js','game.js','host.js','editor.js','sea.png'].map(name =>
  ['/studio/' + name, 'prototype/' + name]));
assets.set('/studio/', 'prototype/index.html');
assets.set('/brand/LORE.png', 'brand/LORE.png');
assets.set('/sketches/atlas.png', 'sketches/atlas.png');
const mime = { '.js':'text/javascript', '.html':'text/html', '.css':'text/css', '.png':'image/png' };

async function receive(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 20000000) throw Error('Request too large.');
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
    watcher = watch(root, { recursive:true, persistent:false }, (_, name) => {
      if (!name || (name.endsWith('.md') && /^(?:project\.md|categories[\\/]|quests[\\/])/.test(name))) mark();
    });
    watcher.on('error', mark);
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

async function preview(input, port = 0) {
  const {root} = await readProject(input);
  const token = randomBytes(32).toString('hex');
  const streams = new Set();
  // A scoped preview can run unbuilt. Never load the Home adapter on this origin.
  const files = new Map(assets);
  const editor = ['build/editor.js', 'build/editor.css'];
  if (editor.every(file=>existsSync(path.join(__dirname,'../prototype',file)))) {
    for (const file of editor) files.set('/studio/'+file, 'prototype/'+file);
  }
  const server = await serve(port, '127.0.0.1', files, async ({request,response,send,route,origin}) => {
    if (request.headers.authorization !== 'Bearer ' + token) return send(403, {error:'Open the preview link provided by LORE.'});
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
  });
  const unwatch = watchProject(root, () => {
    for (const client of streams) client.write('data: refresh\n\n');
  });
  return {
    root, url:server.origin + '/studio/#' + token,
    close() {
      unwatch();
      for (const stream of streams) stream.end();
      return server.close();
    }
  };
}
module.exports = {home, preview, watchProject};
