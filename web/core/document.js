// Asset bytes live once outside the undo stack. Documents are portable, self-contained data.
(() => {
  'use strict';
  const P = window.Peel,
    { number, check, color, rect, copy, uid, full } = P;
  function scene(title = 'Untitled') {
    return {
      title,
      frame: { x: 0, y: 0, width: 1200, height: 1200 },
      framed: false,
      layers: [],
      selection: [],
      mask: null,
    };
  }
  function layer(type, name, w, h, at) {
    return {
      id: uid(),
      type,
      name,
      sw: w,
      sh: h,
      asset: null,
      alpha: null,
      strokes: [],
      effects: {},
      visible: true,
      locked: false,
      aspect: true,
      x: at.x,
      y: at.y,
      width: w,
      height: h,
      rotation: 0,
      flipX: false,
      flipY: false,
      opacity: 1,
      crop: { ...full },
    };
  }
  function find(d, id) {
    const l = d.layers.find((l) => l.id === id);
    check(l, id ? 'Unknown layer: ' + id : 'Select a layer first.');
    return l;
  }
  function chosen(d) {
    return d.layers.filter((l) => d.selection.includes(l.id));
  }
  function choose(d, ids) {
    for (const id of ids) find(d, id);
    d.selection = [...new Set(ids)];
    if (d.mask && !ids.includes(d.mask.id)) d.mask = null;
  }
  function insert(d, l, index = d.layers.length) {
    d.layers.splice(index, 0, l);
    choose(d, [l.id]);
    return l;
  }
  const validId = (k) => typeof k === 'string' && /^[0-9a-f]{20}$/.test(k);
  const text = (v, label = 'name', max = 200) => {
    check(typeof v === 'string' && v.length <= max, 'Invalid ' + label + '.');
    return v;
  };
  const isRecord = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const refs = (d) =>
    new Set(
      [
        ...d.layers.flatMap((l) => [l.asset, l.alpha, l.art]),
        d.mask?.asset,
        ...(d.mask?.choices || []),
      ].filter(Boolean)
    );
  function geometry(l, s) {
    if (s.width !== undefined && s.height === undefined)
      l.height *= number(s.width, 'width', 0.0001) / l.width;
    if (s.height !== undefined && s.width === undefined)
      l.width *= number(s.height, 'height', 0.0001) / l.height;
    for (const k of ['x', 'y', 'width', 'height', 'rotation', 'opacity'])
      if (s[k] !== undefined) l[k] = number(s[k], k);
    for (const k of ['flipX', 'flipY', 'locked', 'visible', 'aspect'])
      if (s[k] !== undefined) {
        check(typeof s[k] === 'boolean', k + ' must be true or false.');
        l[k] = s[k];
      }
    if (s.name !== undefined) l.name = text(s.name);
  }
  function appearance(l, s) {
    // A new treatment gets new ink. Changing placement, crop, visibility
    // or opacity alone keeps the saved portable appearance.
    delete l.art;
    for (const k of ['fill', 'stroke', 'outline']) if (s[k] !== undefined) l[k] = color(s[k]);
    for (const k of ['fontSize', 'outlineWidth', 'strokeWidth', 'wrap', 'radius', 'lineSpacing'])
      if (s[k] !== undefined) l[k] = number(s[k], k, 0, 16384);
    for (const k of ['font', 'text', 'align', 'shape', 'italic']) if (s[k] !== undefined) l[k] = s[k];
  }
  function validateLayer(l) {
    check(
      isRecord(l) && validId(l.id) && ['image', 'caption', 'shape', 'drawing'].includes(l.type),
      'Unknown layer or invalid ID.'
    );
    text(l.name);
    number(l.x, 'x');
    number(l.y, 'y');
    number(l.width, 'width', 0.0001);
    number(l.height, 'height', 0.0001);
    number(l.rotation, 'rotation');
    number(l.opacity, 'opacity', 0, 1);
    rect(l.crop);
    check(
      Number.isInteger(l.sw) && Number.isInteger(l.sh) && l.sw > 0 && l.sh > 0 && l.sw * l.sh <= 64e6,
      'Invalid source dimensions.'
    );
    for (const k of ['flipX', 'flipY', 'locked', 'visible', 'aspect'])
      check(typeof l[k] === 'boolean', 'Invalid layer option: ' + k);
    check(l.type === 'image' ? validId(l.asset) : l.asset === null, 'Missing image asset.');
    if (l.art !== undefined)
      check(['caption', 'shape'].includes(l.type) && validId(l.art), 'Invalid appearance.');
    if (l.repair)
      check(
        ['seam', 'repair'].includes(l.repair.kind) &&
          Array.isArray(l.repair.inputs) &&
          l.repair.inputs.length <= 512 &&
          l.repair.inputs.every(validId),
        'Invalid patch sources.'
      );
    if (l.alpha !== null) check(validId(l.alpha), 'Invalid transparency mask.');
    if (l.type === 'caption') {
      text(l.text, 'text', 6000);
      check(Object.hasOwn(P.fonts, l.font), 'Unknown typeface.');
      check(
        ['left', 'center', 'right'].includes(l.align) && typeof l.italic === 'boolean',
        'Invalid type settings.'
      );
      number(l.wrap, 'line width', 0, 16384);
      number(l.fontSize, 'font size', 1, 4096);
      number(l.outlineWidth, 'outline', 0, 4096);
      number(l.lineSpacing, 'line spacing', 0.5, 4);
      color(l.fill);
      color(l.outline);
    }
    if (l.type === 'shape') {
      check(P.shapes.includes(l.shape), 'Unknown shape.');
      color(l.fill);
      color(l.stroke);
      number(l.strokeWidth, 'stroke width', 0, 4096);
      number(l.radius, 'radius', 0, 8192);
    }
    check(isRecord(l.effects), 'Invalid effects.');
    for (const [k, v] of Object.entries(l.effects)) {
      check(Object.hasOwn(P.effectsLimits, k), 'Unknown effect: ' + k);
      number(v, k, ...P.effectsLimits[k]);
    }
    check(Array.isArray(l.strokes) && l.strokes.length <= 20000, 'Invalid brush strokes.');
    for (const s of l.strokes) {
      check(s.points?.length > 0 && Array.isArray(s.points) && s.points.length <= 50000, 'Invalid stroke.');
      color(s.color);
      number(s.radius, 'brush radius', 0.05, 32768);
      number(s.opacity ?? 1, 'brush opacity', 0, 1);
      for (const p of s.points) {
        number(p.x, 'brush x', -100, 100);
        number(p.y, 'brush y', -100, 100);
      }
    }
  }
  function validate(d, assets) {
    check(
      isRecord(d) && Array.isArray(d.layers) && d.layers.length <= 512,
      'Invalid document or over 512 layers.'
    );
    text(d.title, 'document title');
    check(d.frame && typeof d.framed === 'boolean', 'Invalid frame.');
    for (const k of ['x', 'y', 'width', 'height'])
      number(d.frame[k], 'frame ' + k, k.length > 1 ? 0.001 : -1e7);
    check(d.preferFrame === undefined || typeof d.preferFrame === 'boolean', 'Invalid export preference.');
    const ids = new Set();
    for (const l of d.layers) {
      validateLayer(l);
      check(!ids.has(l.id), 'Duplicate layer ID.');
      ids.add(l.id);
      for (const id of [l.asset, l.alpha, l.art])
        if (id) {
          const a = assets.entry(id);
          check(a.width === l.sw && a.height === l.sh, 'Layer and image size disagree.');
        }
    }
    check(
      Array.isArray(d.selection) &&
        d.selection.every((id) => ids.has(id)) &&
        new Set(d.selection).size === d.selection.length,
      'Invalid selection.'
    );
    if (d.mask) {
      check(d.mask.space === undefined || d.mask.space === 'stack', 'Unknown mask coordinates.');
      const l = P.maskLayer(d);
      check(d.selection.includes(l.id), 'Detached mask.');
      const a = assets.entry(d.mask.asset);
      const [w, h] = d.mask.proxy === true ? P.boundedSize(l.sw, l.sh, 1536) : [l.sw, l.sh];
      check(a.width === w && a.height === h, 'Mask dimensions disagree.');
      if (d.mask.choices !== undefined) {
        const list = d.mask.choices;
        check(
          Array.isArray(list) &&
            list.length >= 2 &&
            list.length <= 4 &&
            new Set(list).size === list.length &&
            list.includes(d.mask.asset) &&
            list.every((id) => validId(id) && assets.entry(id).width === w && assets.entry(id).height === h),
          'Invalid mask choices.'
        );
      }
      check(Array.isArray(d.mask.points) && d.mask.points.length <= 256, 'Invalid mask points.');
      for (const p of d.mask.points) {
        number(p.x, 'x', 0, 1);
        number(p.y, 'y', 0, 1);
        check([1, -1].includes(p.sign), 'Invalid mask sign.');
      }
      if (d.mask.box) rect(d.mask.box);
      if (d.mask.sources)
        check(
          Array.isArray(d.mask.sources) &&
            d.mask.sources.length <= 512 &&
            d.mask.sources.includes(l.id) &&
            d.mask.sources.every((id) => ids.has(id)),
          'Invalid seam sources.'
        );
    }
  }
  class Assets {
    constructor() {
      this.items = new Map();
    }
    entry(id) {
      const v = this.items.get(id);
      check(v, 'Missing or damaged embedded image.');
      return v;
    }
    image(id) {
      const v = this.entry(id);
      check(v.image, 'Waiting for image pixels.');
      return v.image;
    }
    url(id) {
      return this.entry(id).url;
    }
    put(image, url = P.outputURL(image), id = uid()) {
      this.items.set(id, { image, url, width: image.width, height: image.height });
      return id;
    }
    async add(url) {
      const existing = [...this.items].find(([, o]) => o.url === url);
      if (existing) {
        await this.ensure(existing[0]);
        return existing[0];
      }
      const img = await P.decode(url);
      // Freeze animated formats; a reopened edit must not depend on playback position.
      if (/^data:image\/(?:gif|avif|webp|heic|heif|bmp);/i.test(url)) {
        const c = P.surface(img);
        return this.put(c);
      }
      return this.put(img, url);
    }
    async ensure(id) {
      const a = this.entry(id);
      if (!a.image) a.image = await P.decode(a.url);
    }
    async stabilize(d) {
      // Bitmap-derived pieces (lifts, merges, repairs) start life as canvases.
      // Decode the stored PNG once before the first render. Mixing premultiplied
      // canvas bytes with a later PNG decode can otherwise change edge pixels.
      for (const id of new Set(d.layers.flatMap((l) => [l.asset, l.art]).filter(Boolean))) {
        const item = this.entry(id),
          old = item.image;
        if (!(old instanceof HTMLCanvasElement)) continue;
        item.image = await P.decode(item.url);
        P.release(old);
      }
    }
    async activate(d) {
      for (const id of refs(d)) await this.ensure(id);
    }
    prune(d, history) {
      const live = refs(d),
        retained = new Set(live);
      for (const old of history) for (const id of refs(old)) retained.add(id);
      for (const [id, a] of this.items) {
        if (!live.has(id) && a.image) {
          P.release(a.image);
          a.image = null;
        }
        if (!retained.has(id)) this.items.delete(id);
      }
    }
  }
  class Editor {
    constructor() {
      this.state = scene();
      this.revision = 0;
      this.undoStack = [];
      this.redoStack = [];
      this.assets = new Assets();
      this.renderer = new P.Renderer(this.assets);
      this.analysis = new P.Analysis();
      this.changed = () => {};
      this.busy = false;
      this.generation = 0;
    }
    get active() {
      return this.state.layers.find((l) => l.id === this.state.selection.at(-1));
    }
    get selected() {
      return chosen(this.state);
    }
    get canUndo() {
      return this.undoStack.length > 0;
    }
    get canRedo() {
      return this.redoStack.length > 0;
    }
    cancel() {
      this.generation++;
      this.analysis.reset();
    }
    dismissMask() {
      if (!this.state.mask) return;
      const next = copy(this.state);
      next.mask = null;
      this.record(next, 'Clear selection');
    }
    select(ids) {
      if (this.busy) this.cancel();
      choose(this.state, ids);
      this.changed('selection');
    }
    freezeAppearance(next) {
      // Font rasterization, line breaking and synthetic italics differ
      // between engines. Cache only the unfiltered ink, never the transform
      // or effects. Keep the editable fields as the source of the next edit.
      const pending = next.layers.filter((l) => !l.art && ['caption', 'shape'].includes(l.type));
      if (!pending.length) return;
      const key = (l) => P.layerPixelsKey({ ...l, art: null, alpha: null, strokes: [], effects: {} });
      const existing = new Map(this.state.layers.filter((l) => l.art).map((l) => [key(l), l.art]));
      for (const l of pending) {
        validateLayer(l);
        const k = key(l);
        if (!existing.has(k)) {
          const c = P.canvas(l.sw, l.sh);
          (l.type === 'caption' ? P.paintText : P.paintShape)(c.getContext('2d'), l);
          existing.set(k, this.assets.put(c));
        }
        l.art = existing.get(k);
      }
    }
    record(next, label = 'Edit') {
      this.freezeAppearance(next);
      validate(next, this.assets);
      // Patches are pixels, not live filters. Flag a changed input instead of
      // silently repainting, deleting, or recomputing the user's repair.
      const patches = next.layers.filter((l) => l.repair && !l.repair.stale);
      if (patches.length) {
        const before = new Map(this.state.layers.map((l) => [l.id, l]));
        const after = new Map(next.layers.map((l) => [l.id, l]));
        const visual = (l) =>
          l && JSON.stringify({ ...l, name: null, aspect: null, locked: null, repair: null });
        for (const patch of patches) {
          if (!before.has(patch.id)) continue;
          const ids = patch.repair.inputs;
          const moved = ids.some((id) => visual(before.get(id)) !== visual(after.get(id)));
          const sequence = (d) =>
            d.layers
              .filter((l) => ids.includes(l.id))
              .map((l) => l.id)
              .join();
          if (moved || sequence(this.state) !== sequence(next)) patch.repair.stale = true;
        }
      }
      if (JSON.stringify(next) === JSON.stringify(this.state)) return;
      this.undoStack.push({ label, state: this.state });
      this.redoStack = [];
      this.finish(next, label);
    }
    finish(next, label) {
      this.state = next;
      this.revision++;
      this.generation++;
      if (this.undoStack.length > 80) this.undoStack.shift();
      this.trim();
      this.changed('edit', label);
    }
    trim() {
      // Keep editable sources live, but no history of full RGBA surfaces.
      const history = [...this.undoStack, ...this.redoStack];
      let bytes = 0;
      const active = refs(this.state);
      for (const [id, a] of this.assets.items) if (!active.has(id)) bytes += a.url.length;
      if (bytes > 96e6 && history.length > 2) {
        if (this.undoStack.length >= this.redoStack.length)
          this.undoStack.splice(0, Math.floor(this.undoStack.length / 2));
        else this.redoStack.splice(0, Math.floor(this.redoStack.length / 2));
      }
      this.assets.prune(
        this.state,
        [...this.undoStack, ...this.redoStack].map((a) => a.state)
      );
    }
    async history(redo = false) {
      const src = redo ? this.redoStack : this.undoStack,
        dst = redo ? this.undoStack : this.redoStack;
      check(src.length, redo ? 'Nothing to redo.' : 'Nothing to undo.');
      const next = src.at(-1);
      await this.assets.activate(next.state);
      dst.push({ state: this.state, label: next.label });
      src.pop();
      this.finish(next.state, (redo ? 'Redo ' : 'Undo ') + next.label);
    }
    async execute(step, inputs = {}) {
      return this.batch([step], inputs, step.op);
    }
    async batch(steps, inputs = {}, label = 'Edit') {
      check(!this.busy, 'Finish the current action first.');
      check(steps.length, 'No action supplied.');
      this.busy = true;
      const generation = this.generation;
      try {
        if (steps.length === 1) {
          const op = steps[0];
          if (op.op === 'undo' || op.op === 'redo') return await this.history(op.op === 'redo');
          if (op.op === 'select') {
            choose(this.state, op.ids);
            this.changed('selection');
            return;
          }
        }
        const next = copy(this.state);
        let result;
        for (const step of steps) result = await P.apply(this, next, step, inputs);
        this.freezeAppearance(next);
        await this.assets.stabilize(next);
        check(this.generation === generation, 'This edit was cancelled or its source changed.');
        this.record(next, label);
        return result;
      } finally {
        this.busy = false;
        this.trim();
      }
    }
    project({ history = true } = {}) {
      const now = this.state,
        keep = refs(now),
        undo = [];
      let bytes = 0;
      // Keep recent reversible steps. A flattened export never carries any of these source files.
      if (history)
        for (const h of [...this.undoStack].reverse().slice(0, 20)) {
          const extra = [...refs(h.state)].filter((id) => !keep.has(id));
          bytes +=
            JSON.stringify(h.state).length + extra.reduce((sum, id) => sum + this.assets.url(id).length, 0);
          if (bytes > 12e6) break;
          for (const id of extra) keep.add(id);
          undo.unshift(h);
        }
      return {
        format: 'peelroom',
        version: 1,
        revision: this.revision,
        scene: copy(now),
        undo: copy(undo),
        assets: Object.fromEntries([...keep].map((id) => [id, this.assets.url(id)])),
      };
    }
    selectedProject() {
      check(this.selected.length, 'Select an object to copy.');
      const project = this.project({ history: false });
      project.scene.layers = copy(this.selected);
      project.scene.mask = null;
      const keep = refs(project.scene);
      for (const id of Object.keys(project.assets)) if (!keep.has(id)) delete project.assets[id];
      project.scene.frame = P.bounds(project.scene.layers);
      project.scene.framed = true;
      project.scene.preferFrame = false;
      return project;
    }
    async load(file) {
      check(file && file.format === 'peelroom' && file.version === 1, 'Not a supported Peelroom project.');
      check(Number.isSafeInteger(file.revision) && file.revision >= 0, 'Missing project revision.');
      check(isRecord(file.assets) && Object.keys(file.assets).length <= 2048, 'Invalid embedded assets.');
      const bag = new Assets(),
        current = copy(file.scene),
        history = copy(file.undo || []);
      check(Array.isArray(history) && history.length <= 80, 'Invalid edit history.');
      const required = new Set([...refs(current), ...history.flatMap((x) => [...refs(x.state)])]);
      const live = refs(current);
      for (const id of required) {
        check(validId(id) && Object.hasOwn(file.assets, id), 'A referenced image is missing.');
        const data = file.assets[id],
          img = await P.decode(data);
        bag.put(img, data, id);
        if (!live.has(id)) bag.entry(id).image = null;
      }
      validate(current, bag);
      for (const old of history) {
        text(old.label);
        validate(old.state, bag);
      }
      check(!this.busy, 'Finish the current edit first.');
      this.cancel();
      this.assets = bag;
      this.renderer = new P.Renderer(bag);
      this.state = current;
      this.revision = file.revision;
      this.undoStack = history;
      this.redoStack = [];
      this.changed('open');
    }
  }
  Object.assign(P, {
    scene,
    layer,
    find,
    chosen,
    choose,
    insert,
    validId,
    text,
    refs,
    geometry,
    appearance,
    validateLayer,
    validate,
    Assets,
    Editor,
  });
})();
