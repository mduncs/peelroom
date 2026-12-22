'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { use, ready, shot } = require('./browser.cjs');
const { click, rail, inspect, download, dimensions, exportPoster } = require('./interactions.cjs');
const folder = path.resolve(process.env.PEELROOM_DIST || path.join(__dirname, '../dist'));
const file = (name) => pathToFileURL(path.join(folder, name)).href;
use(process.argv[2] || 'chromium', async ({ browser, engine }) => {
  // WebKit offline emulation rejects even file: navigations. Block HTTP(S) explicitly there.
  const ctx = await browser.newContext({
    offline: engine === 'chromium',
    viewport: { width: 1410, height: 860 },
    acceptDownloads: true,
  });
  await ctx.route(/^https?:/, (r) => r.abort());
  const p = await ctx.newPage(),
    failures = [],
    extra = [];
  p.setDefaultTimeout(7000);
  p.on('pageerror', (e) => {
    failures.push(e.message.slice(0, 160));
    console.error(e.message.slice(0, 160));
  });
  p.on('console', (m) => {
    if (m.type() === 'error' && /policy|refused|blocked|security/i.test(m.text())) {
      failures.push(m.text().slice(0, 160));
      console.error(m.text().slice(0, 160));
    }
  });
  p.on('request', (r) => {
    if (
      ![file('Peelroom.html'), file('Two projects.html'), file('Try a lift.html')].includes(r.url()) &&
      /^(?:https?|file):/.test(r.url())
    )
      extra.push(new URL(r.url()).protocol);
  });
  try {
    await p.goto(file('Peelroom.html'));
    await ready(p);
    assert.equal((await inspect(p)).layers.length, 7);
    assert.equal(await p.evaluate(async () => (await peelroom.features()).segment), 'Edge grow');
    await rail(p, 'caption');
    await p.locator('[name=text]').fill('NO WI-FI');
    await click(p, 'accept');
    const edit = await download(p, 'save');
    assert.equal(JSON.parse(edit.bytes.toString('utf8')).scene.layers.at(-1).text, 'NO WI-FI');
    await click(p, 'export');
    await click(p, 'choice:area:frame');
    const image = await download(p, 'accept');
    assert.deepEqual(dimensions(image.bytes), [1080, 1080]);
    await click(p, 'fileMenu');
    await click(p, 'practice');
    await p.waitForFunction(() => peelroom.inspect().layers.at(-1)?.activeMask);
    assert.equal((await inspect(p)).layers.length, 8);
    await p.goto(file('Try a lift.html'));
    await p.locator('#action:enabled').click();
    await p.waitForFunction(() => document.querySelector('#action').textContent === 'Preview');
    const lifted = await p.evaluate(async () => (await document.querySelector('peel-room').ready).inspect());
    assert.equal(lifted.layers.length, 9);
    assert.equal(lifted.layers.at(-1).x, 516);
    assert.equal(lifted.layers[7].masked, false);
    await p.goto(file('Two projects.html'));
    await p.locator('#transfer:enabled').click();
    await p.waitForFunction(() => document.querySelector('#note').textContent.startsWith('Copied'));
    assert.equal(
      await p.evaluate(async () => (await document.querySelector('#poster').ready).inspect().layers.length),
      6
    );
    await shot(p, engine + '-portable');
    await exportPoster(p);
    assert.deepEqual(failures, []);
    assert.deepEqual(extra, []);
    console.log(
      '  offline file: example, text, layered save, 1080×1080 PNG, lift lesson, two editors, selection transfer, nested export; no external loads'
    );
  } catch (err) {
    await shot(p, engine + '-portable-error');
    throw err;
  } finally {
    await ctx.close();
  }
}).catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
