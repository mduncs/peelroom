'use strict';
const { use, shot } = require('./browser.cjs');
const {
  inspect,
  selection,
  click,
  rail,
  dock,
  ticks,
  fixture,
  selectFile,
  undo,
  project,
} = require('./interactions.cjs');
const assert = require('node:assert/strict');
async function pixels(p) {
  return p.evaluate(async () => {
    const P = window.Peel,
      verify = (v, msg) => {
        if (!v) throw Error(msg);
      };
    const inner = (x, y) => ({ x, y });
    const image = P.canvas(160, 120),
      g = image.getContext('2d');
    g.fillStyle = '#30588a';
    g.fillRect(0, 0, 160, 120);
    g.fillStyle = '#fc9b45';
    g.fillRect(20, 30, 45, 60);
    const inputs = { one: image.toDataURL() };
    const edit = new P.Editor(),
      apply = (op) => edit.execute(op, inputs);
    const picture = () => edit.renderer.output(edit.state, { area: 'frame' });
    const pixel = (x, y, c = picture()) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data);
    const rgb = ([r, g, b, a]) => [r, g, b, a].join('.');
    const base = await apply({ op: 'addImage', input: 'one' });
    // A real iPhone downsampled the same donor slightly differently after a
    // lift. Separate the lifetime of the small input from the model session.
    {
      const testInput = new P.Analysis(),
        calls = [],
        flat = P.solid(160, 120, 255).toDataURL(),
        seed = { op: 'segment', points: [{ x: 0.2, y: 0.35, sign: 1 }] };
      let draws = 0;
      const render = {
        pixels: () => {
          // Simulate a one-channel sampling difference. Never mutate the original.
          const next = P.surface(image);
          next.getContext('2d').fillStyle = 'rgb(' + ++draws + ', 0, 0)';
          next.getContext('2d').fillRect(0, 0, 2, 2);
          return next;
        },
      };
      testInput.features = { apple: { segment: true }, picker: 'pocket', segment: 'MobileSAM' };
      testInput.tools = null;
      testInput.native = {
        analyze: async ({ image, sourceId }) => {
          calls.push({ image, sourceId });
          return flat;
        },
        reset: async () => {},
      };
      await testInput.analyze(base, seed, render);
      testInput.reset({ keepPreview: true });
      await testInput.analyze({ ...base, x: 13 }, seed, render);
      verify(draws === 1 && calls[0].image === calls[1].image, 'repick uses the exact preview');
      verify(calls[0].sourceId !== calls[1].sourceId && !testInput.last.src, 'fresh model session, no canvas');
      testInput.reset({ keepPreview: true });
      const changed = { ...base, effects: { brightness: 10 } };
      await testInput.analyze(changed, seed, render);
      verify(draws === 2 && calls[2].image !== calls[1].image, 'changed pixels invalidate the preview');
      testInput.reset();
      verify(testInput.last === null, 'background and cancel release the preview');
      await testInput.analyze(changed, seed, render);
      verify(draws === 3, 'recreated after a hard reset');
    }
    const box = { x: 0.125, y: 0.25, w: 45 / 160, h: 0.5 };
    const before = picture().toDataURL();
    await apply({ op: 'mask', rect: box });
    const withMask = edit.project();
    await apply({ op: 'offsetMask', pixels: -2 });
    const inset = edit.assets.image(edit.state.mask.asset);
    verify(
      pixel(21, 45, inset)[0] === 0 && pixel(22, 45, inset)[0] === 255 && pixel(62, 87, inset)[0] === 255,
      'trim edge'
    );
    const trimID = edit.state.mask.asset;
    await apply({ op: 'refineMask', radius: 8 });
    const fitted = edit.assets.image(edit.state.mask.asset);
    verify(
      pixel(19, 45, fitted)[0] === 0 &&
        pixel(20, 45, fitted)[0] > 246 &&
        pixel(64, 45, fitted)[0] > 246 &&
        pixel(65, 45, fitted)[0] === 0,
      'fit edge to local photo colors'
    );
    await apply({ op: 'undo' });
    verify(edit.state.mask.asset === trimID, 'refined mask undo');
    const prior = edit.state.mask.asset;
    const tooFar = await apply({ op: 'offsetMask', pixels: -28 }).then(
      () => false,
      () => true
    );
    verify(tooFar && edit.state.mask.asset === prior, 'trim discarded a tiny mask');
    await apply({ op: 'offsetMask', pixels: 2 });
    const grown = edit.assets.image(edit.state.mask.asset);
    verify(grown.toDataURL() === edit.assets.url(withMask.scene.mask.asset), 'grow after trim');
    await apply({ op: 'undo' });
    await apply({ op: 'undo' });
    verify(edit.state.mask.asset === withMask.scene.mask.asset, 'edge undo');
    const softStrip = P.solid(12, 790);
    const pen = softStrip.getContext('2d');
    pen.fillStyle = '#878787';
    pen.fillRect(0, 383, 7, 20);
    const band = P.offsetMask(softStrip, -2);
    verify(
      pixel(0, 385, band)[0] === 135 &&
        pixel(0, 384, band)[0] === 0 &&
        pixel(4, 400, band)[0] === 135 &&
        pixel(5, 400, band)[0] === 0,
      'soft coverage, border or strip'
    );

    const flat = P.solid(12, 790, 255);
    const unchanged = P.refineMask(flat, softStrip);
    verify(unchanged.toDataURL() === softStrip.toDataURL(), 'ambiguous colors must not invent an edge');
    const line = P.solid(36, 412);
    line.getContext('2d').fillStyle = '#fff';
    line.getContext('2d').fillRect(0, 0, 18, 412);
    const snapped = P.refineMask(line, P.offsetMask(line, 2), 8);
    verify(line.toDataURL() === snapped.toDataURL(), 'no seam between analysis strips');
    const piece = await apply({ op: 'lift', mode: 'cut' });
    verify(piece.x === 42.5 && piece.y === 60 && piece.width === 45 && piece.height === 60, 'tight cut');
    verify(picture().toDataURL() === before, 'cut recomposition');
    await apply({ op: 'transform', x: 120 });
    verify(pixel(40, 50)[3] === 0, 'reversible hole');
    verify(rgb(pixel(124, 58)) === '252.155.69.255', 'moved pixels');
    await apply({ op: 'restore', id: base.id, what: 'alpha' });
    verify(rgb(pixel(40, 50)) === '252.155.69.255', 'restore donor');
    await edit.load(withMask);
    const moved = await apply({ op: 'lift', mode: 'moveHeal' });
    const layers = edit.state.layers;
    verify(
      layers.length === 3 && !layers[0].alpha && layers[1].repair && layers[2].id === moved.id,
      'move/heal stack'
    );
    const first = edit.analysis.trace.at(-1).method;
    await apply({ op: 'transform', x: 125 });
    verify(!edit.state.layers[1].repair.stale, 'moving the copy must not invalidate the donor');
    const healed = picture();
    verify(
      rgb(pixel(35, 50, healed)) !== '252.155.69.255' && rgb(pixel(7, 5, healed)) === '48.88.138.255',
      'healing containment'
    );
    await apply({ op: 'transform', id: base.id, x: 81 });
    verify(edit.state.layers[1].repair.stale, 'check stale patch');
    await apply({ op: 'undo' });
    await apply({ op: 'undo' });
    await apply({ op: 'undo' });
    verify(
      edit.state.layers.length === 1 && edit.state.mask && picture().toDataURL() === before,
      'move/heal atomic undo'
    );
    await apply({ op: 'clearMask' });
    await apply({ op: 'effects', values: { brightness: 9, contrast: -5, grayscale: 50, grain: 7 } });
    const adjusted = picture().toDataURL();
    await apply({ op: 'effects', values: { brightness: 9, contrast: -5, grayscale: 50, grain: 7 } });
    verify(adjusted === picture().toDataURL() && adjusted !== before, 'effects baked twice or no-op');
    const reopened = new P.Editor();
    await reopened.load(edit.project());
    verify(reopened.renderer.output(reopened.state).toDataURL() === adjusted, 'effects after reload');
    await apply({ op: 'transform', rotation: 32, flipX: true, flipY: true });
    const l = edit.active,
      q = { x: 0.25, y: 0.66 },
      at = P.world(l, q);
    await apply({ op: 'crop', rect: { x: 0.1, y: 0.1, w: 0.6, h: 0.65 } });
    const now = P.world(edit.active, q);
    verify(Math.hypot(at.x - now.x, at.y - now.y) < 1e-6, 'crop moved rotated content');
    const xy = P.source(edit.active, at);
    verify(Math.hypot(xy.x - q.x, xy.y - q.y) < 1e-6, 'inverse transform');
    const id = l.id;
    await apply({ op: 'replaceImage', id, input: 'one', fit: 'cover' });
    verify(
      edit.active.id === id && edit.active.flipX && edit.active.rotation === 32 && edit.active.alpha === null,
      'replace kept placement'
    );
    const original = edit.project();
    let failed = false;
    try {
      await edit.batch([
        { op: 'transform', x: 999 },
        { op: 'addImage', input: 'missing' },
      ]);
    } catch {
      failed = true;
    }
    verify(
      failed && JSON.stringify(original) === JSON.stringify(edit.project()),
      'failed batch published an edit'
    );
    const damaged = P.copy(original);
    damaged.assets = {};
    failed = false;
    try {
      await edit.load(damaged);
    } catch {
      failed = true;
    }
    verify(failed && edit.active.id === id, 'damaged file replaced document');
    const stale = await P.run({ project: original, expectedRevision: 0, steps: [{ op: 'delete', id }] });
    verify(!stale.ok && stale.error.includes('Revision'), 'stale revision');
    const typo = await P.run({
      project: original,
      steps: [{ op: 'transform', id, rotate: 37 }],
      outputs: [{ kind: 'project', key: 'a' }],
    });
    verify(
      !typo.ok && typo.step === 0 && !typo.outputs && typo.error.includes('rotate'),
      'typo was silently accepted'
    );
    // A deterministic paused provider proves cancellation independently of machine speed.
    let entered, release;
    const waiting = new Promise((ok) => (entered = ok));
    const ready = new Promise((ok) => (release = ok));
    edit.analysis.analyze = async () => {
      entered();
      await ready;
      return P.solid(160, 120, 255);
    };
    const delayed = apply({ op: 'foreground' });
    await waiting;
    edit.cancel();
    release();
    failed = false;
    try {
      await delayed;
    } catch {
      failed = true;
    }
    verify(failed && !edit.busy && edit.revision === original.revision, 'late result mutated the project');
    const gray = P.solid(30, 12),
      m = gray.getContext('2d');
    m.fillStyle = '#fff';
    m.fillRect(1, 1, 5, 6);
    m.fillRect(12, 2, 1, 2);
    m.fillStyle = '#454545';
    m.fillRect(6, 1, 2, 4);
    m.fillRect(22, 2, 4, 6);
    const clean = P.confidentIslands(gray);
    verify(
      pixel(6, 3, clean)[0] === 69 && pixel(12, 2, clean)[0] === 255 && pixel(23, 4, clean)[0] === 0,
      'thin edge or separate confident island lost'
    );
    // A single soft application should land halfway, not at 1/4 strength.
    const src = P.canvas(46, 46),
      gx = src.getContext('2d');
    gx.fillStyle = '#000';
    gx.fillRect(0, 0, 46, 46);
    gx.fillStyle = '#fff';
    gx.fillRect(23, 23, 1, 1);
    const soft = P.solid(46, 46),
      sx = soft.getContext('2d');
    sx.fillStyle = '#808080';
    sx.fillRect(23, 23, 1, 1);
    const mended = await PeelTools.repair(src, soft, { builtin: true, rawPatch: true });
    const result = P.extract(mended, soft, P.maskBox(soft));
    gx.drawImage(result, 23, 23);
    verify(Math.abs(pixel(23, 23, src)[0] - 127) <= 1, 'double-feathered patch');
    // Disconnected components with overlapping bounding boxes keep their own pixels.
    const ring = P.canvas(14, 14),
      rg = ring.getContext('2d');
    rg.fillRect(0, 0, 14, 14);
    rg.clearRect(1, 1, 12, 12);
    rg.fillRect(6, 6, 2, 2);
    const parts = P.components(ring, P.full);
    verify(
      parts.length === 2 && pixel(6, 6, parts[0].image)[3] === 0 && parts[1].image.width === 2,
      'nested islands'
    );
    const rect = { x: 0.3, y: 0.3, w: 0.25, h: 0.25 };
    const signed = await PeelTools.segment(
      image,
      [
        { x: 0.2, y: 0.5, sign: 1 },
        { x: 0.8, y: 0.2, sign: -1 },
      ],
      null,
      { builtin: true }
    );
    verify(pixel(32, 60, signed)[0] > 128 && pixel(128, 24, signed)[0] < 128, 'signed picks');
    const boxed = await PeelTools.segment(image, [], { x: 0.08, y: 0.15, w: 0.4, h: 0.7 }, { builtin: true });
    verify(pixel(32, 60, boxed)[0] > 128 && pixel(128, 24, boxed)[0] < 128, 'box pick');
    const auto = await PeelTools.foreground(image, { builtin: true });
    verify(pixel(32, 60, auto)[0] > 128 && pixel(128, 24, auto)[0] < 128, 'foreground');
    // A proxy is a preview, not a smaller source. Compare the optimized
    // small copy window with full materialization across a file round trip.
    const big = new P.Editor();
    const wide = P.solid(1920, 480, 255);
    const largeLayer = await big.execute({ op: 'addImage', input: 'w' }, { w: wide.toDataURL() });
    const proxy = P.solid(1536, 384),
      pg = proxy.getContext('2d');
    pg.fillStyle = 'white';
    pg.beginPath();
    pg.arc(555.7, 180.45, 77.68, 0, Math.PI * 2);
    pg.fill();
    big.analysis.analyze = async () => proxy;
    await big.execute({ op: 'segment', points: [{ x: 0.36, y: 0.5, sign: 1 }] });
    await big.execute({ op: 'crop', rect: { x: 0.32, y: 0.12, w: 0.38, h: 0.73 } });
    const layered = big.project();
    verify(layered.scene.mask.proxy, 'machine preview not compact');
    const exported = await P.run({
      project: layered,
      outputs: [{ key: 'mask', kind: 'mask', id: largeLayer.id }],
    });
    verify(exported.ok, 'proxy mask export failed');
    const white = await P.decode(exported.outputs.mask);
    verify(white.width === 1920 && white.height === 480, 'exported a small mask');
    const copy = await big.execute({ op: 'lift', mode: 'copy' });
    const copyURL = big.assets.url(copy.asset);
    await big.load(layered);
    const cut = await big.execute({ op: 'lift', mode: 'cut' });
    verify(
      copyURL === big.assets.url(cut.asset) && cut.x === copy.x && cut.width === copy.width,
      'ROI copy and full cut disagree'
    );
    await big.execute({ op: 'undo' });
    await big.execute({ op: 'mask', points: [{ x: 0.5, y: 0.25 }], radius: 5, mode: 'add' });
    verify(
      !big.state.mask.proxy && big.assets.image(big.state.mask.asset).width === 1920,
      'manual brush lost resolution'
    );
    return { heal: first, ok: true };
  });
}
async function templates(p, engine) {
  await rail(p, 'shelf');
  await click(p, 'choice:filter:layouts');
  await click(p, 'layout:pair');
  await p.waitForFunction(() => peelroom.inspect().layers.length === 3);
  const original = await selection(p);
  await selectFile(p, await fixture(p, 'targets'), 'replaceImage');
  await p.waitForFunction(() => peelroom.inspect().layers[1].type === 'image');
  const replaced = await selection(p);
  assert.equal(replaced.id, original.id);
  assert.equal(replaced.height, 504);
  assert.equal(replaced.y, 270);
  assert.ok(replaced.crop.h < 1);
  await click(p, 'fileMenu');
  await click(p, 'saveTemplate');
  await p.waitForFunction(() =>
    document.querySelector('[data-role=toast]').textContent.startsWith('Saved a reusable')
  );
  await undo(p);
  assert.equal((await inspect(p)).layers[1].type, 'shape');
  await rail(p, 'shelf');
  await click(p, 'choice:filter:layouts');
  await p.locator('[name=query]').fill('two panels');
  await p.locator('[data-action$=":template"]').first().click();
  await p.waitForFunction(() => peelroom.inspect().layers[1].type === 'image');
  const restored = await project(p);
  assert.equal(restored.title, 'Two panels');
  assert.equal(restored.layers[1].id, original.id);
  assert.equal((await p.evaluate(() => peelroom.project().undo)).length, 0);
  console.log('  template slots, cover replacement, layout saved as independent copy');
}
use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
  const p = await visit();
  try {
    if (process.argv[3] !== 'templates') {
      const r = await pixels(p);
      console.log(
        '  pixels, separate ' +
          r.heal +
          ' patch, alpha, transform, rollback, stale result, brush, nested islands, point/box/foreground, proxy copy=cut'
      );
    }
    if (process.argv[3] !== 'pixels') await templates(p, engine);
  } catch (err) {
    await shot(p, engine + '-engine-error');
    throw err;
  }
}).catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
