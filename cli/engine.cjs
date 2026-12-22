'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

function application() {
  const binary = (file) => (file.endsWith('.app') ? path.join(file, 'Contents/MacOS/Peelroom') : file);
  if (process.env.PEELROOM_APP) return binary(path.resolve(process.env.PEELROOM_APP));
  if (process.platform === 'darwin') {
    return [path.join(os.homedir(), 'Applications'), '/Applications']
      .map((dir) => binary(path.join(dir, 'Peelroom.app')))
      .find((file) => fs.existsSync(file));
  }
}

function native(executable, request) {
  const input = JSON.stringify(request);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['--peelroom-stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
    const chunks = [];
    child.on('error', reject);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stdout.on('error', reject);
    child.stdin.on('error', (error) => {
      // An early failure may still have a better explanation on stdout.
      if (error.code !== 'EPIPE') reject(error);
    });
    child.on('close', (code, signal) => {
      let result;
      try {
        result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(Error('No valid JSON from the Mac app (exit ' + (signal || code) + ')'));
      }
      if (code !== 0 && result?.ok !== false) return reject(Error('Mac app failed: ' + (signal || code)));
      resolve(result);
    });
    child.stdin.end(input);
  });
}

function chromePath() {
  if (process.env.PEELROOM_CHROME) return path.resolve(process.env.PEELROOM_CHROME);
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  const paths = (process.env.PATH || '').split(path.delimiter).filter(path.isAbsolute);
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ...paths.flatMap((dir) => names.map((name) => path.join(dir, name))),
  ];
  return candidates.find((file) => fs.existsSync(file));
}

// A virtual HTTPS origin (including for provider workers). No HTTP server,
// shared browser profile, external fallback, or file:// access.
const origin = 'https://peelroom.invalid';
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const policy =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";

async function asset(root, route) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin || request.method() !== 'GET') return route.abort();
  try {
    const name = decodeURIComponent(url.pathname).slice(1);
    const type = mime[path.extname(name).toLowerCase()];
    if (!type || name.split(/[\\/]/).some((part) => !part || part.startsWith('.'))) return route.abort();
    const file = await fs.promises.realpath(path.join(root, name));
    if (!file.startsWith(root + path.sep) || !(await fs.promises.stat(file)).isFile()) return route.abort();
    return route.fulfill({ path: file, contentType: type, headers: { 'Content-Security-Policy': policy } });
  } catch {
    return route.fulfill({ status: 404, body: 'No local asset' });
  }
}

async function chromium(request) {
  let playwright;
  try {
    playwright = require('playwright-core');
  } catch {
    throw Error('Install the Mac app or run "npm ci --prefix cli" from the Peelroom directory.');
  }
  const executablePath = chromePath();
  if (!executablePath) throw Error('No Chrome or Chromium found. Set PEELROOM_CHROME to the executable.');
  const root = fs.realpathSync(path.join(__dirname, '..', 'web'));
  const browser = await playwright.chromium.launch({
    executablePath,
    headless: true,
    chromiumSandbox: true,
    args: [
      '--disable-features=MacAppCodeSignClone',
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
  try {
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: 'block',
      offline: true,
    });
    await context.route('**/*', (route) => asset(root, route));
    await context.routeWebSocket('**/*', (socket) => socket.close());
    const page = await context.newPage();
    await page.goto(origin + '/index.html?headless=1');
    return await page.evaluate(async (data) => {
      if (!window.peelroom?.run) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Peelroom did not become ready')), 30000);
          window.addEventListener(
            'peelroom:ready',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        });
      }
      return window.peelroom.run(data);
    }, request);
  } finally {
    await browser.close();
  }
}

async function execute(choice, request) {
  const app = application();
  if (choice === 'native' || (choice === 'auto' && app)) {
    if (!app) throw Error('No Mac app found. Set PEELROOM_APP to Peelroom.app or its executable.');
    return { backend: 'native', response: await native(app, request) };
  }
  return { backend: 'chromium', response: await chromium(request) };
}

module.exports = { execute };
