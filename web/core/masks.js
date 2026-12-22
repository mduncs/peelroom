// Every saved mask uses one convention: opaque grayscale, white means selected.
(() => {
  'use strict';
  const P = window.Peel,
    {
      check,
      canvas,
      rgba,
      put,
      rect,
      clamp,
      number,
      surface,
      full,
      maskAlpha,
      centerOf,
      bounds,
      copy,
      source,
      world,
      signX,
      signY,
    } = P;
  function solid(w, h, value = 0) {
    const c = canvas(w, h),
      g = c.getContext('2d');
    g.fillStyle = value ? 'white' : 'black';
    g.fillRect(0, 0, w, h);
    return c;
  }
  function grayscale(img, w, h, fromModel = false) {
    return grayscalePixels(surface(img, w, h), fromModel);
  }
  function grayscalePixels(c, fromModel) {
    const im = rgba(c),
      p = im.data;
    for (let i = 0; i < p.length; i += 4) {
      const n = ((p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722) * p[i + 3]) / 255;
      // Vision may return isolated 1/255 noise across the entire frame. Preserve
      // hand-painted soft coverage, but discard that floor on machine proposals.
      p[i] = p[i + 1] = p[i + 2] = fromModel && n < 3.5 ? 0 : n;
      p[i + 3] = 255;
    }
    return put(c, im);
  }
  // A soft edge belongs to a pick. Disconnected, low-confidence haze does not.
  // Grow out from *every* confident island (including separated pieces). Do this
  // at the bounded analysis size, never for a user-painted mask or general alpha.
  function confidentIslands(image) {
    const w = image.width,
      h = image.height,
      n = w * h;
    if (n > 1536 * 1536) return image;
    const c = surface(image),
      im = rgba(c),
      a = im.data,
      queue = new Uint32Array(n);
    let used = 0;
    for (let i = 0, k = 0; i < n; i++, k += 4) {
      const v = Math.round((a[k] * a[k + 3]) / 255);
      a[k] = v;
      a[k + 3] = v >= 128 ? 255 : 0;
      if (v >= 128) queue[used++] = i;
    }
    if (!used) {
      P.release(c);
      return image;
    }
    function mark(j) {
      const k = j * 4;
      if (a[k + 3] || a[k] < 4) return;
      a[k + 3] = 255;
      queue[used++] = j;
    }
    for (let t = 0; t < used; t++) {
      const i = queue[t],
        x = i % w;
      if (x) mark(i - 1);
      if (x + 1 < w) mark(i + 1);
      if (i >= w) {
        mark(i - w);
        if (x) mark(i - w - 1);
        if (x + 1 < w) mark(i - w + 1);
      }
      if (i + w < n) {
        mark(i + w);
        if (x) mark(i + w - 1);
        if (x + 1 < w) mark(i + w + 1);
      }
    }
    for (let k = 0; k < n * 4; k += 4) {
      a[k] = a[k + 1] = a[k + 2] = a[k + 3] ? a[k] : 0;
      a[k + 3] = 255;
    }
    return put(c, im);
  }
  // A model mask lives at analysis resolution until an operation needs
  // individual source pixels. Never rescale a manual or imported mask twice.
  function maskSurface(src, w, h) {
    return src.width === w && src.height === h ? surface(src) : projectMask(src, w, h);
  }
  // Deterministic center-to-center bilinear sampling. Canvas interpolation
  // can round a cropped draw differently from a full draw. A copy, a cut and
  // an exported mask must agree down to the last coverage byte.
  function projectMask(src, w, h, x0 = 0, y0 = 0, width = w, height = h) {
    const plane = src instanceof HTMLCanvasElement ? src : surface(src);
    const pixels = rgba(plane).data,
      sw = plane.width,
      sh = plane.height;
    if (plane !== src) P.release(plane);
    const c = canvas(width, height, { willReadFrequently: true }),
      g = c.getContext('2d');
    const left = new Int32Array(width),
      right = new Int32Array(width),
      tx = new Float64Array(width);
    for (let x = 0; x < width; x++) {
      const p = clamp(((x + x0 + 0.5) * sw) / w - 0.5, 0, sw - 1);
      left[x] = Math.floor(p) * 4;
      right[x] = Math.min(left[x] + 4, (sw - 1) * 4);
      tx[x] = p - Math.floor(p);
    }
    for (let top = 0; top < height; top += 128) {
      const rows = Math.min(128, height - top),
        im = g.createImageData(width, rows),
        d = im.data;
      for (let y = 0, i = 0; y < rows; y++) {
        const q = clamp(((top + y + y0 + 0.5) * sh) / h - 0.5, 0, sh - 1);
        const u = Math.floor(q) * sw * 4,
          v = Math.min(u + sw * 4, (sh - 1) * sw * 4),
          ty = q - Math.floor(q);
        for (let x = 0; x < width; x++, i += 4) {
          const a = left[x],
            b = right[x],
            t = tx[x];
          const north = pixels[u + a] * (1 - t) + pixels[u + b] * t;
          const south = pixels[v + a] * (1 - t) + pixels[v + b] * t;
          const n = Math.round(north * (1 - ty) + south * ty);
          d[i] = d[i + 1] = d[i + 2] = n < 4 ? 0 : n;
          d[i + 3] = 255;
        }
      }
      g.putImageData(im, 0, top);
    }
    return c;
  }
  // Erode/dilate *coverage*, not the source photo. A sliding min/max
  // preserves antialiasing and a bounded strip keeps large masks practical.
  function offsetMask(src, pixels) {
    check(
      Number.isInteger(pixels) && pixels !== 0 && Math.abs(pixels) <= 32,
      'Use a mask offset of 1–32 pixels, negative to contract.'
    );
    const w = src.width,
      h = src.height,
      r = Math.abs(pixels),
      grow = pixels > 0;
    const input = src instanceof HTMLCanvasElement ? src : surface(src);
    const out = canvas(w, h),
      g = out.getContext('2d');
    const q = new Int32Array(Math.max(w, h));
    const values = new Uint8Array(q.length),
      filtered = new Uint8Array(q.length);
    // Ignore out-of-image samples. Selecting up to a photo border need not
    // leave an artificial frame there after an inset.
    function filter(n) {
      let a = 0,
        b = 0,
        next = 0;
      for (let i = 0; i < n; i++) {
        const last = Math.min(i + r, n - 1);
        for (; next <= last; next++) {
          const v = values[next];
          while (b > a && (grow ? values[q[b - 1]] <= v : values[q[b - 1]] >= v)) b--;
          q[b++] = next;
        }
        if (q[a] < i - r) a++;
        filtered[i] = values[q[a]];
      }
    }
    const read = input.getContext('2d', { willReadFrequently: true });
    const rows = Math.min(384, Math.max(48, Math.floor(1e6 / w)));
    let nonempty = false;
    for (let top = 0; top < h; top += rows) {
      const height = Math.min(h - top, rows),
        y0 = Math.max(0, top - r);
      const n = Math.min(h, top + height + r) - y0;
      const a = read.getImageData(0, y0, w, n).data;
      const block = g.createImageData(w, height);
      const buf = new Uint8Array(w * n);
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < w; x++) values[x] = a[4 * (y * w + x)];
        filter(w);
        buf.set(filtered.subarray(0, w), y * w);
      }
      for (let x = 0; x < w; x++) {
        for (let y = 0; y < n; y++) values[y] = buf[y * w + x];
        filter(n);
        for (let y = 0; y < height; y++) {
          const k = 4 * (w * y + x),
            v = filtered[top - y0 + y];
          if (v) nonempty = true;
          block.data[k] = block.data[k + 1] = block.data[k + 2] = v;
          block.data[k + 3] = 255;
        }
      }
      g.putImageData(block, 0, top);
    }
    if (input !== src) P.release(input);
    if (!nonempty) {
      P.release(out);
      throw Error('This would remove the entire selection. Try a smaller trim.');
    }
    return out;
  }
  // Use the local foreground and background colors to estimate coverage along a
  // rough selection. Confident interiors and flat-color areas keep their alpha.
  // Read a strip plus a halo at a time, even on the original photo's pixel grid.
  function refineMask(photo, src, radius) {
    const w = photo.width,
      h = photo.height;
    const r = radius ?? clamp(Math.round(Math.max(w, h) / 160), 7, 24);
    check(Number.isInteger(r) && r >= 2 && r <= 32, 'Edge search radius must be 2–32 pixels.');
    const out = maskSurface(src, w, h),
      g = out.getContext('2d', { willReadFrequently: true });
    const rows = Math.min(360, Math.max(32, Math.floor(500000 / w)));
    const strip = canvas(w, Math.min(rows + 2 * r, h), { willReadFrequently: true }),
      reader = strip.getContext('2d');
    let carry;
    const cols = new Float64Array(w * 8);
    const sum = new Float64Array(8);
    for (let top = 0; top < h; top += rows) {
      const height = Math.min(rows, h - top),
        y0 = Math.max(0, top - r),
        y1 = Math.min(top + height + r, h),
        n = y1 - y0;
      const mask = g.getImageData(0, y0, w, n).data;
      // Halo samples must be original, including on an already written row.
      if (carry) mask.set(carry);
      if (top + height < h) {
        const next = (top + height - y0) * 4 * w;
        carry = mask.slice(next - r * w * 4, next);
      }
      let i = 4;
      while (i < mask.length && mask[i] === mask[0]) i += 4;
      if (i === mask.length) continue;
      reader.clearRect(0, 0, w, n);
      reader.drawImage(photo, 0, y0, w, n, 0, 0, w, n);
      const rgb = reader.getImageData(0, 0, w, n).data;
      // Each side contributes its color sum and weight. Source alpha matters:
      // a transparent sticker margin isn't evidence of a black background.
      function addRow(y, sign) {
        for (let x = 0, k = y * w * 4; x < w; x++, k += 4) {
          const i = x * 8;
          const alpha = rgb[k + 3] * sign;
          const f = mask[k] * alpha,
            b = (255 - mask[k]) * alpha;
          cols[i] += f;
          cols[i + 1] += f * rgb[k];
          cols[i + 2] += f * rgb[k + 1];
          cols[i + 3] += f * rgb[k + 2];
          cols[i + 4] += b;
          cols[i + 5] += b * rgb[k];
          cols[i + 6] += b * rgb[k + 1];
          cols[i + 7] += b * rgb[k + 2];
        }
      }
      function addColumn(x, sign) {
        for (let i = 0; i < 8; i++) sum[i] += cols[8 * x + i] * sign;
      }
      cols.fill(0);
      const result = g.createImageData(w, height);
      const start = top - y0;
      for (let i = 0; i < Math.min(n, start + r); i++) addRow(i, 1);
      for (let y = start; y < start + height; y++) {
        if (y > r) addRow(y - r - 1, -1);
        if (y + r < n) addRow(y + r, 1);
        sum.fill(0);
        for (let i = 0; i < Math.min(w, r); i++) addColumn(i, 1);
        for (let x = 0; x < w; x++) {
          if (x > r) addColumn(x - r - 1, -1);
          if (x + r < w) addColumn(x + r, 1);
          const k = (y * w + x) * 4;
          let v = mask[k];
          const f = sum[0],
            b = sum[4];
          if (f && b && rgb[k + 3]) {
            const mix = Math.min(f, b) / (f + b);
            if (mix > 0.18) {
              const red = sum[5] / b,
                green = sum[6] / b,
                blue = sum[7] / b;
              const dr = sum[1] / f - red,
                dg = sum[2] / f - green,
                db = sum[3] / f - blue;
              const contrast = dr * dr + dg * dg + db * db;
              if (contrast > 900) {
                const t =
                  ((rgb[k] - red) * dr + (rgb[k + 1] - green) * dg + (rgb[k + 2] - blue) * db) / contrast;
                const estimate = clamp((t - 0.08) / 0.84, 0, 1);
                const t1 = clamp(t, 0, 1);
                // Don't erase an unrelated color (such as a white glint in a
                // dark frame) merely because it projects beyond the background.
                const err =
                  (rgb[k] - red - t1 * dr) ** 2 +
                  (rgb[k + 1] - green - t1 * dg) ** 2 +
                  (rgb[k + 2] - blue - t1 * db) ** 2;
                const influence = Math.min(
                  1,
                  (mix - 0.18) / 0.135,
                  (contrast - 900) / 3600,
                  3600 / Math.max(1, err)
                );
                // Resist small changes; this is meant to fix a missed boundary,
                // not turn faint texture into new holes in a plausible edge.
                const diff = estimate * 255 - v;
                const update = Math.max(0, (Math.abs(diff) - 22) / (255 - 22)) * 255;
                v = Math.round(v + Math.sign(diff) * influence * update);
              }
            }
          }
          const j = k - start * w * 4;
          result.data[j] = result.data[j + 1] = result.data[j + 2] = v;
          result.data[j + 3] = 255;
        }
      }
      g.putImageData(result, 0, top);
    }
    P.release(strip);
    return out;
  }
  function invert(src, w = src.width, h = src.height) {
    const c = maskSurface(src, w, h),
      im = rgba(c),
      p = im.data;
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = 255 - p[i];
    return put(c, im);
  }
  function paintMask(existing, layer, op, input = null) {
    const { sw: w, sh: h } = layer;
    const mode = op.mode || 'replace';
    check(['add', 'subtract', 'replace'].includes(mode), 'Use replace, add or subtract for a mask.');
    const c = mode !== 'replace' && existing ? maskSurface(existing, w, h) : solid(w, h);
    const g = c.getContext('2d'),
      fill = mode === 'subtract' ? '#000000' : '#ffffff';
    if (input) {
      if (mode === 'replace') {
        P.release(c);
        return grayscale(input, w, h);
      }
      const a = maskAlpha(input, w, h, mode === 'add' ? [255, 255, 255] : [0, 0, 0]);
      g.drawImage(a, 0, 0);
      P.release(a);
    } else if (op.rect) {
      const r = rect(op.rect);
      g.fillStyle = fill;
      g.fillRect(r.x * w, r.y * h, r.w * w, r.h * h);
    } else {
      const pts = op.points;
      check(
        Array.isArray(pts) && pts.length && pts.length <= 50000,
        'Provide a brush path, a rectangular region, or a mask image.'
      );
      for (const p of pts) {
        number(p.x, 'point x', 0, 1);
        number(p.y, 'point y', 0, 1);
      }
      if (op.closed) {
        check(pts.length >= 3, 'Draw a loop around a region.');
        g.fillStyle = fill;
        g.beginPath();
        for (const p of pts) g.lineTo(p.x * w, p.y * h);
        g.closePath();
        g.fill();
      } else P.brush(g, { points: pts, color: fill, radius: number(op.radius, 'radius', 0.1, 16384) }, w, h);
    }
    return c;
  }
  // A color wand that matches only *connected* pixels, with a single flat queue.
  function wand(image, p, tolerance) {
    const { width: w, height: h } = image,
      c = surface(image),
      im = rgba(c),
      d = im.data;
    const idx = clamp(Math.floor(p.y * h), 0, h - 1) * w + clamp(Math.floor(p.x * w), 0, w - 1);
    const mark = new Uint8Array(w * h),
      queue = new Uint32Array(w * h);
    const r = d[idx * 4],
      g = d[idx * 4 + 1],
      b = d[idx * 4 + 2],
      a = d[idx * 4 + 3],
      limit = tolerance * tolerance * 3;
    let size = 0;
    function visit(k) {
      if (mark[k]) return;
      const i = k * 4;
      mark[k] = 1;
      if ((d[i] - r) ** 2 + (d[i + 1] - g) ** 2 + (d[i + 2] - b) ** 2 + (d[i + 3] - a) ** 2 <= limit) {
        queue[size++] = k;
        mark[k] = 2;
      }
    }
    visit(idx);
    for (let head = 0; head < size; head++) {
      const k = queue[head],
        x = k % w;
      if (x > 0) visit(k - 1);
      if (x < w - 1) visit(k + 1);
      if (k >= w) visit(k - w);
      if (k < w * (h - 1)) visit(k + w);
    }
    for (let j = 0; j < mark.length; j++) {
      const a = j * 4;
      d[a] = d[a + 1] = d[a + 2] = mark[j] === 2 ? 255 : 0;
      d[a + 3] = 255;
    }
    return put(c, im);
  }
  function constrain(c, region, w = c.width, h = c.height) {
    const out = maskSurface(c, w, h);
    if (region.w === 1 && region.h === 1) return out;
    const g = out.getContext('2d');
    g.save();
    g.beginPath();
    g.rect(0, 0, w, h);
    g.rect(region.x * w, region.y * h, region.w * w, region.h * h);
    g.fillStyle = '#000';
    g.fill('evenodd');
    g.restore();
    return out;
  }
  function maskBox(c, threshold = 1) {
    const { width: w, height: h } = c,
      g = c.getContext('2d');
    let x0 = w,
      y0 = h,
      x1 = -1,
      y1 = -1;
    // Bound readback size, especially when the user selected one small
    // sticker in a multi-megapixel photo.
    const rows = Math.max(1, Math.floor((1024 * 1024) / w));
    for (let top = 0; top < h; top += rows) {
      const stop = Math.min(h, top + rows);
      const d = g.getImageData(0, top, w, stop - top).data;
      for (let y = top, i = 0; y < stop; y++)
        for (let x = 0; x < w; x++, i += 4) {
          if (d[i] < threshold) continue;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    }
    check(x1 >= 0, 'Nothing selected. Add a point or brush over the part to keep.');
    return { x: x0 / w, y: y0 / h, w: (x1 + 1 - x0) / w, h: (y1 + 1 - y0) / h };
  }
  // A seam can run between two side-by-side pieces. Neither one's pixel
  // bounds contain both banks of that join. Give the selected stack a stable,
  // upright, pixel-aligned brush plane, without flattening or adding a layer.
  function stackPlane(scene, ids, owner) {
    check(
      Array.isArray(ids) && ids.length > 1 && ids.includes(owner) && new Set(ids).size === ids.length,
      'Choose the visible layers that meet at this seam.'
    );
    const layers = ids.map((id) => P.find(scene, id));
    check(
      layers.every((l) => l.visible),
      'Show every source layer before blending.'
    );
    const b = bounds(layers),
      x = Math.floor(b.x),
      y = Math.floor(b.y);
    const width = Math.ceil(b.x + b.width) - x,
      height = Math.ceil(b.y + b.height) - y;
    const [sw, sh] = P.boundedSize(width, height, 4096);
    return {
      id: owner,
      x: x + width / 2,
      y: y + height / 2,
      width,
      height,
      sw,
      sh,
      crop: full,
      rotation: 0,
      flipX: false,
      flipY: false,
      locked: false,
      visible: true,
      opacity: 1,
      stack: ids,
    };
  }
  function maskLayer(scene) {
    const m = scene.mask;
    return m.space === 'stack' ? stackPlane(scene, m.sources, m.id) : P.find(scene, m.id);
  }
  function toSourceComposite(scene, layer, renderer, ids) {
    const { sw: w, sh: h, crop: r } = layer;
    const c = canvas(w, h),
      g = c.getContext('2d');
    g.translate((r.x + r.w / 2) * w, (r.y + r.h / 2) * h);
    g.scale((signX(layer) * w * r.w) / layer.width, (signY(layer) * h * r.h) / layer.height);
    g.rotate(-P.rad(layer.rotation));
    g.translate(-layer.x, -layer.y);
    renderer.draw(g, scene, { ids });
    return c;
  }
  function imageBox(img, r) {
    const x = Math.round(img.width * r.x),
      y = Math.round(img.height * r.y);
    const w = Math.max(1, Math.round(img.width * r.w)),
      h = Math.max(1, Math.round(img.height * r.h));
    const c = canvas(w, h);
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h);
    return c;
  }
  function trimFrame(l, r) {
    // Derive a new layer's center BEFORE changing source dimensions or applying the crop.
    const c = l.crop;
    return {
      ...world(l, { x: r.x + r.w / 2, y: r.y + r.h / 2 }),
      width: (l.width * r.w) / c.w,
      height: (l.height * r.h) / c.h,
      rotation: l.rotation,
      flipX: l.flipX,
      flipY: l.flipY,
    };
  }
  // Isolate a piece of the rendered source. Only the small new piece is materialized;
  // the donor retains its original bytes, geometry, and editable adjustments.
  function extract(img, mask, r, coverage = r) {
    const out = imageBox(img, r),
      g = out.getContext('2d'),
      a = imageBox(mask, coverage);
    const alpha = maskAlpha(a);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(alpha, 0, 0);
    P.release(alpha);
    P.release(a);
    g.globalCompositeOperation = 'source-over';
    return out;
  }
  // Copying a 400 px subject out of a 12 MP photo must not allocate three
  // more 12 MP canvases. Find an upper bound in mask space, rasterize that
  // window with the same full-image transform, then take its *exact* bounds.
  function copyWindow(img, proxy, l) {
    const { sw: w, sh: h, crop: r } = l;
    const probe = proxy instanceof HTMLCanvasElement ? proxy : surface(proxy);
    const b = maskBox(probe);
    if (probe !== proxy) P.release(probe);
    const x = Math.max(0, Math.floor((b.x - 2 / proxy.width) * w));
    const y = Math.max(0, Math.floor((b.y - 2 / proxy.height) * h));
    const x1 = Math.min(w, Math.ceil((b.x + b.w + 2 / proxy.width) * w));
    const y1 = Math.min(h, Math.ceil((b.y + b.h + 2 / proxy.height) * h));
    const c = projectMask(proxy, w, h, x, y, x1 - x, y1 - y),
      g = c.getContext('2d');
    try {
      if (r.w !== 1 || r.h !== 1) {
        g.beginPath();
        g.rect(0, 0, c.width, c.height);
        g.rect(r.x * w - x, r.y * h - y, r.w * w, r.h * h);
        g.fillStyle = '#000';
        g.fill('evenodd');
      }
      const sub = maskBox(c);
      const region = {
        x: (x + Math.round(sub.x * c.width)) / w,
        y: (y + Math.round(sub.y * c.height)) / h,
        w: Math.round(sub.w * c.width) / w,
        h: Math.round(sub.h * c.height) / h,
      };
      return { region, pixels: extract(img, c, region, sub) };
    } finally {
      P.release(c);
    }
  }
  function combineAlpha(existing, mask, subtract) {
    const c = existing ? surface(existing, mask.width, mask.height) : solid(mask.width, mask.height, 255);
    const im = rgba(c),
      p = im.data,
      a = rgba(mask).data;
    for (let i = 0; i < a.length; i += 4)
      p[i] = p[i + 1] = p[i + 2] = (p[i] * (subtract ? 255 - a[i] : a[i])) / 255;
    return put(c, im);
  }
  // Scanline flood fill rather than five queued points per opaque pixel. Each run is visited once.
  // A component is copied by spans, not just cropped to a rectangle containing other stickers.
  function components(src, region, minimum = 1) {
    const { width: w, height: h } = src,
      read = surface(src),
      pixels = rgba(read).data;
    P.release(read);
    const x0 = Math.max(0, Math.floor(region.x * w)),
      y0 = Math.max(0, Math.floor(region.y * h));
    const x1 = Math.min(w, Math.ceil((region.x + region.w) * w)),
      y1 = Math.min(h, Math.ceil((region.y + region.h) * h));
    const opaque = (x, y) => pixels[4 * (y * w + x) + 3] > 0,
      results = [];
    let total = 0;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        if (!opaque(x, y)) continue;
        let left = x,
          right = x,
          top = y,
          bottom = y,
          area = 0;
        const spans = [];
        function run(xx, yy) {
          let a = xx,
            b = xx;
          while (a > x0 && opaque(a - 1, yy)) a--;
          while (b + 1 < x1 && opaque(b + 1, yy)) b++;
          check(++total <= 1e6, 'Too many tiny edges. Erase stray marks before splitting.');
          for (let j = a; j <= b; j++) pixels[4 * (yy * w + j) + 3] = 0;
          left = Math.min(left, a);
          right = Math.max(right, b);
          top = Math.min(top, yy);
          bottom = Math.max(bottom, yy);
          area += b - a + 1;
          spans.push(a, b, yy);
          return b;
        }
        run(x, y);
        for (let t = 0; t < spans.length; t += 3) {
          for (const yy of [spans[t + 2] - 1, spans[t + 2] + 1]) {
            if (yy < y0 || yy >= y1) continue;
            for (let x = spans[t]; x <= spans[t + 1]; x++) if (opaque(x, yy)) x = run(x, yy);
          }
        }
        if (area < minimum) continue;
        check(results.length < 180, 'More than 180 pieces. Crop the sheet or remove dust first.');
        const r = { x: left / w, y: top / h, w: (right - left + 1) / w, h: (bottom - top + 1) / h };
        const out = canvas(right - left + 1, bottom - top + 1),
          g = out.getContext('2d');
        g.fillStyle = '#fff';
        for (let t = 0; t < spans.length; t += 3)
          g.fillRect(spans[t] - left, spans[t + 2] - top, spans[t + 1] - spans[t] + 1, 1);
        g.globalCompositeOperation = 'source-in';
        g.drawImage(src, -left, -top);
        g.globalCompositeOperation = 'source-over';
        results.push({ image: out, region: r });
      }
    return results;
  }
  function abort(signal) {
    if (signal?.aborted) throw new Error('Cancelled.');
  }
  class Analysis {
    constructor() {
      this.native = window.PeelNative;
      this.tools = window.PeelTools;
      this.current = null;
      this.last = null;
      this.features = null;
      this.hint = () => {};
      this.picker = 'auto';
      this.trace = [];
    }
    async status() {
      const basic = this.picker === 'basic';
      const available = await this.native?.capabilities?.().catch(() => null);
      const apple = basic ? { ...available, segment: false, foreground: false } : available;
      const web = await this.tools?.status?.({ builtin: basic }).catch(() => null);
      const picker = basic ? 'basic' : apple?.[this.picker] ? this.picker : apple?.picker;
      return (this.features = {
        apple: apple || {},
        web: web || {},
        picker,
        segment: apple?.segment
          ? picker === 'pocket'
            ? 'MobileSAM'
            : 'Apple Vision'
          : web?.methods?.segment,
        foreground: apple?.foreground ? 'Apple Vision' : web?.methods?.foreground,
        repair: web?.methods?.repair,
        seam: web?.methods?.seam,
      });
    }
    reset({ keepPreview = false } = {}) {
      this.current?.abort();
      this.current = null;
      // On iOS a second downsample of the same JPEG can change edge pixels.
      // Keep one encoded input between tool visits, not a canvas, embedding,
      // prompt or mask. Background, document changes and cancellation drop it.
      const saved = keepPreview && this.last?.url ? this.last : null;
      this.last = saved
        ? { key: saved.key, id: P.uid(), width: saved.width, height: saved.height, url: saved.url }
        : null;
      this.tools?.reset?.();
      this.native?.reset?.(!!saved && this.features?.picker === 'pocket')?.catch?.(() => {});
    }
    pointLimit(box) {
      const f = this.features;
      if (!f?.apple?.segment) return f?.web?.caps?.points || 128;
      return f.picker === 'pocket' ? (box ? 7 : 9) : box ? 11 : 13;
    }
    async analyze(layer, op, renderer) {
      const kind = op.op,
        points = op.points || [],
        box = op.box ? rect(op.box) : null;
      if (kind === 'segment') {
        check(
          Array.isArray(points) && (box || points.length > 0),
          'Tap inside a subject, or draw a box around it.'
        );
        for (const p of points) {
          number(p.x, 'x', 0, 1);
          number(p.y, 'y', 0, 1);
          check(p.sign === 1 || p.sign === -1, 'Point needs sign 1 or -1.');
        }
        check(box || points[0].sign === 1, 'Start with a positive point.');
      }
      const ctrl = new AbortController();
      this.current = ctrl;
      const signal = ctrl.signal;
      try {
        const f = this.features || (await this.status());
        abort(signal);
        const key = layerPixelsKeyForAnalysis(layer);
        if (this.last?.key !== key) {
          const [width, height] = P.boundedSize(layer.sw, layer.sh, 1536);
          this.last = { key, id: P.uid(), width, height };
        }
        const cache = this.last,
          { width, height } = cache;
        let method;
        const extras = [];
        const choices = op.alternatives ?? (kind === 'foreground' || !!box);
        const opts = {
          sourceId: cache.id,
          signal,
          builtin: f.picker === 'basic',
          onProgress: this.hint,
          onMethod: (v) => {
            method = v;
          },
        };
        if (choices) opts.onAlternatives = (more) => extras.push(...more);
        if (op.quality !== undefined)
          check(
            kind === 'segment' && ['fast', 'accurate'].includes(op.quality),
            'Use fast or accurate for a subject pick.'
          );
        if (op.quality === 'accurate')
          check(f.picker === 'vision', 'Detailed refinement requires the Apple Vision picker.');
        let result;
        if (f.apple[kind]) {
          const limit = this.pointLimit(!!box);
          check(points.length <= limit, 'Point limit reached. Continue with the refine brush.');
          this.hint('Selecting with ' + f[kind] + '…');
          if (!cache.url) {
            const proxy = surface(renderer.pixels(layer), width, height);
            try {
              cache.url = P.outputURL(proxy);
            } finally {
              P.release(proxy);
            }
          }
          const data = await this.native.analyze({
            kind,
            sourceId: cache.id,
            image: cache.url,
            points,
            box,
            alternatives: choices,
            picker: f.picker,
            quality: op.quality || 'fast',
          });
          method = f[kind] + (op.quality === 'accurate' ? ' · Detailed' : '');
          abort(signal);
          const urls = Array.isArray(data) ? data : [data];
          result = await P.decode(urls[0]);
          for (const url of urls.slice(1, 4)) {
            abort(signal);
            extras.push(await P.decode(url));
          }
        } else {
          check(this.tools && f.web[kind], 'No local selector is ready. Draw a mask with the brush.');
          this.hint('Selecting with ' + (f[kind] || 'local tools') + '…');
          const src = (cache.src ??= surface(renderer.pixels(layer), width, height));
          result =
            kind === 'foreground'
              ? await this.tools.foreground(src, opts)
              : await this.tools.segment(src, points, box, opts);
        }
        abort(signal);
        const clean = kind === 'segment' ? confidentIslands(result) : result;
        // The provider saw at most 1536 px. Expanding every tap into a
        // 12 MP PNG would buy no detail and tax the UI, history and autosave.
        const c = grayscale(clean, width, height, true);
        if (clean !== result) P.release(clean);
        P.release(result);
        maskBox(c, 32);
        if (extras.length) {
          c.alternatives = extras.map((img) => {
            const selection = kind === 'segment' ? confidentIslands(img) : img;
            const alt = grayscale(selection, width, height, true);
            if (selection !== img) P.release(selection);
            P.release(img);
            return alt;
          });
        }
        this.trace.push({ op: kind, method });
        if (this.trace.length > 100) this.trace.shift();
        return c;
      } finally {
        if (this.current === ctrl) this.current = null;
      }
    }
    async repair(kind, image, mask) {
      const ctrl = new AbortController();
      this.current = ctrl;
      try {
        const f = this.features || (await this.status());
        check(this.tools && f.web[kind], 'Local repair is unavailable.');
        this.hint((f[kind] || 'Repairing') + '…');
        const methods = new Set();
        const out = await this.tools[kind](image, mask, {
          sourceId: P.uid(),
          signal: ctrl.signal,
          builtin: f.picker === 'basic',
          onProgress: this.hint,
          rawPatch: true,
          onMethod: (v) => methods.add(v),
        });
        this.trace.push({ op: kind, method: [...methods].join(' + ') });
        if (this.trace.length > 100) this.trace.shift();
        abort(ctrl.signal);
        check(out.width === image.width && out.height === image.height, 'Repair size mismatch.');
        return out;
      } finally {
        if (this.current === ctrl) this.current = null;
      }
    }
  }
  const layerPixelsKeyForAnalysis = (l) => l.id + ':' + P.layerPixelsKey(l);
  Object.assign(P, {
    solid,
    grayscale,
    confidentIslands,
    maskSurface,
    offsetMask,
    refineMask,
    invert,
    paintMask,
    wand,
    constrain,
    maskBox,
    combineAlpha,
    imageBox,
    extract,
    copyWindow,
    trimFrame,
    components,
    stackPlane,
    maskLayer,
    toSourceComposite,
    Analysis,
  });
})();
