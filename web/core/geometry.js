// Centered transforms; crops & prompts are always expressed in upright, original image space.
(() => {
  'use strict';
  const P = (window.Peel = {});
  const rad = (t) => (t * Math.PI) / 180;
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const copy = (value) => structuredClone(value);
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  function number(v, label = 'value', min = -1e7, max = 1e7) {
    check(
      typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
      'Invalid ' + label + ' (expected ' + min + ' to ' + max + ').'
    );
    return v;
  }
  function color(v) {
    check(
      typeof v === 'string' &&
        (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || v === 'transparent'),
      'Use a hex color such as #ffe694.'
    );
    return v;
  }
  function rect(r) {
    check(
      r &&
        ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(r[k])) &&
        r.x >= 0 &&
        r.y >= 0 &&
        r.w > 0 &&
        r.h > 0 &&
        r.x + r.w <= 1.0000001 &&
        r.y + r.h <= 1.0000001,
      'Rectangle must be inside the source (0–1).'
    );
    return { x: r.x, y: r.y, w: r.w, h: r.h };
  }
  const uid = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => x.toString(16).padStart(2, '0')).join('');
  const full = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });
  const signX = (l) => (l.flipX ? -1 : 1),
    signY = (l) => (l.flipY ? -1 : 1);
  function rotate(x, y, degrees) {
    const t = rad(degrees),
      s = Math.sin(t),
      c = Math.cos(t);
    return { x: c * x - s * y, y: s * x + c * y };
  }
  function corners(l) {
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => {
      const pt = rotate((a * l.width) / 2, (b * l.height) / 2, l.rotation || 0);
      return { x: l.x + pt.x, y: l.y + pt.y };
    });
  }
  function source(l, p) {
    const a = rotate(p.x - l.x, p.y - l.y, -l.rotation),
      c = l.crop || full;
    return {
      x: c.x + ((a.x * signX(l)) / l.width + 0.5) * c.w,
      y: c.y + ((a.y * signY(l)) / l.height + 0.5) * c.h,
    };
  }
  function world(l, p) {
    const c = l.crop || full;
    const a = rotate(
      ((p.x - c.x) / c.w - 0.5) * l.width * signX(l),
      ((p.y - c.y) / c.h - 0.5) * l.height * signY(l),
      l.rotation
    );
    return { x: l.x + a.x, y: l.y + a.y };
  }
  function setCrop(l, region) {
    const c = l.crop || full,
      r = rect(region);
    const mid = world(l, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
    Object.assign(l, mid, { width: (l.width * r.w) / c.w, height: (l.height * r.h) / c.h, crop: r });
  }
  function contains(l, p) {
    const a = source(l, p),
      c = l.crop || full;
    return a.x >= c.x && a.x < c.x + c.w && a.y >= c.y && a.y < c.y + c.h;
  }
  const intersects = (a, b) =>
    a.x < b.x + b.width && a.y < b.y + b.height && a.x + a.width > b.x && a.y + a.height > b.y;
  function boxOf(pts) {
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const p of pts) {
      left = Math.min(left, p.x);
      top = Math.min(top, p.y);
      right = Math.max(right, p.x);
      bottom = Math.max(bottom, p.y);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  }
  function bounds(ls) {
    check(ls.length, 'Nothing selected.');
    return boxOf(ls.flatMap(corners));
  }
  const centerOf = (f) => ({ x: f.x + f.width / 2, y: f.y + f.height / 2 });
  const centered = (f) => ({ ...f, ...centerOf(f), rotation: 0 });
  function sceneBounds(scene, target = 'all') {
    const layers = scene.layers.filter(
      (l) => l.visible && (target !== 'selection' || scene.selection.includes(l.id))
    );
    if (target === 'frame' || (target === 'all' && !layers.length)) return { ...scene.frame };
    return bounds(layers);
  }
  function canvas(w, h, opts = {}) {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    check(
      Number.isFinite(w * h) && w <= 16384 && h <= 16384 && w * h <= 48e6,
      'That canvas is too large. Use a smaller export size or a tighter frame.'
    );
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    check(c.getContext('2d', opts), 'This device is short on canvas memory. Close an unused document.');
    return c;
  }
  function surface(src, w = src.width, h = src.height) {
    const out = canvas(w, h);
    out.getContext('2d').drawImage(src, 0, 0, out.width, out.height);
    return out;
  }
  function boundedSize(w, h, longest) {
    const scale = Math.min(1, longest / Math.max(w, h));
    return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
  }
  function outputURL(c, type = 'png', quality = 0.94) {
    const url = c.toDataURL('image/' + type, quality);
    check(
      url.startsWith('data:image/' + type + ';base64,') && url.length > 50,
      'Could not encode this canvas. Reduce its dimensions.'
    );
    return url;
  }
  function rgba(c) {
    return c.getContext('2d').getImageData(0, 0, c.width, c.height);
  }
  function put(c, im) {
    c.getContext('2d').putImageData(im, 0, 0);
    return c;
  }
  function release(c) {
    if (c instanceof HTMLCanvasElement) c.width = c.height = 1;
  }
  const rasterURL = /^data:image\/(?:png|jpeg|webp|gif|avif|bmp|heic|heif);base64,/i;
  async function decode(url) {
    check(typeof url === 'string' && rasterURL.test(url), 'This is not an embedded raster image.');
    const img = new Image();
    const pending = new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Image could not be decoded. Try a PNG or JPEG.'));
    });
    img.src = url;
    await pending;
    check(
      img.naturalWidth > 0 && img.naturalHeight > 0 && img.naturalWidth * img.naturalHeight <= 64e6,
      'That source exceeds 64 megapixels.'
    );
    return img;
  }
  function asURL(file) {
    return new Promise((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = () => fail(new Error('Could not read ' + file.name));
      r.readAsDataURL(file);
    });
  }
  function dataToBlob(url) {
    const [head, str] = url.split(','),
      strData = atob(str),
      bytes = new Uint8Array(strData.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = strData.charCodeAt(i);
    return new Blob([bytes], { type: head.slice(5).split(';')[0] });
  }
  function bytesTextURL(url) {
    return new TextDecoder().decode(
      Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    );
  }
  Object.assign(P, {
    rad,
    clamp,
    copy,
    check,
    number,
    color,
    rect,
    uid,
    full,
    signX,
    signY,
    rotate,
    corners,
    source,
    world,
    setCrop,
    contains,
    intersects,
    boxOf,
    bounds,
    centerOf,
    centered,
    sceneBounds,
    canvas,
    surface,
    boundedSize,
    outputURL,
    rgba,
    put,
    release,
    rasterURL,
    decode,
    asURL,
    dataToBlob,
    bytesTextURL,
  });
})();
