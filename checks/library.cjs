'use strict';
const { use, shot } = require('./browser.cjs');
const assert = require('node:assert/strict');
const { fixture, selectFile, click, project, rail, undo, saved } = require('./interactions.cjs');
const fs = require('node:fs');
const path = require('node:path');
const local = process.env.PEELROOM_TEST_PNGS;
use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
  const p = await visit({ mobile: true, width: 375, height: 812 });
  const names = p.locator('[data-role=shelfGrid] [data-action^="loadShelf:"]');
  const allStars = p.locator('[data-role=shelfGrid] [data-action^="starShelf:"]');
  try {
    const [a, b] = await Promise.all([fixture(p), fixture(p, 'targets')]);
    const files = local
      ? fs
          .readdirSync(local)
          .filter((n) => n.endsWith('.png'))
          .sort()
          .map((n, i) => ({
            name: 'Sticker ' + (i + 1) + '.png',
            mimeType: 'image/png',
            buffer: fs.readFileSync(path.join(local, n)),
          }))
      : [
          { ...a, name: 'Sticker 1.png' },
          { ...b, name: 'Sticker 2.png' },
        ];
    assert.ok(files.length >= 2);
    const before = await project(p);
    await rail(p, 'shelf');
    await selectFile(p, [files[0], { ...b, buffer: Buffer.from('bad') }], 'addPieces');
    await p.waitForFunction(() => /decode|PNG/.test(document.querySelector('[data-role=toast]').textContent));
    await click(p, 'choice:filter:cutouts');
    assert.equal(await names.count(), 0);
    await selectFile(p, files, 'addPieces');
    await p.waitForFunction((n) => document.querySelectorAll('.shelfItem').length === n, files.length);
    assert.deepEqual(await project(p), before);
    if (!local) await shot(p, engine + '-library');
    await p.locator('[name=query]').fill('Sticker 1');
    assert.equal(await names.count(), 1);
    await allStars.first().tap();
    await p.waitForSelector('.starItem[aria-pressed=true]');
    await click(p, 'close');
    await p.reload();
    await p.waitForFunction(() => window.peelroom?.inspect);
    await rail(p, 'shelf');
    await click(p, 'choice:filter:favorites');
    await names.first().waitFor();
    assert.equal(await names.count(), 1);
    await names.first().tap();
    await p.waitForFunction(() => peelroom.inspect().layers.length === 8);
    assert.equal((await project(p)).layers.at(-1).name, 'Sticker 1');
    await undo(p);
    assert.equal((await project(p)).layers.length, 7);
    await saved(p);
    console.log(
      '  library: rejected mixed bad batch; ' +
        files.length +
        ' PNGs imported, searched, starred, reloaded, placed, undone'
    );
  } catch (err) {
    if (!local) await shot(p, engine + '-library-error');
    throw err;
  }
}).catch((e) => {
  console.error(e.stack.slice(0, 420));
  process.exitCode = 1;
});
