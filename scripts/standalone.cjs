#!/usr/bin/env node
'use strict';
// Build from the same HTML, script order and custom element as the full site.
// No fetch, service worker, dependency download or network fallback.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..', 'web');
const read = (name) => fs.readFileSync(path.resolve(root, name), 'utf8').replaceAll('\r\n', '\n');
const data = (name, type) =>
  'data:' + type + ';base64,' + fs.readFileSync(path.join(root, name)).toString('base64');
const img = (name) => data('assets/' + name + '.webp', 'image/webp');
const mark = data('assets/mark.svg', 'image/svg+xml');
const fonts = read('fonts.css').replace(/fonts\/[\w-]+\.woff2/g, (file) => data(file, 'font/woff2'));
const notices = [
  read('../LICENSE'),
  'Demo images: generated for Peelroom. Fonts: SIL Open Font License 1.1.',
  ...fs
    .readdirSync(path.join(root, 'fonts'))
    .sort()
    .filter((n) => n.endsWith('OFL.txt'))
    .map((n) => read('fonts/' + n)),
].join('\n\n');
const replace = (source, pattern, replacement) => {
  const value = source.replace(pattern, () => replacement);
  if (value === source) throw Error('Bundle template changed: ' + pattern);
  return value;
};
const hash = (js) => "'sha256-" + createHash('sha256').update(js).digest('base64') + "'";
const csp = (hashes, frames = false) =>
  "default-src 'none'; script-src " +
  hashes.join(' ') +
  "; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; " +
  (frames ? "frame-src 'self' about: blob:; " : '') +
  "connect-src 'none'; base-uri 'none'; form-action 'none'";
function shell(html, js, childHashes = []) {
  const policy = csp([hash(js), ...childHashes], !!childHashes.length);
  if (/<\/script/i.test(js)) throw Error('Unescaped script terminator');
  let doc = html.replaceAll('assets/mark.svg', mark);
  doc = replace(
    doc,
    /<meta http-equiv="Content-Security-Policy"[^>]*>/,
    '<meta http-equiv="Content-Security-Policy" content="' + policy + '">'
  );
  doc = replace(doc, /<link rel="stylesheet" href="fonts.css">/, '<style>' + fonts + '</style>');
  return replace(doc, '</body>', '<script>' + js + '</script>\n</body>');
}
function build(out) {
  fs.mkdirSync(out, { recursive: true });
  const save = (file, value) => {
    fs.writeFileSync(path.join(out, file), value);
    console.log(file, Buffer.byteLength(value), 'bytes');
  };
  const scripts = [
    '/*\n' +
      notices.replaceAll('*/', '* /') +
      '\n*/\nwindow.PeelExample=' +
      JSON.stringify({
        cat: img('cat'),
        valley: img('valley'),
        glasses: data('assets/glasses.png', 'image/png'),
      }) +
      ';',
  ];
  let html = read('index.html').replace(/<script defer src="([^"]+)"><\/script>/g, (_, name) => {
    scripts.push(read(name).replaceAll('assets/mark.svg', mark));
    return '';
  });
  const css = read('room.css').replaceAll('assets/cat.webp', img('cat'));
  html = replace(html, /<link rel="stylesheet" href="room.css">/, '<style>' + css + '</style>');
  const code = scripts.join('\n;\n');
  const app = shell(html, code);
  save('Peelroom.html', app);

  let el = read('peelroom.js');
  el = replace(
    el,
    /const packed\s*=\s*null;/,
    'const packed = ' + JSON.stringify(app).replaceAll('<', '\\u003c') + ';'
  );
  el = replace(el, /const entry\s*=\s*new URL\([^;]+;/, 'const entry = null;');
  el = replace(el, 'export class PeelRoom', 'class PeelRoom');
  const bundled = "(()=>{'use strict';\n" + el + '\n})();\n';
  save('peelroom-element.js', bundled);
  for (const [entry, name] of [
    ['reuse', 'Two projects.html'],
    ['lesson', 'Try a lift.html'],
  ]) {
    const demo = replace(read(entry + '.html'), '<script type="module" src="' + entry + '.js"></script>', '');
    const mount = replace(read(entry + '.js'), /import ["']\.\/peelroom\.js["'];/, '');
    save(name, shell(demo, bundled + '\n(async()=>{\n' + mount + '\n})();', [hash(code)]));
  }
}
if (require.main === module) build(path.resolve(process.argv[2] || path.join(root, '../dist')));
module.exports = { build };
