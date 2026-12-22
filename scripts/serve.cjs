#!/usr/bin/env node
'use strict';
const { createServer } = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = fs.realpathSync(path.join(__dirname, '../web'));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
async function serve(port = 0) {
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405);
        res.end();
        return;
      }
      const name =
        decodeURIComponent(new URL(req.url, 'http://localhost/').pathname).slice(1) || 'index.html';
      if (name.split(/[\\/]/).some((v) => !v || v.startsWith('.'))) throw Error();
      const p = await fs.promises.realpath(path.join(root, name)),
        type = types[path.extname(p)];
      if (!p.startsWith(root + path.sep) || !type) throw Error();
      const stat = await fs.promises.stat(p);
      if (!stat.isFile()) throw Error();
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size });
      if (req.method === 'HEAD') res.end();
      else
        fs.createReadStream(p)
          .on('error', () => res.destroy())
          .pipe(res);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  return {
    server,
    url,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
if (require.main === module) {
  process.title = 'Peelroom Local Editor';
  serve(Number(process.argv[2] || 4789))
    .then(({ url }) => console.log('Peelroom · ' + url + ' · Ctrl-C to stop.'))
    .catch((e) => {
      console.error(
        e.code === 'EADDRINUSE'
          ? 'Port in use. Pass a different port, e.g. node scripts/serve.cjs 4790'
          : e.message
      );
      process.exitCode = 1;
    });
}
module.exports = { serve };
