'use strict';
const { use, shot } = require('./browser.cjs');
const { rail, dock, ticks, drag, project, undo } = require('./interactions.cjs');
const assert = require('node:assert/strict');
use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
  const p = await visit();
  try {
    await p.evaluate(async () => {
      const r = await peelroom.run({
        steps: [
          { op: 'frame', x: 0, y: 0, width: 360, height: 210 },
          {
            op: 'shape',
            shape: 'rect',
            fill: '#548290',
            width: 180,
            height: 210,
            x: 90,
            y: 105,
            ref: 'left',
            locked: true,
          },
          {
            op: 'shape',
            shape: 'rect',
            fill: '#dec04e',
            width: 180,
            height: 210,
            x: 270,
            y: 105,
            ref: 'right',
          },
          { op: 'select', ids: ['left', 'right'] },
        ],
        outputs: [{ kind: 'project', key: 'p' }],
      });
      if (!r.ok) throw new Error(r.error);
      await peelroom.open(r.outputs.p);
      window.original = Peel.rgba(peelroom.render()).data;
    });
    await rail(p, 'seam');
    await drag(p, [598, 260], [598, 614]);
    const marked = await project(p);
    assert.equal(marked.mask.space, 'stack');
    assert.equal(marked.mask.sources.length, 2);
    await shot(p, engine + '-across');
    await p.evaluate(async () => {
      const project = peelroom.project();
      window.coverage = Peel.rgba(
        Peel.surface(await Peel.decode(project.assets[project.scene.mask.asset]))
      ).data;
      await peelroom.open(project);
    });
    await ticks(p);
    assert.equal(await p.locator('.peel').getAttribute('data-tool'), 'seam');
    await dock(p, 'commitPatch');
    await p.waitForFunction(() => peelroom.inspect().layers.length === 3);
    const after = await project(p),
      patch = after.layers.at(-1);
    assert.equal(patch.name, 'Seam patch');
    assert.equal(patch.repair.inputs.length, 2);
    assert.deepEqual(after.layers.slice(0, 2), marked.layers);
    const widths = await p.evaluate(() => {
      const rows = [0, 0, 0],
        pixels = Peel.rgba(peelroom.render()).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (
          pixels[i] !== original[i] ||
          pixels[i + 1] !== original[i + 1] ||
          pixels[i + 2] !== original[i + 2] ||
          pixels[i + 3] !== original[i + 3]
        ) {
          rows[!coverage[i] ? 2 : (i / 4) % 360 < 180 ? 0 : 1]++;
        }
      }
      const k = 4 * (105 * 360 + 179);
      return [...rows, Math.abs(pixels[k] - pixels[k + 4]), Math.abs(original[k] - original[k + 4])];
    });
    assert.ok(widths[0] > 50 && widths[1] > 50);
    assert.equal(widths[2], 0);
    assert.ok(widths[3] < widths[4] / 2);
    await undo(p);
    assert.deepEqual(await project(p), marked);
    console.log(
      '  seam across adjoining layers; left/right/outside ' +
        widths.slice(0, 3).join('/') +
        '; center jump ' +
        widths[4] +
        ' → ' +
        widths[3] +
        ', reopened and undone'
    );
  } catch (e) {
    await shot(p, engine + '-seam-error');
    throw e;
  }
}).catch((e) => {
  console.error(e.stack.slice(0, 660));
  process.exitCode = 1;
});
