// Viewport-sized backing store. A gesture is rebased from pointer-down on every frame.
// Only the release commits; navigation never participates in document undo.
(() => {
  'use strict';
  const P = window.Peel,
    {
      check,
      clamp,
      copy,
      full,
      boxOf,
      bounds,
      centerOf,
      corners,
      rotate,
      world,
      source,
      contains,
      intersects,
      chosen,
      find,
      rad,
    } = P;
  const tone = (l) =>
    !l ? '#ffaacc' : l.type === 'caption' ? '#bcf982' : l.type === 'shape' ? '#ffcf75' : '#bbabff';
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const between = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const angle = (a, b) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  const norm = (p) => ({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) });
  const dragBox = (a, b) => boxOf([a, b]);
  // A prompt can start in the margin. Project and clamp both corners to
  // the same visible source box for preview and commit, even after a flip.
  function promptBox(layer, start, end) {
    const c = layer.crop;
    const bounded = (q) => {
      const p = source(layer, q);
      return { x: clamp(p.x, c.x, Math.min(1, c.x + c.w)), y: clamp(p.y, c.y, Math.min(1, c.y + c.h)) };
    };
    const b = dragBox(bounded(start), bounded(end));
    if (!b.width || !b.height) return null;
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }
  const poly = (g, pts) => {
    g.beginPath();
    for (const p of pts) g.lineTo(p.x, p.y);
    g.closePath();
  };
  const ellipse = (g, p, r) => {
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
  };
  const straight = (g, a, b) => {
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  };
  const freezeTools = ['select', 'draw', 'erase', 'repair', 'seam', 'crop', 'frame'];
  class Stage {
    constructor(room) {
      this.room = room;
      this.el = room.$('stage');
      this.g = this.el.getContext('2d');
      this.view = { z: 1, x: 0, y: 0 };
      this.points = new Map();
      this.handles = [];
      this.locator = room.$('map');
      this.frame = 0;
      this.pinned = true;
      this.recent = 0;
      this.space = false;
      this.snap = true;
      this.bind();
      this.resizeObserver = new ResizeObserver(() => this.size());
      this.resizeObserver.observe(this.el);
      this.size();
    }
    get editor() {
      return this.room.editor;
    }
    get d() {
      return this.preview || this.room.doc;
    }
    get z() {
      return this.view.z;
    }
    get active() {
      const d = this.d,
        owner = d.selection.at(-1);
      if (
        this.room.tool === 'seam' &&
        this.room.seamSpace &&
        owner &&
        this.room.seamSources?.every((id) => d.layers.some((l) => l.id === id && l.visible))
      )
        return P.stackPlane(d, this.room.seamSources, owner);
      return d.layers.find((o) => o.id === owner);
    }
    screen(p) {
      const v = this.view;
      return { x: p.x * v.z + v.x, y: p.y * v.z + v.y };
    }
    unproject(p) {
      const v = this.view;
      return { x: (p.x - v.x) / v.z, y: (p.y - v.y) / v.z };
    }
    point(e) {
      const r = this.el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    place(p, pt, z = this.z) {
      this.view = { x: pt.x - p.x * z, y: pt.y - p.y * z, z };
      this.invalidate();
    }
    available() {
      const w = this.w,
        h = this.h,
        compact = this.room.compact;
      const inset = compact ? 14 : 18;
      const style = getComputedStyle(this.room.root);
      const safe = (side) => parseFloat(style.getPropertyValue('--' + side)) || 0;
      const left = (compact ? inset : 96) + safe('left');
      const right = (compact ? inset : this.room.stackClosed ? 26 : w >= 1050 ? 260 : 94) + safe('right');
      const top = compact ? (this.room.stackClosed ? 12 : 75) : 25;
      const bottom =
        (compact ? (this.room.$('dock').hidden ? 93 : this.room.tool === 'select' ? 155 : 145) : 88) +
        safe('bottom');
      return {
        x: left,
        y: top,
        width: Math.max(80, w - left - right),
        height: Math.max(75, h - bottom - top),
      };
    }
    size() {
      const { width, height } = this.el.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      const old = this.w ? this.unproject(centerOf(this.available())) : null;
      this.w = width;
      this.h = height;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.el.width = Math.round(width * this.dpr);
      this.el.height = Math.round(height * this.dpr);
      if (!old || this.pinned) this.fit();
      else this.place(old, centerOf(this.available()));
    }
    fit(where = 'all') {
      if (!this.w) return;
      let b;
      if (where === 'selection' && this.d.selection.length) b = bounds(chosen(this.d));
      else if (where === 'frame') b = this.d.frame;
      else b = this.d.layers.some((l) => l.visible) ? P.sceneBounds(this.d, 'all') : this.d.frame;
      const a = this.available(),
        z = clamp(Math.min(a.width / b.width, a.height / b.height), 0.0001, 16);
      this.pinned = where === 'all';
      this.place(centerOf(b), centerOf(a), z);
    }
    zoom(f, point = centerOf(this.available())) {
      this.pinned = false;
      this.place(this.unproject(point), point, clamp(this.z * f, 0.0001, 64));
    }
    pan(dx, dy) {
      this.view.x += dx;
      this.view.y += dy;
      this.pinned = false;
      this.invalidate();
    }
    invalidate() {
      if (!this.frame)
        this.frame = requestAnimationFrame((t) => {
          this.frame = 0;
          this.draw(t);
        });
    }
    viewport() {
      return { ...this.unproject({ x: 0, y: 0 }), width: this.w / this.z, height: this.h / this.z };
    }
    drawNow() {
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.draw(performance.now());
    }
    draw(t) {
      if (!this.w) return;
      const g = this.g,
        v = this.view,
        d = this.d,
        r = this.editor.renderer,
        ui = this.room;
      const viewport = this.viewport();
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.w, this.h);
      const bg = ui.$('mat');
      const factor = clamp(2 ** Math.round(Math.log2(v.z)), 0.00001, 128);
      const grid = (20 * v.z) / factor;
      bg.style.backgroundSize = grid + 'px ' + grid + 'px';
      bg.style.backgroundPosition = (v.x % grid) + 'px ' + (v.y % grid) + 'px';
      this.handles = [];
      g.save();
      g.translate(v.x, v.y);
      g.scale(v.z, v.z);
      const f = ui.frameDraft || d.frame;
      const flying = this.drag?.lift;
      const review = !flying && ui.tool === 'select' && !ui.comparing && d.mask && ui.review;
      if (!review && d.layers.length && intersects(f, viewport)) {
        g.save();
        g.lineWidth = 1 / v.z;
        g.strokeStyle = '#ffffff30';
        g.strokeRect(f.x, f.y, f.width, f.height);
        // Neutral checker is a view aid, never part of the exported image.
        if (!this.pattern) {
          const c = P.canvas(20, 20),
            ctx = c.getContext('2d');
          ctx.fillStyle = '#35383d';
          ctx.fillRect(0, 0, 20, 20);
          ctx.fillStyle = '#3d4044';
          ctx.fillRect(0, 0, 10, 10);
          ctx.fillRect(10, 10, 10, 10);
          this.pattern = g.createPattern(c, 'repeat');
        }
        this.pattern.setTransform(new DOMMatrix().translate(f.x, f.y).scale(1 / v.z));
        g.fillStyle = this.pattern;
        g.fillRect(f.x, f.y, f.width, f.height);
        g.restore();
      }
      try {
        if (review) {
          const l = find(d, d.mask.id);
          g.save();
          try {
            // Composite in the viewport, not another source-sized bitmap.
            if (review !== 'matte') {
              r.drawLayer(g, l);
              g.globalCompositeOperation = 'destination-in';
            }
            r.drawLayer(g, l, r.tint(d.mask), 1);
            g.resetTransform();
            if (review === 'matte') {
              g.globalCompositeOperation = 'source-in';
              g.fillStyle = '#fff';
              g.fillRect(0, 0, this.el.width, this.el.height);
            }
            g.globalCompositeOperation = 'destination-over';
            g.fillStyle = review === 'light' ? '#fff' : review === 'matte' ? '#000' : '#151619';
            g.fillRect(0, 0, this.el.width, this.el.height);
          } finally {
            g.restore();
          }
        } else r.draw(g, d, { viewport, preview: !ui.comparing && !flying });
        if (flying) {
          g.save();
          g.shadowColor = '#060811a0';
          g.shadowBlur = 18 * this.dpr;
          g.shadowOffsetY = 7 * this.dpr;
          const l = this.active;
          r.drawLayer(g, { ...l, x: l.x + flying.dx, y: l.y + flying.dy }, flying.image);
          g.restore();
        }
        if (this.shine && t - this.shine.start < 320 && !this.drag) {
          const layer = d.layers.find((a) => a.id === this.shine.id);
          if (layer && layer.visible) {
            // A short edge glint, not a document filter or a camera move.
            const f = Math.sin(Math.PI * clamp((t - this.shine.start) / 320, 0, 1));
            g.save();
            g.shadowBlur = (5 + f * 15) * this.dpr;
            g.shadowColor = 'rgba(216,255,175,' + 0.85 * f + ')';
            r.drawLayer(g, layer, null, layer.opacity * f);
            g.restore();
            this.invalidate();
          }
        } else this.shine = null;
        if (!ui.comparing && this.tempStroke) this.drawInk(g, this.tempStroke);
        if (!ui.comparing && ui.tool === 'crop' && this.active && ui.cropDraft) {
          this.paintCrop(g, this.active, ui.cropDraft);
        }
      } catch (err) {
        if (this.lastError !== err.message) {
          ui.error(err);
          this.lastError = err.message;
        }
      }
      g.restore();
      if (
        !review &&
        !ui.comparing &&
        !ui.panel &&
        ui.tool !== 'frame' &&
        d.preferFrame &&
        ui.preferredArea() === 'frame'
      ) {
        const extendsOutside = d.layers.some((l) => {
          if (!l.visible) return false;
          const b = bounds([l]);
          return (
            b.x < f.x - 0.5 ||
            b.y < f.y - 0.5 ||
            b.x + b.width > f.x + f.width + 0.5 ||
            b.y + b.height > f.y + f.height + 0.5
          );
        });
        if (extendsOutside && intersects(viewport, f)) {
          const { x, y } = this.screen(f),
            w = f.width * v.z,
            h = f.height * v.z;
          g.save();
          g.lineWidth = 1.5;
          g.strokeStyle = '#dbfb63';
          g.strokeRect(x - 2, y - 2, w + 4, h + 4);
          if (w > 108 && y >= 20) {
            g.fillStyle = '#dbfb63';
            g.beginPath();
            g.roundRect(x - 2.75, y - 19, 93, 18, [5, 5, 0, 0]);
            g.fill();
            g.fillStyle = '#181b16';
            g.font = '700 11px "DM Sans",sans-serif';
            g.textBaseline = 'middle';
            g.fillText('Export frame', x + 8, y - 10);
          }
          g.restore();
        }
      }
      const ls = chosen(d);
      if (!ui.comparing && !ui.panel && ui.tool === 'move' && ls.length) {
        if (ls.length > 1) for (const l of ls) this.outline(l, '#ffacde94');
        this.controls(
          ls.length === 1 ? ls[0] : P.centered(bounds(ls)),
          tone(ls.length > 1 ? null : ls[0]),
          ls.some((l) => l.locked)
        );
      } else if (!ui.comparing && ui.tool === 'frame') this.controls(P.centered(f), '#dbfb63', false, true);
      else if (!ui.comparing && ui.tool === 'crop' && this.active && ui.cropDraft) {
        const l = copy(this.active);
        P.setCrop(l, ui.cropDraft);
        this.controls(l, '#dbfb63', false, true);
      } else if (!ui.comparing && ls.length && freezeTools.includes(ui.tool))
        this.outline(this.active, '#ffffffa0');
      const marks = this.drag?.boxPreview || ui.pendingPick || d.mask;
      if (marks && !flying && !ui.comparing && (!review || ui.pendingPick)) this.promptMarks(marks);
      if (this.hover && ui.tool === 'move' && !this.drag && !d.selection.includes(this.hover)) {
        const l = d.layers.find((o) => o.id === this.hover);
        if (l && l.visible) this.outline(l, tone(l) + 'aa');
      }
      if (this.marquee) {
        const a = this.marquee;
        g.save();
        g.strokeStyle = '#d6f883';
        g.fillStyle = '#d6f8831b';
        g.setLineDash([5, 4]);
        g.lineWidth = 1.5;
        g.fillRect(a.x, a.y, a.width, a.height);
        g.strokeRect(a.x, a.y, a.width, a.height);
        g.restore();
      }
      if (this.guides?.length) {
        g.save();
        g.lineWidth = 1;
        g.strokeStyle = '#ff82cd';
        g.setLineDash([5, 3]);
        for (const line of this.guides) straight(g, this.screen(line[0]), this.screen(line[1]));
        g.restore();
      }
      if (this.mouse && this.brushing() && this.active && !this.pinch) {
        const l = this.active,
          p = this.mouse,
          rr = ((ui.radius * l.width) / (l.sw * l.crop.w)) * v.z;
        g.save();
        ellipse(g, p, Math.max(2, rr));
        g.lineWidth = 3;
        g.strokeStyle = '#151719a8';
        g.stroke();
        g.lineWidth = 1.25;
        g.strokeStyle = 'white';
        g.stroke();
        g.restore();
      }
      ui.$('zoomText').textContent = (v.z < 0.1 ? (v.z * 100).toFixed(1) : Math.round(v.z * 100)) + '%';
      this.overview();
      if (ui.stats) {
        if (t - this.recent < 150 && t > this.recent)
          this.fps = (this.fps || 60) * 0.8 + (0.2 * 1000) / (t - this.recent);
        ui.$('fps').textContent = Math.round(this.fps || 0) + ' FPS';
        this.recent = t;
      }
    }
    glint() {
      if (!this.active || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      this.shine = { id: this.active.id, start: performance.now() };
      this.invalidate();
    }
    onMask(l, p) {
      const m = this.d.mask;
      if (m?.id !== l.id) return false;
      const a = this.editor.renderer.tint(m),
        x = clamp(Math.floor(p.x * a.width), 0, a.width - 1),
        y = clamp(Math.floor(p.y * a.height), 0, a.height - 1);
      return a.getContext('2d').getImageData(x, y, 1, 1).data[3] > 48;
    }
    liftPreview() {
      const r = this.editor.renderer,
        l = this.active;
      const img = P.surface(r.pixels(l), ...P.boundedSize(l.sw, l.sh, 1536));
      const g = img.getContext('2d');
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(r.tint(this.d.mask), 0, 0, img.width, img.height);
      return img;
    }
    drawInk(g, stroke) {
      const l = this.active;
      if (!l) return;
      const tl = world(l, { x: 0, y: 0 });
      g.save();
      poly(g, corners(l));
      g.clip();
      g.translate(tl.x, tl.y);
      g.rotate(rad(l.rotation));
      g.scale((l.width * P.signX(l)) / l.crop.w / l.sw, (l.height * P.signY(l)) / l.crop.h / l.sh);
      P.brush(g, stroke, l.sw, l.sh);
      g.restore();
    }
    controls(l, color, locked, squareOnly = false) {
      const g = this.g,
        ui = this.room,
        pts = corners(l).map((p) => this.screen(p));
      this.outline(l, color, true);
      if (locked) return;
      const wide = l.width * this.z,
        high = l.height * this.z;
      const grip = (kind, p, i) => {
        this.handles.push({ ...p, kind, i });
        g.fillStyle = kind === 'rotate' ? color : '#f8f9ff';
        g.strokeStyle = '#11141e';
        g.lineWidth = 1.25;
        if (kind === 'rotate') {
          ellipse(g, p, 11);
          g.fill();
          g.stroke();
          g.beginPath();
          g.arc(p.x, p.y, 5, -0.5, Math.PI * 1.48);
          g.stroke();
          g.beginPath();
          g.moveTo(p.x + 1, p.y - 4);
          g.lineTo(p.x + 5, p.y - 3);
          g.lineTo(p.x + 5, p.y - 7);
          g.stroke();
        } else {
          const r = (ui.compact ? 5.4 : 4.5) * (kind === 'edge' ? 0.87 : 1);
          g.beginPath();
          g.roundRect(p.x - r, p.y - r, 2 * r, 2 * r, 2);
          g.fill();
          g.stroke();
        }
      };
      g.save();
      if (!squareOnly) {
        const top = between(pts[0], pts[1]),
          a = rotate(0, -(ui.compact ? 35 : 30), l.rotation);
        let p = { x: top.x + a.x, y: top.y + a.y };
        let anchor = top;
        if (p.y < 14 || p.x < 14 || p.x > this.w - 14) {
          anchor = between(pts[2], pts[3]);
          p = { x: anchor.x - a.x, y: anchor.y - a.y };
        }
        g.strokeStyle = color;
        g.lineWidth = 1.4;
        straight(g, anchor, p);
        grip('rotate', p);
      }
      for (let i = 0; i < 4; i++) {
        if ((wide > 28 && high > 28) || i === 2) grip('corner', pts[i], i);
        if ((i % 2 ? high : wide) > 95 && Math.min(wide, high) > 32)
          grip('edge', between(pts[i], pts[(i + 1) % 4]), i);
      }
      g.restore();
    }
    outline(l, stroke, strong = false) {
      const g = this.g;
      g.save();
      poly(
        g,
        corners(l).map((p) => this.screen(p))
      );
      if (strong) {
        g.strokeStyle = '#0005';
        g.lineWidth = 3;
        g.stroke();
      }
      g.lineWidth = strong ? 1.65 : 1.1;
      g.strokeStyle = stroke;
      g.stroke();
      g.restore();
    }
    paintCrop(g, l, r) {
      const c = copy(l);
      P.setCrop(c, r);
      g.save();
      poly(g, corners(l));
      const pts = corners(c);
      g.moveTo(pts[0].x, pts[0].y);
      for (const pt of pts.slice(1)) g.lineTo(pt.x, pt.y);
      g.closePath();
      g.fillStyle = '#06070b99';
      g.fill('evenodd');
      g.strokeStyle = '#ffffff8a';
      g.lineWidth = 0.8 / this.z;
      for (const a of [1 / 3, 2 / 3]) {
        straight(g, world(c, { x: r.x + r.w * a, y: r.y }), world(c, { x: r.x + r.w * a, y: r.y + r.h }));
        straight(g, world(c, { x: r.x, y: r.y + r.h * a }), world(c, { x: r.x + r.w, y: r.y + r.h * a }));
      }
      g.restore();
    }
    promptMarks(m) {
      const l = find(this.d, m.id),
        g = this.g;
      g.save();
      if (m.box) {
        const b = copy(l);
        P.setCrop(b, m.box);
        this.outline(b, '#76fdec', true);
      }
      for (const p of m.points) {
        const a = this.screen(world(l, p));
        g.fillStyle = p.sign === 1 ? '#dafa70' : '#ff8e9d';
        ellipse(g, a, 8);
        g.strokeStyle = '#18191e';
        g.lineWidth = 1.7;
        g.fill();
        g.stroke();
        straight(g, { x: a.x - 3, y: a.y }, { x: a.x + 3, y: a.y });
        if (p.sign === 1) straight(g, { x: a.x, y: a.y - 3 }, { x: a.x, y: a.y + 3 });
      }
      g.restore();
    }
    overview() {
      if (this.room.$('overview').hidden) return;
      const d = this.d,
        c = this.locator,
        g = c.getContext('2d'),
        v = this.viewport();
      let b = d.layers.length ? bounds(d.layers) : d.frame;
      const k = Math.min((c.width - 20) / b.width, (c.height - 20) / b.height);
      const x = (c.width - b.width * k) / 2 - b.x * k,
        y = (c.height - b.height * k) / 2 - b.y * k;
      this.mapPose = { x, y, k };
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.save();
      g.translate(x, y);
      g.scale(k, k);
      this.editor.renderer.draw(g, d);
      g.lineWidth = 2 / k;
      g.strokeStyle = '#d6fb66';
      g.strokeRect(v.x, v.y, v.width, v.height);
      g.restore();
    }
    handleAt(p, touch) {
      const radius = touch ? 19 : 10;
      return this.handles
        .filter((h) => distance(h, p) < radius)
        .sort((a, b) => distance(p, a) - distance(p, b))[0];
    }
    hit(q, includeLocked = false) {
      return this.d.layers.findLast((l) => (!l.locked || includeLocked) && this.editor.renderer.hit(l, q));
    }
    brushing() {
      return (
        ['draw', 'erase', 'repair', 'seam'].includes(this.room.tool) ||
        (this.room.tool === 'select' && ['paint', 'remove'].includes(this.room.sub))
      );
    }
    bind() {
      const el = this.el,
        ui = this.room;
      el.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          if (this.trackpad) return;
          const scale =
            (((e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.h : 1) * ui.wheelSpeed) / 100) *
            (ui.reverseWheel ? -1 : 1);
          if (e.ctrlKey || e.metaKey || ui.wheelZoom)
            this.zoom(Math.exp(-clamp(e.deltaY * scale, -180, 180) * 0.006), this.point(e));
          else if (e.shiftKey && e.deltaX === 0) this.pan(-e.deltaY * scale, 0);
          else this.pan(-e.deltaX * scale, -e.deltaY * scale);
        },
        { passive: false }
      );
      // Desktop WebKit reports trackpad pinches as GestureEvents rather
      // than control-wheel. Touch contacts already have a pointer path.
      for (const ev of ['gesturestart', 'gesturechange', 'gestureend'])
        el.addEventListener(
          ev,
          (e) => {
            e.preventDefault();
            if (e.type === 'gestureend' || this.points.size) {
              this.trackpad = null;
              return;
            }
            const p =
              Number.isFinite(e.clientX) && Number.isFinite(e.clientY)
                ? this.point(e)
                : this.mouse || centerOf(this.available());
            if (e.type === 'gesturestart') this.trackpad = { z: this.z, anchor: this.unproject(p) };
            else if (this.trackpad && Number.isFinite(e.scale)) {
              this.pinned = false;
              this.place(this.trackpad.anchor, p, clamp(this.trackpad.z * e.scale, 0.0001, 64));
            }
          },
          { passive: false }
        );
      el.addEventListener('pointerdown', (e) => this.down(e));
      el.addEventListener('pointermove', (e) => this.move(e));
      el.addEventListener('pointerup', (e) => this.end(e));
      el.addEventListener('pointercancel', (e) => this.end(e, true));
      el.addEventListener('lostpointercapture', (e) => {
        if (this.points.has(e.pointerId)) this.end(e, true);
      });
      el.addEventListener('pointerleave', () => {
        this.mouse = this.hover = null;
        this.invalidate();
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (this.pinch || ui.tool !== 'move') return;
        const item = this.hit(this.unproject(this.point(e)), true);
        if (item && !this.d.selection.includes(item.id)) this.editor.select([item.id]);
        ui.menuAt(e.clientX, e.clientY);
      });
      el.addEventListener('dblclick', (e) => {
        if (ui.tool !== 'move') return;
        const l = this.hit(this.unproject(this.point(e)));
        if (l) {
          this.editor.select([l.id]);
          ui.action(l.type === 'caption' ? 'editText' : l.type === 'shape' ? 'editShape' : 'fitSelection');
        }
      });
      const map = this.locator;
      const moveTo = (e) => {
        if (e.type === 'pointermove' && !map.hasPointerCapture(e.pointerId)) return;
        if (e.type === 'pointerdown') map.setPointerCapture(e.pointerId);
        const r = map.getBoundingClientRect(),
          { x, y, k } = this.mapPose;
        this.pinned = false;
        this.place(
          {
            x: (((e.clientX - r.left) * map.width) / r.width - x) / k,
            y: (((e.clientY - r.top) * map.height) / r.height - y) / k,
          },
          centerOf(this.available())
        );
      };
      map.addEventListener('pointerdown', moveTo);
      map.addEventListener('pointermove', moveTo);
      window.addEventListener(
        'blur',
        () => {
          this.space = false;
          this.cancel();
        },
        { signal: ui.events.signal }
      );
    }
    down(e) {
      if (![0, 1].includes(e.button)) return;
      const ui = this.room,
        ed = this.editor,
        pt = this.point(e);
      if (ui.panel || ui.pop) {
        ui.closePanel();
        return;
      }
      if ((ed.busy && !ui.pendingPick) || ui.working) return;
      e.preventDefault();
      ui.hideTip();
      if (document.activeElement?.matches('input,textarea,select')) document.activeElement.blur();
      this.el.setPointerCapture(e.pointerId);
      this.points.set(e.pointerId, pt);
      if (this.points.size > 1) {
        this.clearGesture();
        const [a, b] = [...this.points.values()],
          mid = between(a, b);
        this.pinch = { anchor: this.unproject(mid), length: Math.max(1, distance(a, b)), z: this.z };
        return;
      }
      const q = this.unproject(pt),
        touch = e.pointerType === 'touch',
        l = this.active;
      const d = (this.drag = {
        pt,
        q,
        last: pt,
        moved: false,
        touch,
        id: e.pointerId,
        kind: 'pending',
        time: performance.now(),
      });
      this.hover = null;
      if (this.space || e.button === 1 || ui.tool === 'hand') {
        d.kind = 'pan';
        this.el.style.cursor = 'grabbing';
        return;
      }
      const handle = this.handleAt(pt, touch);
      if (ui.tool === 'frame' || ui.tool === 'crop') {
        const frame = ui.tool === 'frame';
        d.kind = frame ? 'frame' : 'crop';
        d.handle = handle;
        d.old = copy(frame ? ui.frameDraft : ui.cropDraft);
        d.original = frame ? copy(ui.frameDraft) : copy(l);
        const box = frame ? P.centered(d.old) : copy(l);
        if (!frame) P.setCrop(box, d.old);
        d.inside = contains(box, q);
        if (!handle && (e.shiftKey || !d.inside)) d.newRect = true;
        return;
      }
      if (freezeTools.includes(ui.tool)) {
        if (!l || l.locked) {
          ui.notify('Select an unlocked layer.');
          return;
        }
        if (ui.tool === 'select' && ui.sub === 'box') {
          d.kind = 'box';
          return;
        }
        if (!contains(l, q)) {
          ui.notify('Start on the selected layer.');
          return;
        }
        const p = norm(source(l, q));
        d.origin = p;
        if (this.brushing() || (ui.tool === 'select' && ui.sub === 'lasso')) {
          d.kind = 'paint';
          d.stroke = {
            points: [p],
            color:
              ui.tool === 'draw'
                ? ui.ink
                : ['remove'].includes(ui.sub)
                  ? '#ff788d'
                  : ui.tool === 'erase'
                    ? '#16181b'
                    : '#2df3c6',
            radius: ui.sub === 'lasso' ? Math.max(1, (l.sw * l.crop.w) / l.width / this.z) : ui.radius,
            opacity: ui.tool === 'draw' ? ui.inkOpacity : 0.65,
          };
          this.tempStroke = d.stroke;
          this.invalidate();
          return;
        }
        d.kind = 'point';
        if (
          (ui.sub === 'plus' || ui.sub === 'lift') &&
          !ui.pendingPick &&
          !ui.review &&
          this.onMask(l, p) &&
          ed.renderer.hit(l, q)
        )
          d.liftFrom = ed.state.mask.asset;
        return;
      }
      const ls = ed.selected;
      if (handle && ls.length) {
        Object.assign(d, {
          kind: handle.kind,
          handle,
          orig: copy(ed.state),
          base: ls.length === 1 ? copy(ls[0]) : P.centered(bounds(ls)),
        });
        return;
      }
      const item = this.hit(q);
      const add = e.shiftKey || e.metaKey || e.ctrlKey || ui.multi;
      const selected = ed.state.selection;
      if (!item) {
        Object.assign(d, { kind: 'marquee', keep: add ? selected : [] });
        if (!add) ed.select([]);
        return;
      }
      if (add && selected.includes(item.id)) {
        ed.select(selected.filter((id) => id !== item.id));
        return;
      }
      if (!selected.includes(item.id)) ed.select(add ? [...selected, item.id] : [item.id]);
      if (ed.selected.some((t) => t.locked)) return;
      Object.assign(d, {
        kind: 'move',
        target: item.id,
        narrow: !add && ed.selected.length > 1,
        orig: copy(ed.state),
        base: bounds(ed.selected),
      });
      this.el.style.cursor = 'grabbing';
      this.invalidate();
    }
    move(e) {
      const p = this.point(e),
        q = this.unproject(p),
        ui = this.room,
        ed = this.editor;
      if (e.pointerType !== 'touch') this.mouse = p;
      if (this.points.has(e.pointerId)) this.points.set(e.pointerId, p);
      if (this.pinch) {
        if (this.points.size >= 2) {
          const [a, b] = [...this.points.values()],
            v = this.pinch;
          this.pinned = false;
          this.place(v.anchor, between(a, b), clamp((v.z * distance(a, b)) / v.length, 0.0001, 64));
        }
        return;
      }
      const d = this.drag;
      if (!d) {
        if (e.pointerType !== 'touch') {
          const h = this.handleAt(p, false);
          const item = ui.tool === 'move' ? this.hit(q) : null;
          const cur =
            this.space || ui.tool === 'hand'
              ? 'grab'
              : this.brushing()
                ? 'none'
                : h?.kind === 'rotate'
                  ? 'grab'
                  : h?.kind === 'corner'
                    ? h.i % 2
                      ? 'nesw-resize'
                      : 'nwse-resize'
                    : h?.kind === 'edge'
                      ? h.i % 2
                        ? 'ew-resize'
                        : 'ns-resize'
                      : ui.tool !== 'move'
                        ? 'crosshair'
                        : item
                          ? 'move'
                          : 'default';
          this.el.style.cursor = cur;
          if (this.hover !== item?.id || this.brushing()) {
            this.hover = item?.id;
            this.invalidate();
          }
        }
        return;
      }
      if (d.id !== e.pointerId) return;
      if (!d.moved && distance(p, d.pt) < (d.touch ? 4 : 2) && d.kind !== 'paint') return;
      d.moved = true;
      const dx = q.x - d.q.x,
        dy = q.y - d.q.y;
      switch (d.kind) {
        case 'pan':
          this.pan(p.x - d.last.x, p.y - d.last.y);
          break;
        case 'point':
          if (
            d.liftFrom &&
            d.liftFrom === ed.state.mask?.asset &&
            (d.lift || distance(d.pt, p) > (d.touch ? 10 : 5))
          ) {
            try {
              d.lift ??= { image: this.liftPreview() };
              d.lift.dx = dx;
              d.lift.dy = dy;
              this.el.style.cursor = 'grabbing';
            } catch (error) {
              this.clearGesture();
              ui.error(error);
              return;
            }
          }
          break;
        case 'move': {
          const delta = this.snap && !e.altKey ? this.snapped(d, dx, dy) : { x: dx, y: dy };
          this.preview = copy(d.orig);
          for (const l of chosen(this.preview)) {
            l.x += delta.x;
            l.y += delta.y;
          }
          break;
        }
        case 'marquee': {
          this.marquee = dragBox(d.pt, p);
          const area = dragBox(d.q, q),
            ls = ed.state.layers.filter((l) => l.visible && !l.locked && intersects(area, bounds([l])));
          this.preview = copy(ed.state);
          this.preview.selection = [...new Set([...d.keep, ...ls.map((l) => l.id)])];
          break;
        }
        case 'rotate': {
          let delta = angle(d.base, q) - angle(d.base, d.q);
          const current = d.base.rotation + delta,
            nearest = 15 * Math.round(current / 15);
          if (e.shiftKey || (this.snap && Math.abs(current - nearest) < 2)) delta += nearest - current;
          this.preview = copy(d.orig);
          for (const l of chosen(this.preview)) {
            const b = rotate(l.x - d.base.x, l.y - d.base.y, delta);
            l.x = d.base.x + b.x;
            l.y = d.base.y + b.y;
            l.rotation = ((l.rotation + delta + 540) % 360) - 180;
          }
          break;
        }
        case 'corner':
        case 'edge':
          this.resizeLayer(d, q, e.shiftKey);
          break;
        case 'crop':
        case 'frame':
          this.resizeRegion(d, q);
          break;
        case 'box': {
          const box = promptBox(this.active, d.q, q);
          d.boxPreview = box && { id: this.active.id, box, points: [] };
          break;
        }
        case 'paint': {
          const l = this.active;
          const samples = e.getCoalescedEvents?.() || [];
          for (const a of samples.length ? samples : [e]) {
            const uv = norm(source(l, this.unproject(this.point(a))));
            if (distance(d.stroke.points.at(-1), uv) > 0.00005 && d.stroke.points.length < 50000)
              d.stroke.points.push(uv);
          }
          break;
        }
      }
      d.last = p;
      this.invalidate();
    }
    snapped(d, x, y) {
      const v = this.viewport(),
        base = d.base;
      this.guides = [];
      const targets = [
        this.d.frame,
        ...d.orig.layers.filter((l) => l.visible && !d.orig.selection.includes(l.id)).map((l) => bounds([l])),
      ];
      const delta = { x, y };
      for (const k of ['x', 'y']) {
        const size = k === 'x' ? 'width' : 'height';
        let best = 5 / this.z,
          shift = 0,
          line;
        for (const target of targets)
          for (const a of [0, 0.5, 1])
            for (const b of [0, 0.5, 1]) {
              if ((a === 0.5) !== (b === 0.5)) continue;
              const c = target[k] + b * target[size],
                diff = c - (base[k] + delta[k] + a * base[size]);
              if (Math.abs(diff) < best) {
                line = c;
                best = Math.abs(diff);
                shift = diff;
              }
            }
        if (line !== undefined) {
          delta[k] += shift;
          this.guides.push(
            k === 'x'
              ? [
                  { x: line, y: v.y },
                  { x: line, y: v.y + v.height },
                ]
              : [
                  { x: v.x, y: line },
                  { x: v.x + v.width, y: line },
                ]
          );
        }
      }
      return delta;
    }
    resizeLayer(d, q, shift) {
      const a = d.base,
        i = d.handle.i,
        edge = d.kind === 'edge';
      const [sx, sy] = (
        edge
          ? [
              [0, -1],
              [1, 0],
              [0, 1],
              [-1, 0],
            ]
          : [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ]
      )[i];
      const p = rotate(q.x - d.q.x, q.y - d.q.y, -a.rotation);
      let kx = 1 + (sx * p.x) / a.width,
        ky = 1 + (sy * p.y) / a.height;
      if ((a.aspect !== false) !== shift) {
        // A side handle fixes the opposite edge midpoint, a corner fixes
        // the opposite corner. Crossing an axis flips without collapsing.
        const ratio = edge
          ? Math.abs(sx ? kx : ky)
          : (Math.abs(kx) * a.width ** 2 + Math.abs(ky) * a.height ** 2) / (a.width ** 2 + a.height ** 2);
        kx = (kx < 0 ? -1 : 1) * ratio;
        ky = (ky < 0 ? -1 : 1) * ratio;
      }
      kx = (kx < 0 ? -1 : 1) * Math.max(Math.abs(kx), 1 / a.width);
      ky = (ky < 0 ? -1 : 1) * Math.max(Math.abs(ky), 1 / a.height);
      this.preview = copy(d.orig);
      for (const l of chosen(this.preview)) {
        const t = rotate(l.x - a.x, l.y - a.y, -a.rotation);
        const o = rotate(
          t.x * kx + (sx * a.width * (kx - 1)) / 2,
          t.y * ky + (sy * a.height * (ky - 1)) / 2,
          a.rotation
        );
        l.x = a.x + o.x;
        l.y = a.y + o.y;
        l.width *= Math.abs(kx);
        l.height *= Math.abs(ky);
        if (kx < 0 !== ky < 0) l.rotation = 2 * a.rotation - l.rotation;
        if (kx < 0) l.flipX = !l.flipX;
        if (ky < 0) l.flipY = !l.flipY;
      }
    }
    resizeRegion(d, q) {
      const ui = this.room,
        frame = d.kind === 'frame',
        r = d.old;
      const l = d.original,
        limit = frame ? { x: -100000, y: -100000, w: 200000, h: 200000 } : l.crop;
      const a = frame ? d.q : source(l, d.q),
        b = frame ? q : source(l, q),
        dx = b.x - a.x,
        dy = b.y - a.y;
      const w = frame ? r.width : r.w,
        h = frame ? r.height : r.h,
        mx = frame ? 1 : 1 / l.sw,
        my = frame ? 1 : 1 / l.sh;
      let x0 = r.x,
        y0 = r.y,
        x1 = x0 + w,
        y1 = y0 + h;
      if (d.newRect) {
        x0 = Math.min(a.x, b.x);
        x1 = Math.max(a.x, b.x);
        y0 = Math.min(a.y, b.y);
        y1 = Math.max(a.y, b.y);
      } else if (d.handle) {
        const dirs =
          d.handle.kind === 'edge'
            ? [
                [0, -1],
                [1, 0],
                [0, 1],
                [-1, 0],
              ]
            : [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
              ];
        let [sx, sy] = dirs[d.handle.i];
        if (!frame) {
          sx *= P.signX(l);
          sy *= P.signY(l);
        }
        if (sx === -1) x0 += dx;
        if (sx === 1) x1 += dx;
        if (sy === -1) y0 += dy;
        if (sy === 1) y1 += dy;
      } else {
        x0 = clamp(x0 + dx, limit.x, limit.x + limit.w - w);
        x1 = x0 + w;
        y0 = clamp(y0 + dy, limit.y, limit.y + limit.h - h);
        y1 = y0 + h;
      }
      x0 = clamp(x0, limit.x, limit.x + limit.w - mx);
      x1 = clamp(x1, x0 + mx, limit.x + limit.w);
      y0 = clamp(y0, limit.y, limit.y + limit.h - my);
      y1 = clamp(y1, y0 + my, limit.y + limit.h);
      if (frame)
        ui.frameDraft = {
          x: Math.round(x0),
          y: Math.round(y0),
          width: Math.max(1, Math.round(x1 - x0)),
          height: Math.max(1, Math.round(y1 - y0)),
        };
      else ui.cropDraft = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      ui.syncReadout();
    }
    clearGesture(revert = true) {
      if (revert && this.drag?.old) {
        if (this.drag.kind === 'crop') this.room.cropDraft = this.drag.old;
        if (this.drag.kind === 'frame') this.room.frameDraft = this.drag.old;
      }
      if (this.drag?.lift) P.release(this.drag.lift.image);
      this.drag = this.preview = this.marquee = this.guides = this.tempStroke = null;
      this.el.style.cursor = '';
      this.invalidate();
    }
    cancel() {
      this.points.clear();
      this.pinch = this.trackpad = null;
      this.clearGesture();
    }
    end(e, cancelled = false) {
      if (!this.points.has(e.pointerId)) return;
      this.points.delete(e.pointerId);
      if (this.pinch) {
        if (!this.points.size) this.pinch = null;
        return;
      }
      const d = this.drag,
        preview = this.preview,
        ui = this.room,
        ed = this.editor;
      if (!d || cancelled) {
        this.clearGesture();
        return;
      }
      const l = ed.active,
        p = this.point(e),
        q = this.unproject(p);
      this.clearGesture(false);
      try {
        if (preview && d.kind === 'marquee') ed.select(preview.selection);
        else if (preview)
          ed.record(preview, d.kind === 'move' ? 'Move' : d.kind === 'rotate' ? 'Rotate' : 'Resize');
        else if (d.kind === 'paint') {
          const { points, radius } = d.stroke;
          if (['draw', 'erase'].includes(ui.tool))
            ui.perform({
              op: 'stroke',
              points,
              radius,
              color: ui.ink,
              erase: ui.tool === 'erase',
              opacity: ui.tool === 'erase' ? 1 : ui.inkOpacity,
            });
          else
            ui.perform({
              op: 'mask',
              points,
              radius,
              sources: ui.tool === 'seam' ? ui.seamSources : undefined,
              space: ui.tool === 'seam' && ui.seamSpace ? 'stack' : undefined,
              closed: ui.sub === 'lasso',
              mode: ui.sub === 'remove' ? 'subtract' : 'add',
            });
        } else if (d.kind === 'box' && d.moved) {
          const b = promptBox(l, d.q, q);
          if (b) ui.requestPick(null, b);
          else ui.notify('Drag across the selected layer.');
        } else if (d.kind === 'point' && d.lift) {
          if (d.liftFrom !== ed.state.mask?.asset) return;
          ui.perform({ op: 'lift', mode: 'copy', front: true, dx: q.x - d.q.x, dy: q.y - d.q.y }, () => {
            ui.leaveTool();
            this.glint();
            ui.notify('Copied to a new layer · Original kept');
          });
        } else if (d.kind === 'point') {
          if (ui.sub === 'lift') {
            ui.notify(
              ui.review
                ? 'Return to the tint to move the selection.'
                : 'Drag inside the tint to copy. Use the brush for changes.'
            );
            return;
          }
          if (ui.sub === 'wand')
            ui.perform({
              op: 'wand',
              point: d.origin,
              tolerance: clamp(ui.tolerance + (d.last.x - d.pt.x) * 0.7, 0, 255),
              mode: 'replace',
            });
          else ui.requestPick({ ...d.origin, sign: ui.sub === 'minus' ? -1 : 1 });
        } else if (d.kind === 'move' && !d.moved && d.narrow) {
          // Wait until release: the same press can drag the entire selection.
          ed.select([d.target]);
          this.lastTap = null;
        } else if (d.touch && !d.moved && d.kind === 'move' && l) {
          const last = this.lastTap;
          if (last && last.id === l.id && performance.now() - last.time < 330) {
            this.lastTap = null;
            ui.action(l.type === 'caption' ? 'editText' : l.type === 'shape' ? 'editShape' : 'fitSelection');
          } else this.lastTap = { id: l.id, time: performance.now() };
        }
      } catch (error) {
        ui.error(error);
        ui.refresh();
      }
    }
  }
  Object.assign(P, { Stage, tone });
})();
