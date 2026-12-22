// The UI and the recipe transport share this single set of editing operations.
(() => {
  'use strict';
  const P = window.Peel,
    {
      check,
      number,
      copy,
      uid,
      full,
      centerOf,
      sceneBounds,
      bounds,
      layer,
      insert,
      choose,
      find,
      chosen,
      geometry,
      appearance,
      rect,
      canvas,
      surface,
      outputURL,
    } = P;
  function group(d, op) {
    const ids = op.ids || [op.id || d.selection.at(-1)];
    check(
      Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length,
      'Choose one or more layers.'
    );
    return ids.map((id) => find(d, id));
  }
  function editable(items) {
    for (const l of items) check(!l.locked, 'Unlock ' + l.name + ' first.');
  }
  function photo(assets, id, name, at) {
    const a = assets.entry(id);
    return { ...layer('image', name, a.width, a.height, at), asset: id };
  }
  function freshImage(e, c, name, transform) {
    const l = photo(e.assets, e.assets.put(c), name, transform);
    Object.assign(l, transform);
    return l;
  }
  function setMask(e, d, l, c, details = {}) {
    choose(d, [l.id]);
    d.mask = { id: l.id, asset: e.assets.put(c), points: details.points || [], box: details.box || null };
    if (c.alternatives?.length) {
      const extras = c.alternatives;
      delete c.alternatives;
      d.mask.choices = [d.mask.asset, ...extras.map((alt) => e.assets.put(alt))];
    }
    if (c.width !== l.sw || c.height !== l.sh) d.mask.proxy = true;
    if (l.stack) {
      d.mask.space = 'stack';
      d.mask.sources = [...l.stack];
    }
  }
  function activeMask(e, d, l) {
    check(d.mask?.id === l.id, 'Select part of this layer first.');
    return e.assets.image(d.mask.asset);
  }
  function withCrop(e, d, l) {
    return P.constrain(activeMask(e, d, l), l.crop, l.sw, l.sh);
  }
  function arrange(d, ls, op) {
    const refs = ls.map((l) => l.id),
      set = new Set(refs),
      targets = d.layers.filter((l) => set.has(l.id));
    let others = d.layers.filter((l) => !set.has(l.id));
    const pos = d.layers.findIndex((l) => set.has(l.id));
    const dest = { front: others.length, back: 0, forward: pos + 1, backward: pos - 1 };
    const index = op.index !== undefined ? number(op.index, 'position', 0, others.length) : dest[op.to];
    check(Number.isFinite(index), 'Unknown layer order.');
    others.splice(Math.max(0, index), 0, ...targets);
    d.layers = others;
    choose(d, refs);
  }
  function align(ls, edge) {
    check(ls.length > 1, 'Choose at least two layers.');
    const box = bounds(ls);
    for (const l of ls) {
      const b = bounds([l]);
      switch (edge) {
        case 'left':
          l.x += box.x - b.x;
          break;
        case 'right':
          l.x += box.x + box.width - b.x - b.width;
          break;
        case 'top':
          l.y += box.y - b.y;
          break;
        case 'bottom':
          l.y += box.y + box.height - b.y - b.height;
          break;
        case 'centerX':
          l.x = box.x + box.width / 2;
          break;
        case 'centerY':
          l.y = box.y + box.height / 2;
          break;
        default:
          throw new Error('Unknown alignment.');
      }
    }
  }
  function captionStyle(l, s) {
    appearance(l, s);
    if (s.width !== undefined) l.wrap = number(s.width, 'text width', 1, 16384);
    P.validateLayer(l);
  }
  async function apply(e, d, s, inputs = {}) {
    check(s && typeof s.op === 'string', 'Expected an editing operation.');
    const { renderer: R, assets: A } = e;
    const at = centerOf(d.frame);
    const input = () => {
      check(typeof s.input === 'string' && Object.hasOwn(inputs, s.input), 'Missing image input: ' + s.input);
      return inputs[s.input];
    };
    switch (s.op) {
      case 'title':
        d.title = P.text(s.title, 'document title').trim() || 'Untitled';
        return;
      case 'frame':
        d.frame = { x: s.x, y: s.y, width: s.width, height: s.height };
        d.framed = true;
        d.preferFrame = true;
        return;
      case 'addImage': {
        const l = photo(A, await A.add(input()), 'Photo', at);
        if (!d.layers.length && !d.framed) {
          l.x = l.width / 2;
          l.y = l.height / 2;
          d.frame = { x: 0, y: 0, width: l.width, height: l.height };
          d.framed = true;
        }
        geometry(l, s);
        return insert(d, l);
      }
      case 'replaceImage': {
        const old = find(d, s.id || d.selection.at(-1));
        editable([old]);
        check(['image', 'shape'].includes(old.type), 'Replace an image or a shape, not a caption.');
        const fit = s.fit || 'cover';
        check(['contain', 'cover', 'stretch'].includes(fit), 'Use cover, contain or stretch.');
        const l = photo(A, await A.add(input()), s.name || old.name, old);
        // Replace contents, not the layer. Keep its stack index, transform,
        // visibility and adjustments, but not a different photograph’s alpha.
        for (const k of [
          'id',
          'width',
          'height',
          'rotation',
          'flipX',
          'flipY',
          'aspect',
          'opacity',
          'visible',
          'effects',
        ])
          l[k] = old[k];
        const scale =
          fit === 'contain'
            ? Math.min(l.width / l.sw, l.height / l.sh)
            : Math.max(l.width / l.sw, l.height / l.sh);
        if (fit === 'contain') {
          l.width = l.sw * scale;
          l.height = l.sh * scale;
        }
        if (fit === 'cover') {
          const w = Math.min(1, l.width / l.sw / scale),
            h = Math.min(1, l.height / l.sh / scale);
          l.crop = { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
        }
        d.layers[d.layers.indexOf(old)] = l;
        d.mask = null;
        choose(d, [l.id]);
        return l;
      }
      case 'caption': {
        const fontSize = s.fontSize ?? Math.max(16, Math.min(120, Math.round(d.frame.width * 0.086)));
        const l = {
          ...layer('caption', 'Caption', 1, 1, at),
          text: 'Your caption',
          font: 'Anton',
          fontSize,
          fill: '#ffffff',
          outline: '#101015',
          outlineWidth: Math.round(fontSize * 0.09),
          align: 'center',
          wrap: 0,
          lineSpacing: 1.14,
          italic: false,
        };
        captionStyle(l, s);
        P.reflow(l, true);
        geometry(l, { ...s, width: undefined });
        return insert(d, l);
      }
      case 'drawing':
      case 'shape': {
        const drawing = s.op === 'drawing',
          w = s.width ?? (drawing ? d.frame.width : Math.min(d.frame.width, d.frame.height) * 0.32),
          h = s.height ?? (drawing ? d.frame.height : w);
        if (drawing) {
          const l = layer(
            'drawing',
            s.name || 'Ink',
            Math.max(1, Math.round(w)),
            Math.max(1, Math.round(h)),
            at
          );
          geometry(l, s);
          return insert(d, l);
        }
        const m = Math.min(1, 2048 / Math.max(w, h));
        const l = {
          ...layer(
            'shape',
            s.shape || 'Shape',
            Math.max(1, Math.round(w * m)),
            Math.max(1, Math.round(h * m)),
            at
          ),
          aspect: false,
          shape: 'rect',
          radius: 0,
          fill: '#ffda59',
          stroke: '#18191f',
          strokeWidth: 0,
        };
        appearance(l, s);
        geometry(l, { ...s, width: w, height: h });
        return insert(d, l);
      }
      case 'select':
        choose(d, s.ids);
        return;
      case 'clearMask':
        d.mask = null;
        return;
      case 'insert': {
        // Import layers, not another editor's history, active tool or selection.
        // Stage everything before changing the destination. IDs from unrelated
        // files can collide; copy content, then remap asset and patch links.
        const file = input();
        check(file?.format === 'peelroom' && file.scene, 'Insert needs a .peel input.');
        const old = new P.Editor();
        await old.load({ ...file, undo: [], scene: { ...file.scene, mask: null } });
        const layers = old.state.layers;
        const extent = bounds(layers),
          c = centerOf(extent),
          mid = d.layers.length || d.framed ? at : c;
        const scale = s.width !== undefined ? number(s.width, 'width', 0.01) / extent.width : 1;
        const ids = new Map();
        for (const l of layers) {
          for (const prop of ['asset', 'alpha', 'art'])
            if (l[prop]) {
              const a = l[prop];
              if (!ids.has(a)) ids.set(a, await A.add(old.assets.url(a)));
              l[prop] = ids.get(a);
            }
          l.x = c.x + (l.x - c.x) * scale;
          l.y = c.y + (l.y - c.y) * scale;
          l.width *= scale;
          l.height *= scale;
        }
        const dx = (s.x !== undefined ? number(s.x, 'x') : mid.x) - c.x;
        const dy = (s.y !== undefined ? number(s.y, 'y') : mid.y) - c.y;
        return apply(e, d, { op: 'insertLayers', layers, dx, dy });
      }
      case 'insertLayers': {
        // In-memory clipboard only, no external image paths.
        check(Array.isArray(s.layers) && s.layers.length, 'Empty clipboard.');
        const ids = [],
          remap = new Map(s.layers.map((l) => [l.id, uid()]));
        if (!d.layers.length && !d.framed) {
          const frame = bounds(s.layers);
          d.frame = { ...frame, x: frame.x + (s.dx || 0), y: frame.y + (s.dy || 0) };
          d.framed = true;
        }
        for (const previous of s.layers) {
          const l = copy(previous);
          l.id = remap.get(l.id);
          if (l.repair) {
            if (l.repair.inputs.every((id) => remap.has(id)))
              l.repair.inputs = l.repair.inputs.map((id) => remap.get(id));
            else delete l.repair;
          }
          l.locked = false;
          l.x += s.dx || 0;
          l.y += s.dy || 0;
          if (l.asset) await A.ensure(l.asset);
          if (l.art) await A.ensure(l.art);
          if (l.alpha) await A.ensure(l.alpha);
          insert(d, l);
          ids.push(l.id);
        }
        choose(d, ids);
        return d.layers.at(-1);
      }
    }
    const ls = group(d, s),
      owner = ls[0],
      index = d.layers.indexOf(owner);
    const prior = d.mask?.id === owner.id ? d.mask : null;
    const stack = prior?.space === 'stack';
    const painting = s.op === 'mask' && (s.space || prior?.space) === 'stack';
    const continues = stack && ['feather', 'invertMask', 'offsetMask', 'seam'].includes(s.op);
    if (stack && ['lift', 'erase', 'repair'].includes(s.op))
      throw Error('A stack mask is for Seam. Use a layer selection for this edit.');
    const sources = s.sources || prior?.sources;
    if ((painting || continues) && stack && (s.mode !== 'replace' || s.op !== 'mask'))
      check(
        JSON.stringify(sources) === JSON.stringify(prior.sources),
        'Start a new mask when changing the seam layers.'
      );
    const l = painting || continues ? P.stackPlane(d, sources, owner.id) : owner;
    if (d.mask?.space === 'stack' && !painting && !continues) d.mask = null;
    if (s.op === 'transform') {
      if (ls.some((l) => l.locked) && !['locked', 'visible', 'name'].some((k) => s[k] !== undefined))
        editable(ls);
      for (const item of ls) {
        if (
          item.locked &&
          s.locked !== false &&
          ['x', 'y', 'width', 'height', 'rotation', 'flipX', 'flipY', 'opacity'].some(
            (k) => s[k] !== undefined
          )
        )
          editable([item]);
        geometry(item, s);
      }
      return l;
    }
    if (s.op === 'duplicate') {
      const copies = d.layers
        .filter((item) => ls.includes(item))
        .map((item) => ({
          ...copy(item),
          id: uid(),
          locked: false,
          name: (item.name + ' copy').slice(0, 200),
          x: item.x + (s.dx ?? 18),
          y: item.y + (s.dy ?? 18),
        }));
      d.layers.push(...copies);
      choose(
        d,
        copies.map((l) => l.id)
      );
      return copies.at(-1);
    }
    editable(ls);
    switch (s.op) {
      case 'delete':
        d.layers = d.layers.filter((l) => !ls.includes(l));
        choose(
          d,
          d.selection.filter((id) => !ls.some((l) => l.id === id))
        );
        return;
      case 'order':
        arrange(d, ls, s);
        return l;
      case 'align':
        align(ls, s.edge);
        return l;
      case 'text': {
        check(l.type === 'caption', 'Select a caption.');
        captionStyle(l, s);
        P.reflow(l);
        geometry(l, { ...s, width: undefined });
        if (l.id === d.mask?.id) d.mask = null;
        return l;
      }
      case 'style':
        check(l.type === 'shape', 'Select a shape.');
        appearance(l, s);
        return l;
      case 'effects': {
        check(s.values && typeof s.values === 'object' && !Array.isArray(s.values), 'Provide effect values.');
        l.effects = s.reset ? {} : { ...l.effects, ...s.values };
        return l;
      }
      case 'crop':
        P.setCrop(l, s.rect);
        return l;
      case 'stroke': {
        const stroke = {
          points: copy(s.points),
          color: s.color || '#18191c',
          radius: s.radius,
          opacity: s.opacity ?? 1,
          erase: !!s.erase,
        };
        l.strokes.push(stroke);
        return l;
      }
      case 'clearStrokes':
        l.strokes = [];
        return l;
      case 'restore': {
        if (s.what === 'alpha' || !s.what) l.alpha = null;
        if (s.what === 'crop' || !s.what) P.setCrop(l, full);
        if (!s.what) {
          l.strokes = [];
          l.effects = {};
        }
        return l;
      }
      case 'merge': {
        check(ls.length >= 2 && ls.every((o) => o.visible), 'Select at least two visible layers.');
        const ids = ls.map((l) => l.id),
          box = bounds(ls);
        const c = R.output(d, { ids, bounds: box }),
          first = d.layers.findLastIndex((l) => ls.includes(l));
        const result = freshImage(e, c, s.name || 'Merged', {
          ...centerOf(box),
          width: box.width,
          height: box.height,
        });
        const prior = d.layers.slice(0, first).filter((item) => !ls.includes(item)).length;
        d.layers = d.layers.filter((l) => !ls.includes(l));
        return insert(d, result, prior);
      }
      case 'split': {
        const parts = P.components(R.pixels(l), l.crop, s.minimum ?? 1);
        check(parts.length > 1, 'This is one connected piece. Leave transparent gaps between stickers.');
        const items = parts.map((p, i) => ({
          ...freshImage(e, p.image, 'Piece ' + (i + 1), P.trimFrame(l, p.region)),
          opacity: l.opacity,
        }));
        d.layers.splice(index, 1, ...items);
        choose(
          d,
          items.map((l) => l.id)
        );
        return items[0];
      }
      case 'segment':
      case 'foreground': {
        const c = await e.analysis.analyze(l, s, R);
        setMask(e, d, l, c, { points: copy(s.points || []), box: s.box ? rect(s.box) : null });
        return l;
      }
      case 'mask': {
        const existing = d.mask?.id === l.id && painting === stack ? A.image(d.mask.asset) : null;
        const m = P.paintMask(existing, l, s, s.input !== undefined ? await P.decode(input()) : null);
        setMask(e, d, l, m);
        if (sources) d.mask.sources = [...sources];
        return l;
      }
      case 'wand': {
        const m = P.wand(R.pixels(l), s.point, number(s.tolerance ?? 30, 'tolerance', 0, 255));
        const existing = d.mask?.id === l.id ? A.image(d.mask.asset) : null;
        setMask(e, d, l, s.mode === 'replace' || !existing ? m : P.paintMask(existing, l, s, m));
        return l;
      }
      case 'chooseMask': {
        const options = d.mask?.id === l.id && d.mask.choices;
        check(
          Array.isArray(options) && Number.isSafeInteger(s.index) && options[s.index],
          'Choose an available mask index.'
        );
        d.mask.asset = options[s.index];
        return l;
      }
      case 'invertMask':
        setMask(e, d, l, P.invert(activeMask(e, d, l), l.sw, l.sh));
        return l;
      case 'refineMask': {
        check(!stack, 'Choose a selection on one layer to refine its edges.');
        const refined = P.refineMask(R.pixels(l), activeMask(e, d, l), s.radius);
        setMask(e, d, l, refined);
        return l;
      }
      case 'offsetMask': {
        const adjusted = P.offsetMask(activeMask(e, d, l), s.pixels);
        setMask(e, d, l, adjusted);
        return l;
      }
      case 'feather': {
        const m = P.maskSurface(activeMask(e, d, l), l.sw, l.sh),
          im = P.rgba(m);
        P.boxBlur(im.data, l.sw, l.sh, Math.round(number(s.radius, 'radius', 0, 96)));
        P.put(m, im);
        setMask(e, d, l, m);
        return l;
      }
      case 'lift':
      case 'erase': {
        const mode = s.op === 'erase' ? 'erase' : s.mode || 'copy';
        const place = (item) => {
          item.opacity = l.opacity;
          item.x += number(s.dx ?? 0, 'horizontal offset');
          item.y += number(s.dy ?? 0, 'vertical offset');
          d.mask = null;
          return insert(d, item, s.front ? d.layers.length : index + 1);
        };
        if (mode === 'moveHeal') {
          // One history entry, with a repair above the intact donor and below
          // the newly movable piece. Failure leaves the original selection.
          const selection = d.mask;
          const piece = await apply(e, d, { ...s, mode: 'copy' }, inputs);
          choose(d, [l.id]);
          d.mask = selection;
          await apply(e, d, { op: 'repair', id: l.id }, inputs);
          choose(d, [piece.id]);
          return piece;
        }
        check(['cut', 'copy', 'isolate', 'erase'].includes(mode), 'Use copy, cut, moveHeal or isolate.');
        if (mode === 'copy' && d.mask?.proxy) {
          const { region, pixels } = P.copyWindow(R.pixels(l), activeMask(e, d, l), l);
          const item = freshImage(e, pixels, s.name || 'Cutout', P.trimFrame(l, region));
          return place(item);
        }
        const m = withCrop(e, d, l),
          r = P.maskBox(m, 1);
        let piece;
        if (mode === 'copy' || mode === 'cut') {
          const pixels = P.extract(R.pixels(l), m, r);
          piece = freshImage(e, pixels, s.name || 'Cutout', P.trimFrame(l, r));
        }
        if (mode !== 'copy')
          l.alpha = A.put(P.combineAlpha(l.alpha ? A.image(l.alpha) : null, m, mode !== 'isolate'));
        d.mask = null;
        P.release(m);
        if (piece) return place(piece);
        return l;
      }
      case 'repair':
      case 'seam': {
        const m = withCrop(e, d, l),
          r = P.maskBox(m, 1);
        let sources;
        if (s.op === 'seam') {
          sources = s.sources || d.mask?.sources || d.layers.filter((a) => a.visible).map((a) => a.id);
          check(
            Array.isArray(sources) &&
              sources.length &&
              sources.includes(l.id) &&
              new Set(sources).size === sources.length,
            'Select the layers that form the seam.'
          );
          for (const id of sources) check(find(d, id).visible, 'Show every source layer before blending.');
        }
        const src = s.op === 'seam' ? P.toSourceComposite(d, l, R, sources) : surface(R.pixels(l));
        const result = await e.analysis.repair(s.op, src, m);
        // Regardless of provider, no outside pixels may enter the patch.
        const patch = P.extract(result, m, r);
        const item = freshImage(e, patch, s.op === 'seam' ? 'Seam patch' : 'Repair patch', P.trimFrame(l, r));
        item.repair = { kind: s.op, inputs: sources || [l.id], stale: false };
        d.mask = null;
        P.release(src);
        P.release(result);
        P.release(m);
        return insert(d, item, s.op === 'seam' ? d.layers.length : index + 1);
      }
      default:
        throw new Error('Unsupported operation: ' + s.op);
    }
  }
  function summary(d) {
    return d.layers.map((l) => {
      const {
        id,
        name,
        type,
        x,
        y,
        width,
        height,
        rotation,
        visible,
        locked,
        opacity,
        flipX,
        flipY,
        aspect,
        crop,
        sw,
        sh,
      } = l;
      const item = {
        id,
        name,
        type,
        x,
        y,
        width,
        height,
        rotation,
        visible,
        locked,
        opacity,
        flipX,
        flipY,
        aspect,
        crop,
        sourceWidth: sw,
        sourceHeight: sh,
        masked: !!l.alpha,
        activeMask: d.mask?.id === id,
      };
      if (l.repair) item.patch = { kind: l.repair.kind, stale: !!l.repair.stale };
      if (type === 'caption')
        Object.assign(item, {
          text: l.text,
          font: l.font,
          fontSize: l.fontSize,
          fill: l.fill,
          outline: l.outline,
        });
      if (type === 'shape') Object.assign(item, { shape: l.shape, fill: l.fill });
      if (d.mask?.id === id) Object.assign(item, { points: d.mask.points, box: d.mask.box });
      if (d.mask?.id === id && d.mask.choices) {
        item.maskChoices = d.mask.choices.length;
        item.maskIndex = d.mask.choices.indexOf(d.mask.asset);
      }
      return copy(item);
    });
  }
  // Run in an isolated document. Only materialize files once every step and export succeeds.
  async function run(req) {
    const e = new P.Editor();
    let step;
    try {
      check(req && typeof req === 'object', 'Expected a recipe.');
      if (req.picker !== undefined) {
        check(
          ['auto', 'basic', 'vision', 'pocket'].includes(req.picker),
          'Use auto, basic, vision or pocket.'
        );
        e.analysis.picker = req.picker;
        if (['vision', 'pocket'].includes(req.picker)) {
          const f = await e.analysis.status();
          check(f.picker === req.picker, 'Requested picker not available in this host.');
        }
      }
      await P.loadFonts();
      if (req.project) await e.load(req.project);
      if (req.expectedRevision !== undefined)
        check(
          req.expectedRevision === e.revision,
          'Revision mismatch. Expected ' +
            req.expectedRevision +
            ', found ' +
            e.revision +
            '. Inspect the project first.'
        );
      const refs = Object.create(null),
        outputs = Object.create(null),
        steps = req.steps || [];
      const resolve = (k) => refs[k] || k;
      check(
        Array.isArray(steps) && Array.isArray(req.outputs || []),
        'Expected arrays of operations and outputs.'
      );
      for (const [i, raw] of steps.entries()) {
        step = i;
        const s = P.validateStep(copy(raw));
        if (s.id !== undefined) s.id = resolve(s.id);
        if (s.ids) s.ids = s.ids.map(resolve);
        if (s.sources) s.sources = s.sources.map(resolve);
        check(s.op !== 'insertLayers', 'Use addImage for external material.');
        if (s.ref !== undefined)
          check(typeof s.ref === 'string' && s.ref && !Object.hasOwn(refs, s.ref), 'Choose a unique ref.');
        const result = await e.execute(s, req.inputs || {});
        if (s.ref) {
          check(result?.id, 'This step has no layer to name.');
          refs[s.ref] = result.id;
        }
      }
      step = undefined;
      for (const o of req.outputs || []) {
        check(o.key && !Object.hasOwn(outputs, o.key), 'Duplicate or empty output key.');
        if (o.kind === 'project') {
          check(
            o.area === undefined || o.area === 'all' || o.area === 'selection',
            'A layered project can contain all or selected layers.'
          );
          outputs[o.key] = o.area === 'selection' ? e.selectedProject() : e.project();
        } else if (o.kind === 'mask') {
          const l = find(e.state, resolve(o.id));
          const id = e.state.mask?.id === l.id ? e.state.mask.asset : l.alpha;
          check(id, 'No mask on this layer.');
          if (e.state.mask?.asset === id && e.state.mask.proxy) {
            const c = P.maskSurface(e.assets.image(id), l.sw, l.sh);
            outputs[o.key] = outputURL(c);
            P.release(c);
          } else outputs[o.key] = e.assets.url(id);
        } else {
          check(['preview', 'jpeg', 'png'].includes(o.kind), 'Unknown output format.');
          const opts = {
            kind: o.kind,
            background: o.background,
            area: o.area,
            scale: o.scale,
            maxEdge: o.maxEdge,
          };
          if (o.kind === 'preview') opts.maxEdge ??= 1024;
          const c = e.renderer.output(e.state, opts);
          outputs[o.key] = outputURL(c, o.kind === 'jpeg' ? 'jpeg' : 'png');
          P.release(c);
        }
      }
      return {
        ok: true,
        revision: e.revision,
        layers: summary(e.state),
        selection: e.state.selection,
        refs,
        outputs,
        frame: e.state.frame,
        methods: e.analysis.trace,
      };
    } catch (error) {
      return { ok: false, error: error?.message || String(error), ...(step !== undefined ? { step } : {}) };
    } finally {
      e.analysis.reset();
    }
  }
  Object.assign(P, { apply, run, summary, align, captionStyle });
})();
