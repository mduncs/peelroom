// One classic script doubles as the worker entry point. The built-ins also
// work inline on hosts that disallow workers (notably some app URL schemes).
(() => {
  'use strict';
  const clamp = (v, max) => Math.min(max, Math.max(0, v));
  const index = (v, size) => clamp(Math.floor(v * size), size - 1);
  const emptySelection = 'No distinct subject found. Try a positive point, a box or a brush.';

  // Approximate minimum-barrier paths. The strongest edge dominates; a
  // smaller cumulative term disambiguates textured areas and equal-cost ties.
  // Alternate raster directions so paths can turn without a full graph heap.
  function propagate(cost, w, h, horizontal, vertical) {
    function relax(i, j, jump) {
      const through = Math.max(cost[j], jump) + jump * 0.015 + 0.001;
      if (through < cost[i]) cost[i] = through;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < cost.length; i++) {
        if (i % w) relax(i, i - 1, horizontal[i]);
        if (i >= w) relax(i, i - w, vertical[i]);
      }
      for (let i = cost.length - 1; i >= 0; i--) {
        if (i % w !== w - 1) relax(i, i + 1, horizontal[i + 1]);
        if (i + w < cost.length) relax(i, i + w, vertical[i + w]);
      }
    }
  }

  // Between-class variance on the costs of reaching the outside, not on
  // brightness. A dark subject on light and its inverse behave the same.
  function threshold(cost) {
    const hist = new Uint32Array(256);
    let total = 0;
    for (const v of cost) {
      const bin = Math.min(255, Math.round(v));
      hist[bin]++;
      total += bin;
    }
    let low = 0,
      sum = 0,
      best = 0,
      cut = 8;
    for (let i = 0; i < 255; i++) {
      low += hist[i];
      sum += hist[i] * i;
      const high = cost.length - low;
      if (!low || !high) continue;
      const a = sum / low,
        b = (total - sum) / high;
      const score = low * high * (a - b) ** 2;
      if (score > best) {
        best = score;
        cut = Math.max(8, (a + b) / 2);
      }
    }
    return cut;
  }

  function edgeMask({ pixels, w, h, points, box }) {
    const n = w * h,
      dx = new Float32Array(n),
      dy = new Float32Array(n);
    const yes = new Float32Array(n).fill(Infinity);
    const no = new Float32Array(n).fill(Infinity);
    const x0 = box ? index(box.x, w) : 0,
      y0 = box ? index(box.y, h) : 0;
    const x1 = box ? Math.ceil((box.x + box.w) * w) : w;
    const y1 = box ? Math.ceil((box.y + box.h) * h) : h;
    const positive = points.some((p) => p.sign === 1);
    function jump(a, b) {
      const r = pixels[a] - pixels[b],
        g = pixels[a + 1] - pixels[b + 1];
      const blue = pixels[a + 2] - pixels[b + 2],
        alpha = pixels[a + 3] - pixels[b + 3];
      return Math.sqrt((r * r + g * g + blue * blue) / 3 + alpha * alpha);
    }
    for (let i = 0; i < n; i++) {
      const x = i % w,
        y = Math.floor(i / w);
      if (x) dx[i] = jump(i * 4, (i - 1) * 4);
      if (y) dy[i] = jump(i * 4, (i - w) * 4);
      if (x < x0 || x >= x1 || y < y0 || y >= y1 || !x || !y || x === w - 1 || y === h - 1)
        no[i] = positive ? 4 : 0;
      if (!pixels[4 * i + 3]) no[i] = 0;
    }
    for (const p of points) {
      const i = index(p.y, h) * w + index(p.x, w);
      (p.sign === 1 ? yes : no)[i] = 0;
    }
    propagate(no, w, h, dx, dy);
    if (positive) propagate(yes, w, h, dx, dy);
    const cut = positive ? 0 : threshold(no);
    const out = new Uint8ClampedArray(4 * n);
    for (let i = 0; i < n; i++) {
      const x = i % w,
        y = Math.floor(i / w);
      const score = positive ? (no[i] - yes[i]) / Math.max(0.01, no[i] + yes[i]) : (no[i] - cut) / cut;
      if (x >= x0 && x < x1 && y >= y0 && y < y1 && pixels[4 * i + 3])
        out[4 * i] = out[4 * i + 1] = out[4 * i + 2] = 255 * (0.5 + score * 4);
      out[4 * i + 3] = 255;
    }
    if (positive) {
      // A distant outlined word can be equally hard to reach from a
      // positive and a negative seed. A 50% tie must not turn it into a
      // second object. Keep components reached by *any* positive seed,
      // plus the antialiased rim. Reuse the spent edge buffers.
      const visited = new Uint8Array(dx.buffer, 0, n).fill(0);
      const queue = new Uint32Array(dy.buffer);
      let count = 0;
      function visit(i) {
        if (visited[i] || !out[4 * i]) return;
        visited[i] = 1;
        if (out[4 * i] >= 128) queue[count++] = i;
      }
      for (const p of points) if (p.sign === 1) visit(index(p.y, h) * w + index(p.x, w));
      for (let j = 0; j < count; j++) {
        const i = queue[j],
          x = i % w;
        if (x) visit(i - 1);
        if (x + 1 < w) visit(i + 1);
        if (i >= w) visit(i - w);
        if (i + w < n) visit(i + w);
      }
      for (let i = 0; i < n; i++) if (!visited[i]) out[4 * i] = out[4 * i + 1] = out[4 * i + 2] = 0;
    }
    return out;
  }

  // Traverse the mask's chords along four axes. A short crossing between
  // similar banks carries more weight than an oblique one or a dead end.
  // Repair borrows texture from unselected donors. Seam instead transfers
  // the composite's *along-join* detail onto a matched color ramp, keeping
  // detail without reintroducing the across-join jump. Gaps use donors too.
  function patch({ pixels, mask, w, h, kind }) {
    const sums = new Float32Array(4 * w * h);
    const valid = (i) => pixels[4 * i + 3] >= 16;
    function inside(x, y) {
      return x >= 0 && x < w && y >= 0 && y < h;
    }
    function scan(x, y, dx, dy) {
      const step = dx + dy * w,
        tangent = dx * w - dy;
      while (inside(x, y)) {
        const start = y * w + x;
        if (!mask[start]) {
          x += dx;
          y += dy;
          continue;
        }
        let count = 0;
        while (inside(x, y) && mask[y * w + x]) {
          count++;
          x += dx;
          y += dy;
        }
        const a = start - step,
          b = start + count * step;
        const hasA = inside(x - (count + 1) * dx, y - (count + 1) * dy) && valid(a);
        const hasB = inside(x, y) && valid(b);
        if (!hasA && !hasB) continue;
        const left = hasA ? a : b,
          right = hasB ? b : a;
        const span = (count + 1) * Math.hypot(dx, dy);
        let contrast = 0;
        for (let c = 0; c < 3; c++) contrast += Math.abs(pixels[4 * left + c] - pixels[4 * right + c]);
        const weight = (hasA && hasB ? 1 / (1 + contrast / 150) : 0.06) / (span * span);
        for (let k = 1; k <= count; k++) {
          const i = a + k * step,
            t = k / (count + 1);
          const seam = kind === 'seam' && pixels[4 * i + 3] >= 192;
          const donor = t <= 0.5 ? left : right;
          const direction = donor === a ? -1 : 1;
          const offset = direction * Math.min(k, count + 1 - k);
          let sample = seam ? i : donor + step * offset;
          if (
            !seam &&
            (!inside((donor % w) + offset * dx, Math.floor(donor / w) + offset * dy) ||
              mask[sample] ||
              !valid(sample))
          )
            sample = donor;
          const sx = sample % w,
            sy = Math.floor(sample / w);
          const detail =
            inside(sx - dy, sy + dx) &&
            inside(sx + dy, sy - dx) &&
            valid(sample + tangent) &&
            valid(sample - tangent) &&
            (seam || (!mask[sample + tangent] && !mask[sample - tangent]));
          for (let c = 0; c < 3; c++) {
            let color = (1 - t) * pixels[4 * left + c] + t * pixels[4 * right + c];
            if (detail) {
              const residual =
                pixels[4 * sample + c] -
                (pixels[4 * (sample + tangent) + c] + pixels[4 * (sample - tangent) + c]) / 2;
              color += Math.max(-32, Math.min(32, residual * 0.55));
            }
            sums[4 * i + c] += color * weight;
          }
          sums[4 * i + 3] += weight;
        }
      }
    }
    for (let y = 0; y < h; y++) {
      scan(0, y, 1, 0);
      scan(0, y, 1, 1);
      scan(w - 1, y, -1, 1);
    }
    for (let x = 0; x < w; x++) {
      scan(x, 0, 0, 1);
      if (x) scan(x, 0, 1, 1);
      if (x < w - 1) scan(x, 0, -1, 1);
    }
    for (let i = 0; i < mask.length; i++)
      if (mask[i]) {
        const weight = sums[4 * i + 3];
        if (!weight)
          throw new Error('Not enough surrounding pixels. Select a smaller area with visible edges.');
        for (let c = 0; c < 3; c++) pixels[4 * i + c] = sums[4 * i + c] / weight;
        pixels[4 * i + 3] = 255;
      }
    return pixels;
  }

  let cached;
  function builtin(job) {
    if (job.kind === 'segment' || job.kind === 'foreground') {
      if (job.pixels) cached = job.pixels;
      return edgeMask({ ...job, pixels: cached });
    }
    return patch(job);
  }

  if (typeof document === 'undefined') {
    self.onmessage = async ({ data }) => {
      try {
        if (data.pack && !self.predict) importScripts('onnx.js');
        const result = data.pack
          ? await self.predict(data, (message) => self.postMessage({ message }))
          : builtin(data);
        const arrays = Array.isArray(result) ? result : [result];
        self.postMessage(
          { result },
          arrays.map((a) => a.buffer)
        );
      } catch (e) {
        self.postMessage({ error: e.message || 'Local processing failed.' });
      }
    };
    return;
  }

  const script = document.currentScript.src;
  const builtins = {
    segment: 'Edge grow',
    foreground: 'Border contrast',
    repair: 'Patch repair',
    seam: 'Seam blend',
  };
  const models = { segment: 'SlimSAM', foreground: 'SlimSAM', repair: 'MI-GAN' };
  const caps = Object.freeze({ analysisEdge: 1024, patchEdge: 1024, points: 128, idleMs: 45000 });
  let workers = !!script && typeof Worker !== 'undefined' && location.protocol !== 'file:';
  let installation;
  const disabled = new Set();

  async function discover() {
    if (!workers || typeof WebAssembly === 'undefined') return [];
    try {
      const res = await fetch(new URL('weights/installed.json', script), {
        cache: 'no-store',
        redirect: 'error',
      });
      if (!res.ok) return [];
      const data = await res.json();
      return data.version === 2 && Array.isArray(data.packs) ? data.packs : [];
    } catch {
      return [];
    }
  }

  async function status({ builtin = false } = {}) {
    const installed = builtin ? [] : await (installation ||= discover());
    const methods = { ...builtins },
      packs = {};
    for (const kind of Object.keys(models)) {
      packs[kind] =
        workers && installed.includes(kind === 'foreground' ? 'segment' : kind) && !disabled.has(kind);
      if (packs[kind]) methods[kind] = models[kind];
    }
    return { segment: true, foreground: true, repair: true, seam: true, box: true, caps, methods, packs };
  }

  const abort = () => new DOMException('Local processing cancelled.', 'AbortError');
  let worker,
    idle,
    active,
    mode,
    source,
    tail = Promise.resolve();
  const waiting = new Set();

  function release() {
    clearTimeout(idle);
    worker?.terminate();
    worker = source = cached = mode = undefined;
  }

  function reset() {
    for (const cancel of waiting) cancel();
    release();
    installation = undefined;
    disabled.clear();
  }

  // Serialize jobs, including model loads. Transfer buffers rather than
  // cloning them, and end the entire WASM heap on tool switch or idle.
  function enqueue(opts, run) {
    return new Promise((resolve, reject) => {
      const { signal, onProgress } = opts;
      let cancelled = false;
      function cancel() {
        cancelled = true;
        if (active?.cancel === cancel) {
          release();
          active.interrupt?.(abort());
        }
        reject(abort());
      }
      function check() {
        if (cancelled) throw abort();
      }
      function progress(message) {
        check();
        onProgress?.(message);
        check();
      }
      if (signal?.aborted) return cancel();
      waiting.add(cancel);
      signal?.addEventListener('abort', cancel, { once: true });
      tail = tail.then(async () => {
        active = { cancel };
        clearTimeout(idle);
        try {
          check();
          const output = await run(check, progress);
          check();
          resolve(output);
        } catch (e) {
          reject(e);
        } finally {
          signal?.removeEventListener('abort', cancel);
          waiting.delete(cancel);
          active = undefined;
          idle = setTimeout(release, caps.idleMs);
        }
      });
    });
  }

  function dispatch(job, progress) {
    if (!workers) return builtin(job);
    return new Promise((resolve, reject) => {
      active.interrupt = reject;
      try {
        worker ||= new Worker(script, { name: 'Local image tools' });
      } catch (e) {
        workers = false;
        reject(e);
        return;
      }
      worker.onmessage = ({ data }) => {
        if (data.message) {
          try {
            progress(data.message);
          } catch (e) {
            reject(e);
          }
        } else if (data.error) reject(new Error(data.error));
        else resolve(data.result);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        if (!job.pack) workers = false;
        reject(new Error('Local worker unavailable.'));
      };
      const transfer = [];
      if (job.pixels) transfer.push(job.pixels.buffer);
      if (job.mask) transfer.push(job.mask.buffer);
      worker.postMessage(job, transfer);
    });
  }

  async function execute(kind, pack, key, prepare, check, progress) {
    for (;;) {
      check();
      const method = pack ? models[kind] : builtins[kind];
      if (mode !== method) release();
      mode = method;
      progress(method);
      const job = prepare(!!key && key === source);
      const triedWorker = workers;
      try {
        const result = await dispatch({ ...job, kind, pack }, progress);
        check();
        source = key;
        return result;
      } catch (e) {
        release();
        check();
        if (pack) {
          disabled.add(kind);
          progress(method + ' unavailable. Trying ' + builtins[kind] + ' locally.');
          pack = false;
        } else if (!(triedWorker && !workers)) throw e;
      }
    }
  }

  function context(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || !canvas.width || !canvas.height) throw new Error('A non-empty image is required.');
    return ctx;
  }

  function surface(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return context(canvas);
  }

  function sample(image, rect, w, h) {
    const ctx = surface(w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  }

  function raster(pixels, w, h) {
    const ctx = surface(w, h);
    ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
    return ctx.canvas;
  }

  function validate(points, box) {
    const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
    if (
      !Array.isArray(points) ||
      points.length > caps.points ||
      points.some((p) => !p || !unit(p.x) || !unit(p.y) || ![1, -1].includes(p.sign))
    )
      throw new Error('Provide at most ' + caps.points + ' normalized points with sign 1 or -1.');
    if (
      box != null &&
      (![box.x, box.y, box.w, box.h].every(unit) ||
        !box.w ||
        !box.h ||
        box.x + box.w > 1 ||
        box.y + box.h > 1)
    )
      throw new Error('Selection box must be inside the image.');
    if (!box && !points.some((p) => p.sign === 1)) throw new Error('Add a positive point first.');
  }

  function select(kind, image, points, box, opts) {
    return enqueue(opts, async (check, progress) => {
      context(image);
      if (kind === 'segment') validate(points, box);
      const pack = !opts.builtin && (await status()).packs[kind];
      const rect = { x: 0, y: 0, w: image.width, h: image.height };
      const scale = caps.analysisEdge / Math.max(rect.w, rect.h);
      const w = Math.max(1, Math.round(rect.w * (pack ? scale : Math.min(1, scale))));
      const h = Math.max(1, Math.round(rect.h * (pack ? scale : Math.min(1, scale))));
      const key = opts.sourceId && JSON.stringify([opts.sourceId, w, h, rect.w, rect.h]);
      const result = await execute(
        kind,
        !!pack,
        key,
        (reuse) => ({
          w,
          h,
          points,
          box,
          alternatives: !!opts.onAlternatives,
          pixels: reuse ? null : sample(image, rect, w, h),
        }),
        check,
        progress
      );
      opts.onMethod?.(mode);
      const masks = [];
      for (const pixels of Array.isArray(result) ? result : [result]) {
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] >= 128) count++;
        if (!count || count === w * h) continue;
        const mask = raster(pixels, w, h);
        if (w === rect.w && h === rect.h) masks.push(mask);
        else {
          const out = surface(rect.w, rect.h);
          out.drawImage(mask, 0, 0, rect.w, rect.h);
          mask.width = mask.height = 1;
          masks.push(out.canvas);
        }
      }
      if (!masks.length) throw new Error(emptySelection);
      const first = masks.shift();
      if (masks.length) opts.onAlternatives?.(masks);
      return first;
    });
  }

  // Find nearby stroke groups on a coarse grid. Far-apart holes should
  // each get model resolution instead of shrinking the entire photo.
  const block = 32;
  function groups(mask) {
    const { width, height } = mask.canvas,
      cols = Math.ceil(width / block);
    const rows = Math.ceil(height / block),
      grid = new Int32Array(rows * cols);
    for (let y = 0; y < height; y += block) {
      const stripe = mask.getImageData(0, y, width, Math.min(block, height - y)).data;
      const row = (y / block) * cols;
      for (let i = 0; i < stripe.length; i += 4)
        if (stripe[i]) grid[row + Math.floor(((i / 4) % width) / block)] = -1;
    }
    const regions = [];
    for (let start = 0; start < grid.length; start++)
      if (grid[start] === -1) {
        const id = regions.length + 1,
          queue = [start];
        let x0 = cols,
          y0 = rows,
          x1 = 0,
          y1 = 0;
        grid[start] = id;
        while (queue.length) {
          const i = queue.pop(),
            x = i % cols,
            y = Math.floor(i / cols);
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x + 1);
          y1 = Math.max(y1, y + 1);
          for (let u = Math.max(0, x - 1); u <= Math.min(cols - 1, x + 1); u++)
            for (let v = Math.max(0, y - 1); v <= Math.min(rows - 1, y + 1); v++) {
              const next = v * cols + u;
              if (grid[next] === -1) {
                grid[next] = id;
                queue.push(next);
              }
            }
        }
        const pad = Math.max(64, (Math.max(x1 - x0, y1 - y0) * block) / 2);
        const x = Math.max(0, x0 * block - pad),
          y = Math.max(0, y0 * block - pad);
        regions.push({
          x,
          y,
          w: Math.min(width, x1 * block + pad) - x,
          h: Math.min(height, y1 * block + pad) - y,
          contains: (u, v) => grid[Math.floor(v / block) * cols + Math.floor(u / block)] === id,
        });
      }
    if (!regions.length) throw new Error('Paint an area to mend first.');
    return regions;
  }

  // Max-pool to preserve a one-pixel stroke. Keep the original red channel
  // separate for precise coverage and the final hard write barrier.
  function pool(mask, rect, w, h) {
    const pooled = new Uint8Array(w * h);
    for (let y = 0; y < rect.h; y += block) {
      const stripe = mask.getImageData(rect.x, rect.y + y, rect.w, Math.min(block, rect.h - y)).data;
      for (let i = 0; i < stripe.length; i += 4)
        if (stripe[i]) {
          const x = (i / 4) % rect.w,
            v = y + Math.floor(i / 4 / rect.w);
          pooled[Math.floor((v * h) / rect.h) * w + Math.floor((x * w) / rect.w)] = 255;
        }
    }
    return pooled;
  }

  function write(out, mask, rect, prediction, rawPatch) {
    const strip = surface(rect.w, Math.min(block, rect.h));
    for (let y = 0; y < rect.h; y += block) {
      const rows = Math.min(block, rect.h - y);
      const coverage = mask.getImageData(rect.x, rect.y + y, rect.w, rows).data;
      const target = out.getImageData(rect.x, rect.y + y, rect.w, rows);
      strip.clearRect(0, 0, rect.w, rows);
      strip.drawImage(prediction, 0, -y, rect.w, rect.h);
      const fill = strip.getImageData(0, 0, rect.w, rows).data;
      for (let i = 0; i < coverage.length; i += 4) {
        if (
          !coverage[i] ||
          !rect.contains(rect.x + ((i / 4) % rect.w), rect.y + y + Math.floor(i / 4 / rect.w))
        )
          continue;
        // A separate patch layer gets coverage at compositing time. Standalone
        // consumers still receive the finished, mask-clipped composite.
        const amount = rawPatch ? 1 : coverage[i] / 255;
        const keep = (target.data[i + 3] / 255) * (1 - amount);
        for (let c = 0; c < 3; c++)
          target.data[i + c] = (fill[i + c] * amount + target.data[i + c] * keep) / (amount + keep);
        target.data[i + 3] = (amount + keep) * 255;
      }
      out.putImageData(target, rect.x, rect.y + y);
    }
  }

  function mend(kind, image, selection, opts) {
    return enqueue(opts, async (check, progress) => {
      context(image);
      const mask = context(selection);
      if (image.width !== selection.width || image.height !== selection.height)
        throw new Error('Mask and image dimensions must match.');
      const regions = groups(mask);
      const out = surface(image.width, image.height);
      out.drawImage(image, 0, 0);
      for (const rect of regions) {
        check();
        const scale = Math.min(1, caps.patchEdge / Math.max(rect.w, rect.h));
        const w = Math.max(1, Math.round(rect.w * scale)),
          h = Math.max(1, Math.round(rect.h * scale));
        const pixels = sample(image, rect, w, h),
          holes = pool(mask, rect, w, h);
        let opaque = true,
          visible = false;
        for (let i = 0; i < holes.length; i++)
          if (!holes[i]) {
            if (pixels[i * 4 + 3] !== 255) opaque = false;
            if (pixels[i * 4 + 3] >= 16) visible = true;
          }
        if (!visible) throw new Error('Leave visible pixels outside the area to mend.');
        const pack =
          kind === 'repair' &&
          !opts.builtin &&
          opaque &&
          Math.min(w, h) >= 32 &&
          (await status()).packs.repair;
        const result = await execute(
          kind,
          !!pack,
          null,
          () => ({
            w,
            h,
            pixels: pixels.length ? pixels : sample(image, rect, w, h),
            mask: holes.length ? holes : pool(mask, rect, w, h),
          }),
          check,
          progress
        );
        opts.onMethod?.(mode);
        write(out, mask, rect, raster(result, w, h), opts.rawPatch);
      }
      return out.canvas;
    });
  }

  window.PeelTools = Object.freeze({
    status,
    reset,
    segment: (image, points = [], box = null, opts = {}) => select('segment', image, points, box, opts),
    foreground: (image, opts = {}) => select('foreground', image, [], null, opts),
    repair: (image, mask, opts = {}) => mend('repair', image, mask, opts),
    seam: (image, mask, opts = {}) => mend('seam', image, mask, opts),
  });
})();
