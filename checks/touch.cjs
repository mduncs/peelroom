'use strict';
const { use, shot } = require('./browser.cjs');
const { inspect, selection, ticks, btn, text, project, saved } = require('./interactions.cjs');
const assert = require('node:assert/strict');
async function run(engine, only) {
  await use(engine, async ({ visit }) => {
    const p = await visit({ mobile: true, width: 390, height: 844 });
    const tap = async (a, area = '') => {
      await btn(p, a, area).tap();
      await ticks(p);
    };
    const rail = (a) => tap(a, 'rail'),
      dock = (a) => tap(a, 'dock');
    const contact = async (x, y) => {
      await p.touchscreen.tap(x, y);
      await ticks(p);
    };
    const check = async () => assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
    try {
      await shot(p, engine + '-phone');
      await check();
      let touch, swipe;
      if (engine === 'chromium') {
        const session = await p.context().newCDPSession(p);
        touch = (type, pts = []) =>
          session.send('Input.dispatchTouchEvent', {
            type: 'touch' + type,
            touchPoints: pts.map(([x, y], id) => ({ x, y, id: id + 1, radiusX: 4, radiusY: 4, force: 0.55 })),
          });
        swipe = async (start, finish, hold = 0) => {
          await touch('Start', start);
          if (hold) await p.waitForTimeout(hold);
          for (let i = 1; i <= 8; i++)
            await touch(
              'Move',
              start.map((a, j) => a.map((v, k) => v + ((finish[j][k] - v) * i) / 8))
            );
          await touch('End');
          await ticks(p);
        };
      }
      if (touch && (!only || only.includes('move'))) {
        await swipe([[182, 484]], [[222, 455]]);
        const a = await selection(p);
        assert.equal(a.name, 'Vacation mode');
        assert.ok(a.x > 595);
        await shot(p, 'touch-selected');
        const z = await text(p, 'zoomText');
        await swipe(
          [
            [142, 462],
            [257, 463],
          ],
          [
            [87, 462],
            [315, 463],
          ]
        );
        assert.notEqual(await text(p, 'zoomText'), z);
        await swipe(
          [
            [90, 363],
            [205, 364],
          ],
          [
            [108, 407],
            [223, 408],
          ]
        );
        assert.equal((await inspect(p)).revision, 1);
        await tap('undo');
        assert.equal((await selection(p)).x, 494);
        await rail('draw');
        await swipe(
          [
            [180, 490],
            [250, 491],
          ],
          [
            [184, 420],
            [275, 445],
          ]
        );
        assert.equal((await project(p)).layers[2].strokes.length, 0);
        await dock('done');
        await tap('context', 'dock');
        await tap('fitSelection', 'pop');
        await rail('draw');
        await swipe([[137, 397]], [[182, 464]]);
        assert.equal((await project(p)).layers[2].strokes.length, 1);
        await dock('undo');
        assert.equal((await project(p)).layers[2].strokes.length, 0);
        await dock('done');
        await p.reload();
        await p.waitForFunction(() => window.peelroom?.inspect);
        await ticks(p);
        console.log(
          '  first-drag move, pinch and pan, undo after camera, two-finger draw interruption, stroke and undo'
        );
      }
      if (touch && (!only || only.includes('stack'))) {
        const first = (await inspect(p)).layers.at(-1).id;
        await swipe([[34, 89]], [[123, 89]], 430);
        assert.equal((await inspect(p)).layers[4].id, first, 'Hold and drag 7→5');
        await p.waitForTimeout(150);
        await tap('undo');
        await swipe([[8, 256]], [[82, 445]]);
        assert.ok((await inspect(p)).selection.length >= 2, 'A drag in blank space starts the marquee');
        await shot(p, 'touch-marquee');
        const group = await inspect(p);
        await swipe([[179, 471]], [[201, 472]]);
        const carried = await inspect(p);
        assert.deepEqual(carried.selection, group.selection);
        for (const member of carried.layers.filter((l) => carried.selection.includes(l.id)))
          assert.ok(member.x - group.layers.find((l) => l.id === member.id).x > 40, 'Drag the whole group');
        await tap('undo');
        assert.deepEqual((await inspect(p)).selection, group.selection);
        await touch('Start', [[92, 800]]);
        await p.waitForTimeout(740);
        await touch('End');
        await ticks(p);
        assert.ok(await p.locator('[data-role=panel]').isVisible());
        await shot(p, 'touch-help');
        await tap('close');
        assert.equal(await p.locator('[data-role=panel]').isVisible(), false);
        assert.equal(await p.locator('.peel').getAttribute('data-tool'), 'move');
        console.log('  hold reorder, marquee, hold help without activation');
      }
      if (!only || only.includes('panels')) {
        await contact(179, 471);
        assert.equal((await inspect(p)).selection.length, 1, 'Tap narrows to one member after a group drag');
        assert.equal((await selection(p)).name, 'Vacation mode');
        await dock('select');
        await dock('sub:paint');
        await contact(185, 465);
        await p.waitForFunction(() => peelroom.inspect().layers[2].activeMask);
        await shot(p, engine + '-phone-mask');
        if (touch) {
          const before = await project(p);
          await dock('sub:plus');
          await touch('Start', [[185, 465]]);
          await touch('Move', [[210, 455]]);
          await touch('Cancel');
          await ticks(p);
          assert.deepEqual(await project(p), before, 'Cancelled lift changed the subject');
          await swipe([[185, 465]], [[241, 430]]);
          await p.waitForFunction(() => peelroom.inspect().layers.length === 8);
          assert.equal((await selection(p)).name, 'Cutout');
          await tap('undo');
          assert.deepEqual(await project(p), before);
        }
        await dock('applyMask');
        await tap('copyPart', 'pop');
        await p.waitForFunction(() => peelroom.inspect().layers.length === 8);
        await tap('undo');
        await dock('cancel');
        await rail('caption');
        await p.locator('[name=text]').fill('GONE FISHING');
        await shot(p, engine + '-phone-caption');
        await check();
        await tap('accept');
        assert.equal((await selection(p)).text, 'GONE FISHING');
        await dock('editText');
        await p.locator('[name=text]').fill('NOT HERE');
        if (touch) {
          const rect = await p.locator('.panelHead').boundingBox();
          await swipe([[182, rect.y + 9]], [[185, rect.y + 113]]);
        } else await tap('close');
        assert.equal(await p.locator('[data-role=panel]').isVisible(), false);
        assert.equal((await selection(p)).text, 'GONE FISHING');
        await tap('export');
        await tap('choice:area:selection');
        await shot(p, engine + '-phone-export');
        assert.match(await text(p, 'exportSize'), /^\d+ × \d+ px$/);
        await tap('close');
        await check();
        await saved(p);
        console.log('  touch mask, copy, undo, caption, dismiss without edits, export');
      }
    } catch (err) {
      console.error(
        'tool',
        await p.locator('.peel').getAttribute('data-tool'),
        'toast',
        await text(p, 'toast')
      );
      await shot(p, engine + '-phone-error');
      throw err;
    } finally {
      await p.context().close();
    }
  });
}
run(process.argv[2] || 'chromium', process.argv[3]).catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
