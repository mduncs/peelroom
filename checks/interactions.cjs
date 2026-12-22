'use strict';
// Exercise the controls users actually touch. No automation hooks into Room or Stage.
const { use, shot, ready, out } = require('./browser.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const inspect = (p) => p.evaluate(() => peelroom.inspect());
const selection = async (p) => {
  const s = await inspect(p);
  return s.layers.find((l) => s.selection.at(-1) === l.id);
};
const ticks = (p) =>
  p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const btn = (p, a, area = '') =>
  p.locator((area ? '[data-role="' + area + '"] ' : '') + '[data-action="' + a + '"]:visible').first();
const click = async (p, a, area = '') => {
  await btn(p, a, area).click();
  await ticks(p);
};
const dock = (p, a) => click(p, a, 'dock'),
  rail = (p, a) => click(p, a, 'rail');
const drag = async (p, a, b) => {
  await p.mouse.move(...a);
  await p.mouse.down();
  await p.mouse.move(...b, { steps: 8 });
  await p.mouse.up();
  await ticks(p);
};
const text = (p, where) => p.locator('[data-role=' + where + ']').innerText();
const key = async (p, key) => {
  await p.keyboard.press(key);
  await ticks(p);
};
const escape = (p) => key(p, 'Escape');
const undo = (p) => click(p, 'undo');
const revision = (p, rev) => p.waitForFunction((r) => peelroom.inspect().revision > r, rev);
const download = async (p, action) => {
  const [file] = await Promise.all([p.waitForEvent('download'), click(p, action)]);
  const bytes = fs.readFileSync(await file.path());
  return { bytes, name: file.suggestedFilename() };
};
const slide = async (p, name, value) => {
  const q = p.locator('[data-role=panel] input[name="' + name + '"]');
  await q.evaluate((el, s) => {
    el.value = s;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, '' + value);
  await ticks(p);
};
const dimensions = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];
// WebKit also checks the host page's frame-src when a child saves a blob.
async function exportPoster(page) {
  const poster = page.frameLocator('#poster iframe');
  const press = (name) =>
    poster
      .locator('[data-action="' + name + '"]:visible')
      .first()
      .click();
  await press('export');
  await press('choice:area:frame');
  const [file] = await Promise.all([page.waitForEvent('download'), press('accept')]);
  assert.deepEqual(dimensions(fs.readFileSync(await file.path())), [900, 1100]);
  assert.equal(
    await page.evaluate(async () => (await document.querySelector('#poster').ready).inspect().layers.length),
    6
  );
}
const saved = (p) =>
  p.waitForFunction(() => document.querySelector('[data-role=status]').textContent === 'Saved locally');
const project = (p) => p.evaluate(() => peelroom.project().scene);
async function fixture(p, type = 'islands') {
  const url = await p.evaluate((kind) => {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 480 }),
      g = c.getContext('2d');
    if (kind === 'islands') {
      g.fillStyle = '#0cf1d0';
      g.fillRect(25, 60, 225, 285);
      g.fillStyle = '#fe00bb';
      g.fillRect(330, 84, 260, 210);
    } else {
      g.fillStyle = '#2d5865';
      g.fillRect(0, 0, 640, 480);
      g.fillStyle = '#ffc236';
      g.fillRect(132, 125, 194, 186);
      g.fillStyle = '#ed3f4a';
      g.beginPath();
      g.arc(459, 268, 66, 0, Math.PI * 2);
      g.fill();
    }
    return c.toDataURL();
  }, type);
  return { name: type + '.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') };
}
async function selectFile(p, files, op = 'import') {
  const [file] = await Promise.all([p.waitForEvent('filechooser'), btn(p, op).click()]);
  await file.setFiles(files);
  await ticks(p);
}
async function compose(p, engine) {
  await shot(p, engine + '-desktop');
  const base = await inspect(p);
  assert.equal(base.layers.length, 7);
  const cat = base.layers[2];
  await drag(p, [570, 492], [617, 457]);
  let moved = await selection(p);
  assert.equal(moved.id, cat.id);
  assert.ok(moved.x - cat.x > 65 && moved.y < cat.y - 46);
  assert.equal((await inspect(p)).revision, 1);
  await p.mouse.wheel(-40, 74);
  await key(p, '+');
  await ticks(p);
  assert.equal((await inspect(p)).revision, 1);
  await undo(p);
  assert.equal((await selection(p)).x, cat.x);
  await key(p, '0');
  await ticks(p);
  await shot(p, engine + '-move');
  await drag(p, [804, 304], [742, 366]);
  const shrunk = await selection(p);
  assert.ok(shrunk.width < cat.width - 85 && Math.abs(shrunk.width - shrunk.height) < 0.01);
  assert.ok(Math.abs(shrunk.x - shrunk.width / 2 - (cat.x - cat.width / 2)) < 1);
  await undo(p);
  await drag(p, [804, 539], [755, 539]);
  const side = await selection(p);
  assert.ok(
    side.width < cat.width - 60 &&
      Math.abs(side.width - side.height) < 0.02 &&
      Math.abs(side.y - cat.y) < 0.001
  );
  await undo(p);
  await drag(p, [804, 539], [286, 539]);
  const crossed = await selection(p);
  assert.ok(
    crossed.flipX && !crossed.flipY && Math.abs(crossed.x + crossed.width / 2 - (cat.x - cat.width / 2)) < 1
  );
  await undo(p);
  await drag(p, [569, 274], [650, 295]);
  assert.ok((await selection(p)).rotation > 10);
  await undo(p);
  await dock(p, 'flipX');
  assert.equal((await selection(p)).flipX, true);
  await undo(p);
  await drag(p, [980, 303], [816, 360]);
  const two = await inspect(p);
  assert.equal(two.selection.length, 2);
  assert.ok(!two.selection.includes(base.layers[0].id));
  await dock(p, 'align');
  await click(p, 'alignTo:centerX');
  const aligned = (await inspect(p)).layers.filter((l) => two.selection.includes(l.id));
  assert.equal(aligned[0].x, aligned[1].x);
  await dock(p, 'merge');
  assert.equal((await inspect(p)).layers.length, 6);
  await undo(p);
  await undo(p);
  await escape(p);
  await drag(p, [1187, 162], [1187, 262]);
  assert.equal((await inspect(p)).layers[4].name, 'Twinkle');
  await key(p, 'Control+z');
  assert.equal((await inspect(p)).layers[6].name, 'Twinkle');
  await click(p, 'fileMenu');
  await click(p, 'preferences');
  await p.locator('[name=wheel]').check();
  await p.locator('[name=reverse]').check();
  await slide(p, 'speed', 145);
  await p.selectOption('[name=picker]', 'basic');
  await click(p, 'accept');
  await p.mouse.move(415, 481);
  const old = parseFloat(await text(p, 'zoomText'));
  await p.mouse.wheel(0, 32);
  await p.waitForFunction(
    (n) => parseFloat(document.querySelector('[data-role=zoomText]').textContent) > n,
    old
  );
  await p.reload();
  await ready(p);
  const m = await p.evaluate(() => peelroom.features());
  assert.equal(m.segment, 'Edge grow');
  assert.equal(m.repair, 'Patch repair');
  await click(p, 'fileMenu');
  await click(p, 'preferences');
  assert.equal(await p.locator('[name=speed]').inputValue(), '145');
  assert.ok(await p.locator('[name=reverse]').isChecked());
  console.log(
    '  move, wheel preferences, model-free mode, zoom, handles and axis crossing, rotate, flip, undo, marquee, align, merge, reorder'
  );
}
async function styling(p, engine) {
  await rail(p, 'caption');
  const input = p.locator('textarea[name=text]');
  await input.fill('LET’S GO!');
  await p.locator('[name=fontSize]').fill('98');
  await key(p, 'Control+Enter');
  assert.equal((await selection(p)).text, 'LET’S GO!');
  await dock(p, 'editText');
  await input.fill('WAIT.\nTHIS IS MY OFFICE');
  await shot(p, engine + '-caption');
  await click(p, 'accept');
  const caption = await selection(p);
  assert.equal(caption.text, 'WAIT.\nTHIS IS MY OFFICE');
  await key(p, 'Control+c');
  await key(p, 'Control+v');
  assert.equal((await inspect(p)).layers.length, 9);
  assert.equal((await selection(p)).text, caption.text);
  await key(p, 'Backspace');
  assert.equal((await inspect(p)).layers.length, 8);
  await rail(p, 'shapes');
  await click(p, 'shape:arrow');
  await click(p, 'chooseShape:star');
  await slide(p, 'strokeWidth', 5);
  await click(p, 'accept');
  assert.equal((await selection(p)).shape, 'star');
  assert.equal((await project(p)).layers.at(-1).strokeWidth, 5);
  await click(p, 'savePiece');
  await p.waitForFunction(() => document.querySelector('[data-role=toast]').textContent.includes('cutouts'));
  await rail(p, 'shelf');
  await click(p, 'choice:filter:cutouts');
  await p.locator('[name=query]').fill('star');
  await p.locator('button[data-action^="loadShelf:"]').first().click();
  await ticks(p);
  await p.waitForFunction(() => peelroom.inspect().layers.length === 10);
  assert.notEqual((await selection(p)).id, (await inspect(p)).layers[8].id);
  const cat = (await inspect(p)).layers[2].id;
  await click(p, 'layer:' + cat);
  await rail(p, 'crop');
  await click(p, 'ratio');
  await click(p, 'ratioSet:0.8');
  await dock(p, 'done');
  assert.equal((await selection(p)).crop.w, 0.8);
  await rail(p, 'effects');
  await slide(p, 'grayscale', 75);
  await slide(p, 'grain', 14);
  await shot(p, engine + '-adjust');
  await click(p, 'accept');
  assert.equal((await project(p)).layers[2].effects.grayscale, 75);
  await rail(p, 'draw');
  await drag(p, [520, 440], [560, 470]);
  await escape(p);
  assert.equal((await project(p)).layers[2].strokes.length, 1);
  await rail(p, 'erase');
  await drag(p, [548, 428], [563, 519]);
  await dock(p, 'done');
  assert.equal((await project(p)).layers[2].strokes[1].erase, true);
  await undo(p);
  assert.equal((await project(p)).layers[2].strokes.length, 1);
  const doc = await download(p, 'save');
  assert.ok(/\.peel$/.test(doc.name));
  const snapshot = JSON.parse(doc.bytes);
  assert.equal(snapshot.scene.layers.length, 10);
  await saved(p);
  await p.reload();
  await ready(p);
  assert.deepEqual(await project(p), snapshot.scene);
  await undo(p);
  assert.equal((await project(p)).layers[2].strokes.length, 0);
  await click(p, 'redo');
  assert.deepEqual(await project(p), snapshot.scene);
  console.log(
    '  captions, shape styling, clipboard, shelf, crop, adjustments, draw, erase, autosave, reopen + history'
  );
}
async function islands(p, engine) {
  const png = await fixture(p);
  await selectFile(p, png);
  await p.waitForFunction(() => peelroom.inspect().layers.length === 1);
  assert.equal((await selection(p)).sourceWidth, 640);
  await dock(p, 'context');
  await click(p, 'split', 'pop');
  const pieces = await inspect(p);
  assert.equal(pieces.selection.length, 2);
  assert.deepEqual(
    pieces.layers.map((l) => [l.width, l.height]),
    [
      [225, 285],
      [260, 210],
    ]
  );
  await click(p, 'export');
  await click(p, 'choice:area:selection');
  assert.equal(await text(p, 'exportSize'), '565 × 285 px');
  const { bytes } = await download(p, 'accept');
  assert.deepEqual(dimensions(bytes), [565, 285]);
  const check = await p.evaluate(
    async (uri) => {
      const img = new Image();
      img.src = uri;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const data = g.getImageData(0, 0, 565, 285).data;
      let opaque = 0,
        bad = 0;
      for (let y = 0; y < 285; y++)
        for (let x = 0; x < 565; x++) {
          const want =
            x < 225
              ? [12, 241, 208, 255]
              : x >= 305 && y >= 24 && y < 234
                ? [254, 0, 187, 255]
                : [0, 0, 0, 0];
          const i = (x + 565 * y) * 4;
          if (data[i + 3]) opaque++;
          if (want.some((v, k) => data[i + k] !== v)) bad++;
        }
      return { opaque, bad };
    },
    'data:image/png;base64,' + bytes.toString('base64')
  );
  assert.deepEqual(check, { opaque: 118725, bad: 0 });
  await click(p, 'frame');
  await dock(p, 'ratio');
  await click(p, 'ratioSet:0.5625');
  await dock(p, 'done');
  await click(p, 'export');
  await slide(p, 'percent', 250);
  const final = await text(p, 'exportSize');
  const result = await download(p, 'accept');
  assert.equal(dimensions(result.bytes).join(' × ') + ' px', final);
  await click(p, 'export');
  await p.selectOption('[name=kind]', 'jpeg');
  assert.equal(await p.inputValue('[name=backdrop]'), '#ffffff');
  const jpeg = await download(p, 'accept');
  assert.equal(jpeg.bytes.readUInt16BE(0), 0xffd8);
  console.log(
    '  first import, split, 565 × 285 selection PNG (118725 opaque / 0 wrong), frame',
    final,
    'and JPEG'
  );
}
async function pick(p, engine) {
  const png = await fixture(p, 'targets');
  await selectFile(p, png);
  await p.waitForFunction(() => peelroom.inspect().layers.length === 1);
  await ticks(p);
  await dock(p, 'select');
  await dock(p, 'sub:wand');
  await p.mouse.click(780, 469);
  await ticks(p);
  await p.waitForFunction(() => peelroom.inspect().layers[0].activeMask);
  await shot(p, engine + '-mask');
  const stateBefore = await project(p);
  await dock(p, 'maskMore');
  await click(p, 'refineMask');
  assert.notEqual((await project(p)).mask.asset, stateBefore.mask.asset);
  await undo(p);
  assert.deepEqual(await project(p), stateBefore);
  await dock(p, 'maskMore');
  await click(p, 'trimMask');
  assert.notEqual((await project(p)).mask.asset, stateBefore.mask.asset);
  await dock(p, 'maskMore');
  await click(p, 'growMask');
  await undo(p);
  await undo(p);
  assert.deepEqual(await project(p), stateBefore);
  const px = async (x, y) =>
    p.evaluate(
      ([x, y]) => {
        const c = document.querySelector('[data-role=stage]'),
          box = c.getBoundingClientRect();
        return [
          ...c
            .getContext('2d')
            .getImageData(
              ((x - box.left) * c.width) / box.width,
              ((y - box.top) * c.height) / box.height,
              1,
              1
            ).data,
        ];
      },
      [x, y]
    );
  for (const style of ['matte', 'light', 'dark', 'overlay']) {
    await dock(p, 'reviewMask');
    await click(p, 'review:' + style);
    if (style === 'matte') {
      assert.deepEqual(await px(780, 469), [255, 255, 255, 255]);
      assert.deepEqual(await px(400, 469), [0, 0, 0, 255]);
    }
    if (style === 'light') {
      assert.deepEqual(await px(780, 469), [237, 63, 74, 255]);
      assert.deepEqual(await px(400, 469), [255, 255, 255, 255]);
    }
    if (style === 'dark') assert.deepEqual(await px(400, 469), [21, 22, 25, 255]);
  }
  assert.deepEqual(await project(p), stateBefore);
  // Drag the tinted result itself. It must track the pointer *before*
  // release, remain a preview, and create one reversible move on release.
  await dock(p, 'sub:plus');
  const rev = (await inspect(p)).revision;
  await p.mouse.move(780, 469);
  await p.mouse.down();
  await p.mouse.move(470, 389, { steps: 9 });
  await ticks(p);
  assert.deepEqual(await px(470, 389), [237, 63, 74, 255]);
  assert.deepEqual(await project(p), stateBefore);
  await shot(p, engine + '-lift');
  await p.mouse.up();
  await p.waitForFunction(() => peelroom.inspect().layers.length === 2);
  const lifted = await selection(p);
  assert.equal(lifted.width, 132);
  assert.ok(lifted.x < 260);
  assert.equal((await inspect(p)).revision, rev + 1);
  assert.equal((await inspect(p)).layers[0].masked, false);
  await undo(p);
  assert.deepEqual(await project(p), stateBefore);
  const doc = await download(p, 'save');
  await dock(p, 'applyMask');
  await click(p, 'cutPart');
  const two = await inspect(p);
  assert.equal(two.layers[0].masked, true);
  assert.equal(two.layers[1].width, 132);
  await drag(p, [780, 469], [843, 402]);
  assert.ok((await selection(p)).x > 482);
  await undo(p);
  await undo(p);
  assert.ok((await selection(p)).activeMask);
  assert.ok(!(await selection(p)).masked);
  await dock(p, 'applyMask');
  await click(p, 'copyPart');
  assert.equal((await inspect(p)).layers[0].masked, false);
  await click(p, 'fileMenu');
  await selectFile(p, { name: 'saved.peel', mimeType: 'application/json', buffer: doc.bytes }, 'open');
  await p.waitForFunction(
    () => peelroom.inspect().layers.length === 1 && peelroom.inspect().layers[0].activeMask
  );
  assert.equal(await btn(p, 'sub:lift', 'dock').getAttribute('aria-pressed'), 'true');
  const reloadedMask = (await project(p)).mask.asset;
  await p.mouse.click(780, 469);
  await ticks(p);
  assert.equal(
    (await project(p)).mask.asset,
    reloadedMask,
    'A tap on a saved mask must not restart inference'
  );
  await dock(p, 'sub:remove');
  await drag(p, [773, 445], [821, 445]);
  await dock(p, 'applyMask');
  await click(p, 'isolate');
  assert.equal((await selection(p)).masked, true);
  await undo(p);
  await dock(p, 'cancel');
  await rail(p, 'seam');
  await drag(p, [315, 353], [315, 496]);
  await dock(p, 'commitPatch');
  await p.waitForFunction(() => peelroom.inspect().layers.at(-1).name === 'Seam patch');
  const a = await selection(p);
  assert.ok(a.width < 44 && a.height > 50);
  await undo(p);
  await escape(p);
  console.log(
    '  wand, dark/light/matte, live drag-out, cut, move, undo, copy, open .peel, brush refine, isolate, seam patch'
  );
}
async function run(engine, filter = '') {
  await use(engine, async ({ visit }) => {
    for (const job of [compose, styling, islands, pick]) {
      if (filter && !filter.includes(job.name)) continue;
      const p = await visit();
      try {
        await job(p, engine);
      } catch (error) {
        console.error(
          job.name,
          'toast:',
          await text(p, 'toast'),
          'tool:',
          await p.locator('.peel').getAttribute('data-tool')
        );
        await shot(p, engine + '-' + job.name + '-error');
        throw error;
      } finally {
        await p.context().close();
      }
    }
  });
}
module.exports = {
  inspect,
  selection,
  ticks,
  btn,
  click,
  dock,
  rail,
  drag,
  key,
  text,
  undo,
  revision,
  fixture,
  selectFile,
  saved,
  project,
  download,
  exportPoster,
  dimensions,
};
if (require.main === module)
  run(process.argv[2] || 'chromium', process.argv[3]).catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
