'use strict';
const { use, shot } = require('./browser.cjs');
const { exportPoster } = require('./interactions.cjs');
const assert = require('node:assert/strict');
use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
  const p = await visit({ width: 1480, height: 900, entry: 'reuse.html', readyCheck: false });
  const button = p.locator('#transfer');
  try {
    await p.waitForSelector('#transfer:enabled');
    await shot(p, engine + '-two');
    const both = () =>
      p.evaluate(async () =>
        Promise.all([...document.querySelectorAll('peel-room')].map(async (x) => (await x.ready).inspect()))
      );
    const [a, b] = await both();
    assert.equal(a.layers.length, 7);
    assert.equal(b.layers.length, 5);
    await button.click();
    await p.waitForFunction(() => document.querySelector('#note').textContent.startsWith('Copied'));
    const [c, d] = await both();
    assert.deepEqual(c, a);
    assert.equal(d.layers.length, 6);
    const copy = d.layers.at(-1);
    assert.equal(copy.name, 'Vacation mode');
    assert.notEqual(copy.id, c.selection[0]);
    await shot(p, engine + '-transfer');
    await exportPoster(p);
    const result = await p.evaluate(async () => {
      const left = await document.querySelector('#source').ready,
        right = await document.querySelector('#poster').ready;
      const piece = left.selection();
      const doc = right.project();
      await right.edit({ op: 'transform', rotation: 22 });
      const inspect = right.inspect();
      inspect.layers[5].crop.x = 0.2;
      await right.menu('undo');
      const restored = JSON.stringify(right.project().scene) === JSON.stringify(doc.scene);
      await right.menu('undo');
      const before = right.inspect();
      await right.menu('redo');
      const again = right.project().scene.layers.length;
      const detached = document.querySelector('#poster');
      const holder = detached.parentNode;
      detached.remove();
      holder.appendChild(detached);
      const fresh = await detached.ready;
      return {
        left: left.inspect(),
        before,
        restored,
        again,
        assets: Object.keys(piece.assets).length,
        undo: piece.undo.length,
        fresh: fresh.inspect().layers.length,
        globals: !!window.Peel || !!window.peelroom,
      };
    });
    assert.deepEqual(result.left, a);
    assert.equal(result.before.layers.length, 5);
    assert.equal(result.restored, true);
    assert.equal(result.again, 6);
    assert.equal(result.assets, 1);
    assert.equal(result.undo, 0);
    assert.equal(result.fresh, 0);
    assert.equal(result.globals, false);
    console.log(
      '  two components; only selected asset transferred, poster saved; private state, undo/redo and reconnect verified'
    );
  } catch (err) {
    console.error(await p.locator('#note').innerText());
    await shot(p, engine + '-transfer-error');
    throw err;
  }
}).catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
