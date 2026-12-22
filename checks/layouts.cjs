'use strict';
const { use, shot } = require('./browser.cjs');
const assert = require('node:assert/strict');
const { ticks, click, dock } = require('./interactions.cjs');
// Browser viewport/cutout stress only. This is not a simulator or a hardware result.
use(process.argv[2] || 'chromium', async ({ visit, engine }) => {
  const p = await visit({ width: 390, height: 844, mobile: true }),
    fail = [];
  const cases = [
    [320, 568, 0, 0, 0],
    [375, 812, 44, 34, 0],
    [430, 932, 59, 34, 0],
    [667, 375, 0, 0, 0],
    [844, 390, 0, 21, 47],
    [1024, 740, 0, 0, 0],
  ];
  const layer = await p.evaluate(() => peelroom.inspect().layers[2].id);
  await click(p, 'layer:' + layer);
  await dock(p, 'select');
  await dock(p, 'sub:paint');
  await p.touchscreen.tap(186, 464);
  await p.waitForFunction(() => peelroom.inspect().layers[2].activeMask);
  for (const [w, h, t, b, s] of cases) {
    await p.setViewportSize({ width: w, height: h });
    await p.evaluate(
      ([top, bottom, side]) => {
        const el = document.querySelector('.peel');
        for (const [k, v] of Object.entries({ top, bottom, left: side, right: side }))
          el.style.setProperty('--' + k, v + 'px');
      },
      [t, b, s]
    );
    await ticks(p);
    await p.evaluate(() => peelroom.menu('fit'));
    await ticks(p);
    const report = await p.evaluate(
      ([w, h, t, b, s]) => {
        const bad = [];
        const by = (r) => document.querySelector('[data-role=' + r + ']');
        const bounds = (el) => el.getBoundingClientRect();
        for (const key of ['rail', 'stack', 'dock']) {
          const item = by(key),
            rect = bounds(item);
          if (!rect.width) continue;
          if (rect.x < s - 1 || rect.right > w - s + 1 || rect.y < t - 1 || rect.bottom > h - b + 1)
            bad.push(key + ' outside safe area');
        }
        const dock = by('dock');
        const c = dock.querySelector('[data-action=applyMask]');
        if (!c || bounds(c).right > bounds(dock).right + 0.5) bad.push('apply clipped');
        if (w <= 740 && dock.scrollWidth > dock.clientWidth + 1)
          bad.push('scrolling masked dock: ' + (dock.scrollWidth - dock.clientWidth));
        for (const el of document.querySelectorAll(
          '.bar [data-action=import],.bar [data-action=export],.bar [data-action=undo]'
        )) {
          const r = bounds(el);
          if (r.x < s || r.right > w - s || r.top < t || r.bottom > h - b)
            bad.push('bar: ' + el.dataset.action);
        }
        return bad;
      },
      [w, h, t, b, s]
    );
    if (report.length) fail.push([w, report]);
    if (w === 320 || w === 844 || report.length) await shot(p, engine + '-at-' + w);
  }
  assert.deepEqual(fail, []);
  console.log(
    '  six viewport sizes (320–1024), portrait and landscape, CSS safe insets, active brush and apply'
  );
}).catch((e) => {
  console.error(e.stack.slice(0, 700));
  process.exitCode = 1;
});
