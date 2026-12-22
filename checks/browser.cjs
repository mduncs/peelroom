'use strict';
const { serve } = require('../scripts/serve.cjs');
const assert = require('node:assert/strict');
const pw = require('../cli/node_modules/playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const out = process.env.PEELROOM_QA || path.join(__dirname, '..', '.scratch.noindex', 'qa');
fs.mkdirSync(out, { recursive: true });
const shot = async (p, name) => {
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await p.screenshot({ path: path.join(out, name + '.png'), scale: 'css', animations: 'disabled' });
};
const ready = async (p) => {
  await p.waitForFunction(() => window.peelroom?.inspect, undefined, { timeout: 12000 });
  await p.evaluate(() => document.fonts.ready);
};
async function use(engine, task) {
  const site = await serve(),
    errors = [],
    externals = [];
  let browser;
  try {
    browser = await pw[engine].launch(
      engine === 'chromium'
        ? {
            headless: true,
            channel: process.env.PEELROOM_CHROME ? undefined : 'chrome',
            executablePath: process.env.PEELROOM_CHROME,
            args: [
              '--disable-features=MacAppCodeSignClone',
              '--mute-audio',
              '--disable-background-networking',
            ],
          }
        : { headless: true }
    );
    async function visit({ width = 1360, height = 860, mobile = false, entry = '', readyCheck = true } = {}) {
      const ctx = await browser.newContext({
        ...(mobile ? pw.devices['iPhone 13'] : {}),
        acceptDownloads: true,
        viewport: { width, height },
        deviceScaleFactor: mobile ? 2 : 1,
        serviceWorkers: 'block',
      });
      await ctx.route('**/*', (r) => {
        const url = r.request().url();
        if (url.startsWith(site.url) || url.startsWith('data:') || url.startsWith('blob:'))
          return r.continue();
        externals.push(new URL(url).origin);
        return r.abort();
      });
      const p = await ctx.newPage();
      p.setDefaultTimeout(5000);
      p.on('pageerror', (e) => {
        errors.push(e.message);
        console.error(e.stack?.slice(0, 600));
      });
      await p.goto(site.url + entry);
      if (readyCheck) await ready(p);
      return p;
    }
    await task({ visit, site, browser, engine, errors });
    assert.deepEqual(errors, []);
    assert.deepEqual(externals, []);
  } finally {
    if (browser) await browser.close();
    site.close();
  }
}
module.exports = { use, shot, ready, pw, out };
if (require.main === module) {
  use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
    for (const [name, width, height, mobile] of [
      ['desktop', 1360, 860, false],
      ['phone', 390, 844, true],
    ]) {
      const p = await visit({ width, height, mobile });
      const a = await p.evaluate(() => peelroom.inspect());
      console.log(
        name,
        a.layers.map((l) => l.name),
        await p.locator('[data-role=toast]').innerText()
      );
      await shot(p, engine + '-' + name);
      await p.context().close();
    }
  }).catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
}
