// Independent source layers must be reachable on first import. The default
// output should not include a donor photograph outside the composition.
'use strict';
const assert = require('node:assert/strict');
const { use, shot } = require('./browser.cjs');
const {
  click,
  project,
  fixture,
  selectFile,
  undo,
  saved,
  download,
  dimensions,
  ticks,
} = require('./interactions.cjs');
use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
  for (const mobile of [false, true]) {
    const p = await visit(mobile ? { mobile, width: 390, height: 844 } : {});
    const tag = engine + '-sources' + (mobile ? '-phone' : '');
    try {
      const [a, b] = await Promise.all([fixture(p, 'targets'), fixture(p)]);
      const before = await project(p);
      await selectFile(p, [a, { ...b, buffer: Buffer.from('invalid') }]);
      await p.waitForFunction(() =>
        /decode|PNG/.test(document.querySelector('[data-role=toast]').textContent)
      );
      assert.deepEqual(await project(p), before);
      await selectFile(p, [a, b]);
      await p.waitForFunction(() => peelroom.inspect().layers.length === 2);
      const doc = await project(p);
      const [dest, donor] = doc.layers;
      assert.equal(doc.preferFrame, true);
      assert.equal(doc.selection[0], donor.id);
      assert(
        mobile
          ? donor.y - donor.height / 2 > dest.y + dest.height / 2
          : donor.x - donor.width / 2 > dest.x + dest.width / 2
      );
      await saved(p);
      await p.reload();
      await p.waitForFunction(() => window.peelroom?.inspect?.().layers.length === 2);
      await ticks(p);
      await shot(p, tag);
      await click(p, 'export');
      const initial = await download(p, 'accept');
      assert.deepEqual(dimensions(initial.bytes), [640, 480]);
      await p.evaluate(async (id) => {
        await peelroom.edit({ op: 'mask', id, rect: { x: 0, y: 0, w: 0.45, h: 1 } });
        await peelroom.edit({ op: 'lift', id, mode: 'copy', front: true });
        await peelroom.edit({ op: 'transform', x: 320, y: 220, width: 200 });
      }, donor.id);
      await click(p, 'export');
      const placed = await download(p, 'accept');
      assert.deepEqual(dimensions(placed.bytes), [640, 480]);
      assert(!placed.bytes.equals(initial.bytes));
      await undo(p);
      await undo(p);
      assert.equal((await project(p)).mask.id, donor.id);
      await undo(p);
      await undo(p);
      assert.equal((await project(p)).layers.length, 0);
      console.log(
        ' ',
        mobile ? 'Touch' : 'Desktop',
        '→ two sources, error atomicity, default framing, reload, transfer and undo'
      );
    } catch (err) {
      await shot(p, tag + '-error');
      throw err;
    } finally {
      await p.context().close();
    }
  }
}).catch((e) => {
  console.error(e.stack?.slice(0, 500));
  process.exitCode = 1;
});
