// Run with playwright-core on the module path and an installed Chrome.
// Entirely synthetic inputs. One isolated, network-blocked browser profile.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const root = path.resolve(__dirname, '../web/providers');
const site = 'https://local.test/nested/';
const mime = {
  js: 'text/javascript',
  mjs: 'text/javascript',
  wasm: 'application/wasm',
  json: 'application/json',
  onnx: 'application/octet-stream',
};

async function main() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-features=MacAppCodeSignClone', '--mute-audio'],
  });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    let remote = 0;
    await page.context().route('**/*', (route) => {
      const url = route.request().url();
      if (!url.startsWith(site)) {
        remote++;
        return route.abort();
      }
      const key = url.slice(site.length);
      if (key === 'index.html')
        return route.fulfill({
          contentType: 'text/html',
          headers: {
            'Content-Security-Policy':
              "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'",
          },
          body: '<script src="providers/tools.js"></script>',
        });
      if (!/^providers\/(?:weights\/|runtime\/)?[a-zA-Z0-9_.-]+$/.test(key)) return route.abort();
      const file = path.join(root, key.slice(10));
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ path: file, contentType: mime[key.split('.').pop()] });
    });
    page.on('pageerror', (error) => console.error(error.message));
    await page.goto(site + 'index.html');
    const summary = await page.evaluate(async (withPacks) => {
      function assert(ok, message) {
        if (!ok) throw new Error(message);
      }
      const w = 240,
        h = 140;
      function make(color) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
        return ctx;
      }
      const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, w, h).data;
      const api = window.PeelTools,
        messages = [];
      const opts = { sourceId: 'fruit', builtin: true, onProgress: (m) => messages.push(m) };
      const image = make('#234361');
      image.fillStyle = '#fa8c25';
      image.beginPath();
      image.arc(112, 70, 44, 0, 2 * Math.PI);
      image.fill();
      const points = [
        { x: 112 / w, y: 0.5, sign: 1 },
        { x: 0.8, y: 0.75, sign: -1 },
      ];
      function checkMask(out) {
        assert(out.width === w && out.height === h, 'wrong dimensions');
        const data = pixels(out);
        assert(data[0] < 25 && data[4 * (70 * w + 112)] > 240, 'subject or background missed');
        for (let i = 0; i < data.length; i += 4)
          assert(data[i] === data[i + 1] && data[i] === data[i + 2] && data[i + 3] === 255, 'bad mask');
      }
      checkMask(await api.segment(image.canvas, points, null, opts));
      checkMask(await api.segment(image.canvas, [], { x: 0.2, y: 0.1, w: 0.6, h: 0.8 }, opts));
      checkMask(await api.foreground(image.canvas, opts));
      const scene = make('#363636'),
        mask = make('#000');
      scene.fillStyle = '#ccc';
      scene.fillRect(120, 0, 120, h);
      mask.fillStyle = '#fff';
      mask.fillRect(110, 0, 20, h);
      scene.clearRect(119, 0, 2, h);
      const mid = 4 * (70 * w + 120);
      const seam = pixels(await api.seam(scene.canvas, mask.canvas, opts));
      assert(seam[mid] > 100 && seam[mid] < 170 && seam[mid + 3] === 255, 'gap not blended');
      scene.fillStyle = '#f0f';
      scene.fillRect(110, 0, 20, h);
      const original = pixels(scene.canvas);
      async function repair(builtin) {
        const output = pixels(await api.repair(scene.canvas, mask.canvas, { ...opts, builtin }));
        assert(output[mid] < 245 || output[mid + 1] > 10, 'repair did not replace mark');
        const after = pixels(scene.canvas);
        for (let i = 0; i < output.length; i++) {
          const x = Math.floor(i / 4) % w;
          assert(original[i] === after[i], 'input mutated');
          if (x < 110 || x >= 130) assert(output[i] === original[i], 'mask leak');
        }
      }
      await repair(true);
      if (withPacks) {
        const loaded = await api.status();
        assert(loaded.packs.segment && loaded.packs.repair, 'install segment and repair first');
        opts.builtin = false;
        checkMask(await api.segment(image.canvas, points.slice(0, 1), null, opts));
        checkMask(await api.segment(image.canvas, points, null, opts));
        const box = { x: 0.2, y: 0.1, w: 0.6, h: 0.8 };
        let method;
        const boxOpts = {
          ...opts,
          onMethod: (v) => {
            method = v;
          },
        };
        checkMask(await api.segment(image.canvas, [], box, boxOpts));
        assert(method === 'SlimSAM', 'box used fallback');
        checkMask(await api.segment(image.canvas, points, box, boxOpts));
        assert(method === 'SlimSAM', 'box refinement used fallback');
        checkMask(await api.foreground(image.canvas, opts));
        assert(messages.filter((m) => m.includes('Encoding')).length === 1, 'missing cached embedding');
        await repair(false);
        const ready = await api.status();
        assert(ready.packs.segment && ready.packs.repair, 'pack failed: ' + messages.join('; '));
      }
      const task = api.foreground(image.canvas);
      api.reset();
      assert(
        await task.then(
          () => false,
          (e) => e.name === 'AbortError'
        ),
        'reset did not cancel'
      );
      return messages;
    }, process.argv.includes('--packs'));
    if (remote) throw new Error('Attempted remote access');
    console.log('Local analysis passed:', summary.join(' → '));
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
