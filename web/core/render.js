// Drawing, thumbnails, preview, copy and export all use the same layer compositor.
(() => {
  'use strict';
  const P = window.Peel,
    { check, clamp, canvas, surface, rad, rgba, put, signX, signY, full, sceneBounds } = P;
  const fonts = {
    Anton: '400 "Anton"',
    'Archivo Black': '400 "Archivo Black"',
    'DM Sans': '700 "DM Sans"',
    Caveat: '700 "Caveat"',
    Serif: 'bold Georgia',
    Mono: 'bold monospace',
    Impact: 'bold Impact',
  };
  const shapes = ['rect', 'ellipse', 'line', 'arrow', 'star', 'polygon', 'burst', 'bubble', 'spark'];
  const fxDefaults = {
    brightness: 0,
    contrast: 0,
    saturation: 0,
    hue: 0,
    blur: 0,
    grayscale: 0,
    sepia: 0,
    grain: 0,
  };
  const effectsLimits = {
    brightness: [-100, 100],
    contrast: [-100, 100],
    saturation: [-100, 200],
    hue: [-180, 180],
    blur: [0, 48],
    grayscale: [0, 100],
    sepia: [0, 100],
    grain: [0, 100],
  };
  function fontSpec(l) {
    const [wt, ...fam] = (fonts[l.font] || fonts.Anton).split(' ');
    return (l.italic ? 'italic ' : '') + wt + ' ' + l.fontSize + 'px ' + fam.join(' ') + ',sans-serif';
  }
  const measure = canvas(2, 2).getContext('2d');
  const loadFonts = async () => {
    if (!document.fonts) return;
    await Promise.allSettled(
      Object.keys(fonts).map((font) => document.fonts.load(fontSpec({ font, fontSize: 28 })))
    );
    await document.fonts.ready;
  };
  function layout(l) {
    const ctx = measure;
    ctx.font = fontSpec(l);
    const sz = l.fontSize,
      f = ctx.measureText('Hjg'),
      pad = Math.ceil(l.outlineWidth / 2 + sz * (l.italic ? 0.2 : 0.06) + 2);
    const limit = l.wrap ? Math.max(sz * 0.35, l.wrap - 2 * pad) : Infinity;
    const lines = [];
    for (const paragraph of l.text.split('\n')) {
      if (ctx.measureText(paragraph).width <= limit) {
        lines.push(paragraph);
        continue;
      }
      let line = '';
      for (const word of paragraph.match(/\S+\s*|\s+/gu) || []) {
        if (line && ctx.measureText(line + word).width > limit) {
          lines.push(line.trimEnd());
          line = '';
        }
        if (ctx.measureText(word).width <= limit) {
          line += word;
          continue;
        }
        for (const char of word) {
          if (line && ctx.measureText(line + char).width > limit) {
            lines.push(line.trimEnd());
            line = '';
          }
          line += char;
        }
      }
      lines.push(line.trimEnd());
    }
    const metrics = lines.map((line) => ctx.measureText(line));
    const ink = Math.max(
      1,
      ...metrics.map((m) => Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight || 0))
    );
    const up = Math.ceil(
      Math.max(f.actualBoundingBoxAscent || sz * 0.8, ...metrics.map((m) => m.actualBoundingBoxAscent || 0))
    );
    const down = Math.ceil(
      Math.max(f.actualBoundingBoxDescent || sz * 0.2, ...metrics.map((m) => m.actualBoundingBoxDescent || 0))
    );
    const leading = Math.ceil(Math.max(sz * (l.lineSpacing || 1.14), up + down + 1));
    const sw = Math.ceil(Math.max(l.wrap || 0, ink + pad * 2));
    return {
      lines,
      sw,
      sh: Math.ceil(up + down + 2 * pad + (lines.length - 1) * leading),
      baseline: pad + up,
      leading,
      pad,
    };
  }
  function reflow(l, reset = false) {
    const s = layout(l);
    check(
      s.sw <= 16384 && s.sh <= 16384 && s.sw * s.sh <= 32e6,
      'The caption is too large. Add a line break or reduce the type.'
    );
    const sx = reset ? 1 : l.width / (l.sw * l.crop.w),
      sy = reset ? 1 : l.height / (l.sh * l.crop.h);
    l.width = s.sw * sx;
    l.height = s.sh * sy;
    l.sw = s.sw;
    l.sh = s.sh;
    l.crop = { ...full };
  }
  function paintText(ctx, l) {
    const s = layout(l);
    ctx.save();
    ctx.scale(l.sw / s.sw, l.sh / s.sh);
    ctx.font = fontSpec(l);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = l.align;
    ctx.lineJoin = 'round';
    ctx.fillStyle = l.fill;
    ctx.strokeStyle = l.outline;
    ctx.lineWidth = l.outlineWidth || 1;
    const x = l.align === 'center' ? s.sw / 2 : l.align === 'left' ? s.pad : s.sw - s.pad;
    s.lines.forEach((str, i) => {
      const y = s.baseline + i * s.leading;
      if (l.outlineWidth > 0 && l.outline !== 'transparent') ctx.strokeText(str, x, y);
      ctx.fillText(str, x, y);
    });
    ctx.restore();
  }
  function paintShape(ctx, l) {
    const w = l.sw,
      h = l.sh,
      v = Math.min(l.strokeWidth || 0, w * 0.99, h * 0.99),
      m = v * 0.5;
    ctx.save();
    ctx.fillStyle = l.fill;
    ctx.strokeStyle = l.stroke;
    ctx.lineWidth = v || 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    switch (l.shape) {
      case 'ellipse':
        ctx.ellipse(w / 2, h / 2, w / 2 - m, h / 2 - m, 0, 0, 2 * Math.PI);
        break;
      case 'rect':
        ctx.roundRect(m, m, w - v, h - v, Math.min(l.radius || 0, (h - v) / 2, (w - v) / 2));
        break;
      case 'bubble': {
        ctx.roundRect(m, m, w - v, (h - v) * 0.8, Math.min(w, h) * 0.16);
        ctx.moveTo(w * 0.24, h * 0.79);
        ctx.lineTo(w * 0.21, h - m);
        ctx.lineTo(w * 0.44, h * 0.79);
        break;
      }
      case 'line':
        ctx.moveTo(m, h / 2);
        ctx.lineTo(w - m, h / 2);
        ctx.lineWidth = v || Math.max(1, h * 0.1);
        ctx.strokeStyle = v ? l.stroke : l.fill;
        ctx.stroke();
        ctx.restore();
        return;
      case 'arrow': {
        const t = w * 0.63;
        ctx.moveTo(m, h * 0.36);
        ctx.lineTo(t, h * 0.36);
        ctx.lineTo(t, m);
        ctx.lineTo(w - m, h * 0.5);
        ctx.lineTo(t, h - m);
        ctx.lineTo(t, h * 0.64);
        ctx.lineTo(m, h * 0.64);
        break;
      }
      default: {
        const n = l.shape === 'star' ? 10 : l.shape === 'burst' ? 36 : l.shape === 'spark' ? 8 : 6;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * 2 * Math.PI - Math.PI / 2;
          const r =
            i % 2 === 0
              ? 1
              : l.shape === 'star'
                ? 0.46
                : l.shape === 'burst'
                  ? 0.82
                  : l.shape === 'spark'
                    ? 0.22
                    : 1;
          ctx.lineTo(w / 2 + (w / 2 - m) * r * Math.cos(a), h / 2 + (h / 2 - m) * r * Math.sin(a));
        }
      }
    }
    ctx.closePath();
    ctx.fill();
    if (v > 0) ctx.stroke();
    ctx.restore();
  }
  function brush(ctx, stroke, w, h) {
    const pts = stroke.points;
    if (!pts.length) return;
    ctx.save();
    ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
    ctx.globalAlpha = stroke.opacity ?? 1;
    ctx.fillStyle = ctx.strokeStyle = stroke.color || '#ffffff';
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = 2 * stroke.radius;
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0].x * w, pts[0].y * h, stroke.radius, 0, 2 * Math.PI);
      ctx.fill();
    } else {
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length - 1; i++) {
        const a = pts[i],
          b = pts[i + 1];
        ctx.quadraticCurveTo(a.x * w, a.y * h, (a.x + b.x) * w * 0.5, (a.y + b.y) * h * 0.5);
      }
      const last = pts.at(-1);
      ctx.lineTo(last.x * w, last.y * h);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Sliding premultiplied box filter; a transparent edge must not inject black into a cutout.
  function boxBlur(data, w, h, r) {
    if (!r) return;
    const temp = new Uint8ClampedArray(data.length);
    const n = 2 * r + 1;
    function pass(src, dst, major, minor, step, stride) {
      for (let j = 0; j < minor; j++) {
        const start = j * stride;
        let R = 0,
          G = 0,
          B = 0,
          A = 0;
        for (let k = 0; k <= r; k++) {
          const i = start + Math.min(major - 1, k) * step,
            a = src[i + 3] * (k ? 1 : r + 1);
          R += a * src[i];
          G += a * src[i + 1];
          B += a * src[i + 2];
          A += a;
        }
        for (let k = 0; k < major; k++) {
          const o = start + k * step;
          dst[o] = A ? R / A : 0;
          dst[o + 1] = A ? G / A : 0;
          dst[o + 2] = A ? B / A : 0;
          dst[o + 3] = A / n;
          const p = start + Math.max(0, k - r) * step,
            q = start + Math.min(major - 1, k + r + 1) * step,
            a = src[q + 3],
            b = src[p + 3];
          R += src[q] * a - src[p] * b;
          G += src[q + 1] * a - src[p + 1] * b;
          B += src[q + 2] * a - src[p + 2] * b;
          A += a - b;
        }
      }
    }
    pass(data, temp, w, h, 4, w * 4);
    pass(temp, data, h, w, w * 4, 4);
  }
  const hasFx = (l) => !!l.effects && Object.values(l.effects).some((v) => v !== 0);
  function applyFx(c, values) {
    const fx = { ...fxDefaults, ...values };
    const im = rgba(c),
      a = im.data;
    const bright = fx.brightness * 2.55,
      contrast = (100 + fx.contrast) / 100;
    const sat = (1 + fx.saturation / 100) * (1 - fx.grayscale / 100),
      sep = fx.sepia / 100,
      grain = fx.grain * 0.95;
    const theta = rad(fx.hue),
      co = Math.cos(theta),
      si = Math.sin(theta);
    // Hue as rotation about the gray axis; 0° is exact, even on partly transparent edges.
    const A = (1 + 2 * co) / 3,
      B = (1 - co) / 3 - si / Math.sqrt(3),
      C = (1 - co) / 3 + si / Math.sqrt(3);
    let rand = 10973;
    for (let i = 0; i < a.length; i += 4) {
      if (!a[i + 3]) continue;
      const r = a[i],
        g = a[i + 1],
        b = a[i + 2];
      const y = (r * 0.2126 + g * 0.7152 + b * 0.0722) * (1 - sat);
      const rr = y + sat * (A * r + B * g + C * b),
        gg = y + sat * (C * r + A * g + B * b),
        bb = y + sat * (B * r + C * g + A * b);
      if (grain) rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
      const d = bright + 128 * (1 - contrast) + grain * (rand / 4294967295 - 0.5);
      a[i] = d + contrast * ((1 - sep) * rr + sep * (rr * 0.393 + gg * 0.769 + bb * 0.189));
      a[i + 1] = d + contrast * ((1 - sep) * gg + sep * (rr * 0.349 + gg * 0.686 + bb * 0.168));
      a[i + 2] = d + contrast * ((1 - sep) * bb + sep * (rr * 0.272 + gg * 0.534 + bb * 0.131));
    }
    if (fx.blur) boxBlur(a, c.width, c.height, Math.round(fx.blur));
    put(c, im);
  }
  function maskAlpha(src, w = src.width, h = src.height, fill = [255, 255, 255]) {
    const c = surface(src, w, h),
      im = rgba(c),
      a = im.data;
    for (let i = 0; i < a.length; i += 4) {
      const alpha = (a[i] * a[i + 3]) / 255;
      a[i] = fill[0];
      a[i + 1] = fill[1];
      a[i + 2] = fill[2];
      a[i + 3] = alpha;
    }
    return put(c, im);
  }
  function cover(ctx, l, x, y, w, h) {
    ctx.translate(x, y);
    ctx.rotate(rad(l.rotation));
    ctx.scale(w * signX(l), h * signY(l));
  }
  function layerPixelsKey(l) {
    // Deliberately exclude selection, transforms, opacity and crop: none modify source pixels.
    return JSON.stringify([
      l.type,
      l.asset,
      l.art,
      l.alpha,
      l.sw,
      l.sh,
      l.strokes,
      l.effects,
      l.text,
      l.font,
      l.fontSize,
      l.wrap,
      l.outline,
      l.outlineWidth,
      l.align,
      l.lineSpacing,
      l.italic,
      l.shape,
      l.fill,
      l.stroke,
      l.strokeWidth,
      l.radius,
    ]);
  }
  // Browsers choose different rotated-image sampling kernels. Project a
  // sticker once on the final pixel grid, interpolating *premultiplied*
  // colors so transparent edges never borrow black. Aligned images stay on
  // drawImage's exact fast path. Bound scratch space for large photographs;
  // use the browser's filtered minifier when reducing by more than 2x.
  function projectSticker(ctx, l, image) {
    const m = ctx.getTransform(),
      r = l.crop,
      w = image.width,
      h = image.height;
    if (m.b || m.c || m.a <= 0 || m.d <= 0 || w * h > 4 * 1024 * 1024) return false;
    const ax = (r.w * w) / l.width,
      ay = (r.h * h) / l.height;
    if (Math.max(ax, ay) > 2 * Math.min(m.a, m.d)) return false;
    const b = P.bounds([l]);
    const left = Math.max(0, Math.floor(b.x * m.a + m.e)),
      top = Math.max(0, Math.floor(b.y * m.d + m.f));
    const right = Math.min(ctx.canvas.width, Math.ceil((b.x + b.width) * m.a + m.e));
    const bottom = Math.min(ctx.canvas.height, Math.ceil((b.y + b.height) * m.d + m.f));
    const width = right - left,
      height = bottom - top;
    if (width < 1 || height < 1) return true;
    if (width * height > 4 * 1024 * 1024) return false;
    const source = image instanceof HTMLCanvasElement ? image : surface(image);
    const pixels = rgba(source).data;
    if (source !== image) P.release(source);
    // Blend directly into one bounded rectangle. The two Canvas backends
    // otherwise round source-over in opposite directions on soft edges.
    const data = ctx.getImageData(left, top, width, height),
      out = data.data;
    const premul = (i, ch) => Math.round((pixels[i + ch] * pixels[i + 3]) / 255);
    const cos = Math.cos(rad(l.rotation)),
      sin = Math.sin(rad(l.rotation));
    const sx = ax * signX(l),
      sy = ay * signY(l),
      cx = w * (r.x + r.w / 2) - 0.5,
      cy = h * (r.y + r.h / 2) - 0.5;
    const ix0 = Math.floor(r.x * w),
      ix1 = Math.min(w - 1, Math.ceil((r.x + r.w) * w) - 1);
    const iy0 = Math.floor(r.y * h),
      iy1 = Math.min(h - 1, Math.ceil((r.y + r.h) * h) - 1);
    const fx = 1 / Math.hypot(cos / m.a, sin / m.d),
      fy = 1 / Math.hypot(sin / m.a, cos / m.d);
    for (let row = 0, k = 0; row < height; row++) {
      const y = (top + row + 0.5 - m.f) / m.d - l.y;
      for (let col = 0; col < width; col++, k += 4) {
        const x = (left + col + 0.5 - m.e) / m.a - l.x;
        const u = x * cos + y * sin,
          v = y * cos - x * sin;
        const coverage =
          clamp((l.width / 2 - Math.abs(u)) * fx + 0.5, 0, 1) *
          clamp((l.height / 2 - Math.abs(v)) * fy + 0.5, 0, 1);
        if (!coverage) continue;
        const px = clamp(cx + u * sx, ix0, ix1),
          py = clamp(cy + v * sy, iy0, iy1);
        const x0 = Math.floor(px),
          y0 = Math.floor(py),
          tx = px - x0,
          ty = py - y0;
        const a = 4 * (y0 * w + x0),
          b = x0 === ix1 ? a : a + 4,
          c = y0 === iy1 ? a : a + w * 4,
          d = c + b - a;
        const wa = (1 - tx) * (1 - ty),
          wb = tx * (1 - ty),
          wc = (1 - tx) * ty,
          wd = tx * ty;
        const alpha = wa * pixels[a + 3] + wb * pixels[b + 3] + wc * pixels[c + 3] + wd * pixels[d + 3];
        const src = alpha * coverage * l.opacity;
        if (!src) continue;
        const dst = out[k + 3] * (1 - src / 255),
          sum = src + dst;
        const alphaByte = Math.round(sum);
        if (!alphaByte) continue;
        for (let ch = 0; ch < 3; ch++) {
          const color = wa * premul(a, ch) + wb * premul(b, ch) + wc * premul(c, ch) + wd * premul(d, ch);
          const straight = (color * 255 * coverage * l.opacity + dst * out[k + ch]) / sum;
          // Quantize once. In particular a channel at alpha 1 must not be
          // rounded down by one backend and up by the other.
          out[k + ch] = Math.round((Math.round((straight * alphaByte) / 255) * 255) / alphaByte);
        }
        out[k + 3] = alphaByte;
      }
    }
    ctx.putImageData(data, left, top);
    return true;
  }
  class Renderer {
    constructor(assets) {
      this.assets = assets;
      this.cache = new Map();
      this.size = 0;
      this.tintCache = null;
      this.probe = canvas(1, 1, { willReadFrequently: true });
    }
    clear() {
      this.cache.clear();
      this.size = 0;
      this.tintCache = null;
    }
    remember(k, v) {
      while (this.cache.size && (this.size + v.width * v.height > 30e6 || this.cache.size >= 56)) {
        const first = this.cache.keys().next().value,
          old = this.cache.get(first);
        this.size -= old.width * old.height;
        this.cache.delete(first);
      }
      this.size += v.width * v.height;
      this.cache.set(k, v);
      return v;
    }
    pixels(l) {
      const base = l.asset || l.art;
      if (base && !l.alpha && !l.strokes.length && !hasFx(l)) return this.assets.image(base);
      const key = layerPixelsKey(l);
      if (this.cache.has(key)) {
        const result = this.cache.get(key);
        this.cache.delete(key);
        this.cache.set(key, result);
        return result;
      }
      const c = canvas(l.sw, l.sh),
        g = c.getContext('2d');
      if (base) g.drawImage(this.assets.image(base), 0, 0, l.sw, l.sh);
      else if (l.type === 'caption') paintText(g, l);
      else if (l.type === 'shape') paintShape(g, l);
      for (const stroke of l.strokes) brush(g, stroke, l.sw, l.sh);
      if (hasFx(l)) applyFx(c, l.effects);
      if (l.alpha) {
        const a = maskAlpha(this.assets.image(l.alpha), l.sw, l.sh);
        g.save();
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(a, 0, 0);
        g.restore();
        P.release(a);
      }
      return this.remember(key, c);
    }
    hit(l, pt) {
      if (!l.visible || l.opacity <= 0 || !P.contains(l, pt)) return false;
      if (l.type === 'caption') return true;
      const p = P.source(l, pt),
        g = this.probe.getContext('2d'),
        s = this.pixels(l);
      g.clearRect(0, 0, 1, 1);
      g.drawImage(s, Math.floor(p.x * l.sw), Math.floor(p.y * l.sh), 1, 1, 0, 0, 1, 1);
      return g.getImageData(0, 0, 1, 1).data[3] > 10;
    }
    tint(mask) {
      if (this.tintCache?.id !== mask.asset) {
        if (this.tintCache) P.release(this.tintCache.canvas);
        const src = this.assets.image(mask.asset);
        this.tintCache = { id: mask.asset, canvas: maskAlpha(src, src.width, src.height, [50, 243, 208]) };
      }
      return this.tintCache.canvas;
    }
    drawLayer(g, l, src = null, opacity = l.opacity) {
      const image = src || this.pixels(l),
        c = l.crop;
      g.save();
      g.globalAlpha *= opacity;
      cover(g, l, l.x, l.y, 1, 1);
      g.drawImage(
        image,
        c.x * image.width,
        c.y * image.height,
        c.w * image.width,
        c.h * image.height,
        -l.width / 2,
        -l.height / 2,
        l.width,
        l.height
      );
      g.restore();
    }
    draw(g, scene, { ids, viewport, preview = false, mask = null, skip, portable = false } = {}) {
      for (const l of scene.layers) {
        if (!l.visible || skip === l.id || (ids && !ids.includes(l.id))) continue;
        if (viewport && !P.intersects(viewport, P.bounds([l]))) continue;
        if (portable && (l.rotation || l.type === 'caption') && projectSticker(g, l, this.pixels(l)))
          continue;
        this.drawLayer(g, l);
      }
      if (preview && scene.mask) {
        const l = P.maskLayer(scene);
        if (l) this.drawLayer(g, l, mask || this.tint(scene.mask), 0.55);
      }
    }
    output(scene, o = {}) {
      const area = o.area || 'all';
      check(['all', 'selection', 'frame'].includes(area), 'Unknown export area.');
      const box = o.bounds || sceneBounds(scene, area);
      let zoom = o.scale === undefined ? 1 : P.number(o.scale, 'scale', 0.00001, 32);
      if (o.maxEdge)
        zoom = Math.min(zoom, P.number(o.maxEdge, 'maxEdge', 1, 16384) / Math.max(box.width, box.height));
      const w = Math.max(1, Math.round(box.width * zoom)),
        h = Math.max(1, Math.round(box.height * zoom));
      // Exports are read back immediately. A CPU readback surface also avoids
      // path-dependent ±1 channel rounding in WebKit's rotated compositing.
      const c = canvas(w, h, { willReadFrequently: true }),
        g = c.getContext('2d');
      if (o.background || o.kind === 'jpeg') {
        g.fillStyle = P.color(o.background || '#ffffff');
        g.fillRect(0, 0, w, h);
      }
      g.imageSmoothingQuality = zoom < 1 ? 'high' : 'low';
      g.scale(w / box.width, h / box.height);
      g.translate(-box.x, -box.y);
      this.draw(g, scene, {
        ids: o.ids || (area === 'selection' ? scene.selection : null),
        preview: o.kind === 'preview',
        portable: !o.maxEdge && o.kind !== 'preview',
      });
      return c;
    }
  }
  Object.assign(P, {
    Renderer,
    layerPixelsKey,
    fonts,
    shapes,
    effectsLimits,
    fxDefaults,
    loadFonts,
    reflow,
    paintText,
    paintShape,
    brush,
    boxBlur,
    maskAlpha,
  });
})();
