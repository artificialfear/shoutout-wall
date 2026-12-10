/* Local test server: serves the site and a fake Apps Script /exec backed by the real Code.gs.
   node tests/server.js [port]   then open http://localhost:8099/?api=http://localhost:8099/exec */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');

const root = path.join(__dirname, '..');
const port = Number(process.argv[2]) || 8099;
let env, key;
function reset() { env = makeEnv(); key = env.ctx.setup(); }
reset();

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const cors = { 'Access-Control-Allow-Origin': '*' };
  if (url.pathname === '/exec') {
    // NO_CORS=1 simulates a school Chromebook that blocks background fetches (no CORS header)
    const corsH = process.env.NO_CORS ? {} : cors;
    if (req.method === 'GET') {
      const out = env.ctx.doGet({ parameter: Object.fromEntries(url.searchParams) });
      res.writeHead(200, Object.assign({ 'Content-Type': out.getMimeType() }, corsH));
      return res.end(out.getContent());
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const parameter = (req.headers['content-type'] || '').includes('application/x-www-form-urlencoded') ? Object.fromEntries(new URLSearchParams(body)) : {};
      const out = env.ctx.doPost({ postData: { contents: body }, parameter }).getContent();
      res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, corsH));
      res.end(out);
    });
    return;
  }
  if (url.pathname === '/__key') { res.writeHead(200, cors); return res.end(key); }
  if (url.pathname === '/__reset') { reset(); res.writeHead(200, cors); return res.end(key); }
  let p = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (p.endsWith(path.sep)) p = path.join(p, 'index.html');
  else if (!path.extname(p) && fs.existsSync(p + '.html')) p = p + '.html'; // like GitHub Pages
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(port, () => console.log('test server on http://localhost:' + port));
