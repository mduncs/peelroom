'use strict';
// Hold inference at a known boundary, not by guessing how fast a model runs.
// Pointer input, history, rendering, storage and the mask transaction are real.
const assert = require('node:assert/strict');
const { use, shot } = require('./browser.cjs');
const {
  project,
  inspect,
  click,
  dock,
  selectFile,
  fixture,
  ticks,
  undo,
  saved,
} = require('./interactions.cjs');
use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
  const p = await visit();
  try {
    await selectFile(p, await fixture(p, 'targets'));
    await p.waitForFunction(() => peelroom.inspect().layers.length === 1);
    await p.evaluate(() => {
      window.calls = [];
      Peel.Analysis.prototype.analyze = async function (layer, step) {
        this.hint('Picking locally…');
        window.calls.push(step.points.map((p) => p.sign));
        await new Promise((ok) => {
          window.resumePick = ok;
        });
        return Peel.solid(layer.sw, layer.sh, 255);
      };
    });
    await dock(p, 'select');
    await p.mouse.click(780, 469);
    await p.waitForFunction(() => window.calls.length === 1);
    await dock(p, 'sub:minus');
    await p.mouse.click(610, 414);
    await dock(p, 'sub:plus');
    await p.mouse.click(801, 490);
    await ticks(p);
    assert.equal((await project(p)).mask, null);
    assert.equal(await p.evaluate(() => window.calls.length), 1);
    await shot(p, engine + '-picking');
    await p.evaluate(() => window.resumePick());
    await p.waitForFunction(() => window.calls.length === 2);
    assert.deepEqual(await p.evaluate(() => window.calls), [[1], [1, -1, 1]]);
    await p.evaluate(() => window.resumePick());
    await p.waitForFunction(() => peelroom.project().scene.mask.points.length === 3);
    const rev = (await inspect(p)).revision;
    await p.mouse.click(754, 453);
    await p.waitForFunction(() => window.calls.length === 3);
    await p.mouse.click(755, 455);
    await click(p, 'stop');
    await p.evaluate(() => window.resumePick());
    await ticks(p);
    assert.equal(await p.evaluate(() => window.calls.length), 3);
    assert.equal((await inspect(p)).revision, rev);
    assert.equal((await project(p)).mask.points.length, 3);
    await dock(p, 'cancel');
    await saved(p);
    assert.equal((await project(p)).mask, null);
    assert.equal((await inspect(p)).revision, rev + 1);
    await undo(p);
    assert.equal((await project(p)).mask.points.length, 3);
    await dock(p, 'sub:box');
    const boxDrag = async (x) => {
      await p.mouse.move(103, 235);
      await p.mouse.down();
      await p.mouse.move(x, 520, { steps: 5 });
      await p.mouse.up();
      await ticks(p);
    };
    await boxDrag(120);
    assert.equal(await p.evaluate(() => window.calls.length), 3, 'Miss must not infer');
    await boxDrag(678);
    await p.waitForFunction(() => window.calls.length === 4);
    await p.evaluate(() => window.resumePick());
    await p.waitForFunction(() => peelroom.project().scene.mask?.box);
    const box = (await project(p)).mask.box;
    assert.equal(box.x, 0, 'Clamped left edge');
    assert.ok(box.w > 0.5 && box.w < 0.7);
    await undo(p);
    assert.equal((await project(p)).mask.points.length, 3);
    const host = await p.evaluate(async () => {
      const idle = () => document.querySelector('[data-role=busy]').hidden;
      const step = { op: 'segment', points: [{ x: 0.6, y: 0.5, sign: 1 }] };
      const task = peelroom.edit(step);
      const pending = !idle();
      await peelroom.edit(step).catch(() => {});
      const stillPending = !idle();
      window.resumePick();
      await task;
      const finished = idle();
      Peel.Analysis.prototype.analyze = async function () {
        this.hint('Picking locally…');
        throw Error('Test failure');
      };
      const failed = await peelroom.edit(step).then(
        () => false,
        (e) => e.message === 'Test failure'
      );
      return [pending, stillPending, finished, failed, idle()];
    });
    assert.deepEqual(host, [true, true, true, true, true]);
    console.log('  host progress through conflict, success and rejection');
    console.log('  box from outside, miss, clamped edge, undo to prior prompt');
    console.log('  rapid taps retained signed prompt; two previews, no stale commit; undo dismissed mask');
  } catch (err) {
    await shot(p, engine + '-rapid-error');
    throw err;
  }
}).catch((err) => {
  console.error(err.stack);
  process.exitCode = 1;
});
