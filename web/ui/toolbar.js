(() => {
  'use strict';
  const P = window.Peel,
    { button: b, icon, escape: esc } = P;
  const line = '<span class="rule"></span>',
    gap = '<span class="flex"></span>';
  const controls = [
    ['move', 'pointer', 'Select & move', 'V', 'Move'],
    ['hand', 'hand', 'Pan canvas', 'H', 'Hand'],
    ['select', 'segment', 'Pick a subject', 'S', 'Pick'],
    ['foreground', 'foreground', 'Remove background', 'B', 'Cutout'],
    ['draw', 'brush', 'Draw', 'D', 'Draw'],
    ['erase', 'eraser', 'Erase pixels', 'E', 'Erase'],
    ['repair', 'repair', 'Magic eraser', 'R', 'Repair'],
    ['seam', 'seam', 'Blend a seam', 'I', 'Seam'],
    ['crop', 'crop', 'Crop layer', 'C', 'Crop'],
    ['effects', 'settings', 'Adjust image', 'F', 'Adjust'],
    ['caption', 'type', 'Add caption', 'T', 'Text'],
    ['shapes', 'shapes', 'Add shape', 'U', 'Shape'],
    ['shelf', 'library', 'Library', 'L', 'Library'],
  ];
  const shortcuts = Object.fromEntries(controls.map(([id, , , k]) => [k.toLowerCase(), id]));
  const knowledge = {
    move: 'Drag an object to move it. Drag empty space to select a set. Resize with the corner grips, or turn the circular handle.',
    hand: 'Drag to pan. You can also use two fingers anywhere, or hold Space while dragging.',
    select:
      'Tap the part to keep. Add a point to include more or subtract one to exclude a neighbor. Brush over tricky edges. Drag inside the tint with + or the pointer to place a copy. Choose Use selection to cut or heal.',
    foreground:
      'Find the main subject automatically. Review the mask, then isolate the subject or make a movable copy.',
    draw: 'Paint on the selected layer. Change the width or color in the bottom bar. Two fingers still move the camera.',
    erase:
      'Brush to make pixels transparent. This reveals whatever is underneath. For a filled hole, use Magic eraser instead.',
    repair:
      'Brush over something to remove. Repair borrows nearby detail and puts the result on a separate layer.',
    seam: 'Paint over a join, even across two adjoining photos. The new patch blends the selected layers, or the visible stack, without merging them.',
    crop: 'Pull the grips to trim just this layer. Restore brings back all the original edges. Use Frame to crop the export instead.',
    effects:
      'Adjust color, brightness, blur and grain. All adjustments stay editable. Use the eye to compare.',
    caption:
      'Add editable type with a stroke and fill. Double-click or double-tap a caption to edit its words.',
    shapes: 'Add a shape or arrow. Drag the grips, change the fill, or duplicate it.',
    shelf:
      'Reopen a project, insert saved cutouts, or start with a ready-made layout. This library lives on this device.',
    export:
      'Export a flat PNG or JPEG. Choose the whole board, your selection or an export frame. Save a project to keep the layers.',
    save: 'A .peel project includes the underlying originals, recent undo steps, masks and editable type. Share a PNG for just the visible pixels.',
    import:
      'Choose one or more images, paste, or drop them on the canvas. Your first import replaces the unedited example. Open multiple files to place sources beside the first photo, ready to pick from. Export Frame for just the first photo’s area.',
    layers:
      'Tap a thumbnail to reach a covered layer. Drag to reorder. Use Select several or Shift to choose more than one.',
    multi:
      'Choose more than one layer by tapping layers or objects. Tap again to stop extending the selection.',
    fit: 'Fit all visible objects. The camera moves; the document does not.',
    frame:
      'Adjust the area you want to export. Everything outside your frame is kept in the editable document.',
  };
  function markup() {
    const txt = (id, k, n, cls = '') => b(id, k, n, { text: true, cls });
    return (
      '<header class="bar">' +
      '<div class="identity"><button class="wordmark" data-action="fileMenu" aria-label="Peelroom menu"><img width="32" height="32" src="assets/mark.svg" alt=""><span>Peelroom</span></button>' +
      line +
      '<button type="button" class="document" data-action="fileMenu" aria-label="Project options"><span data-role="title">Untitled</span>' +
      icon('chevron', 15) +
      '</button>' +
      '<span class="saved" data-role="status"></span></div>' +
      gap +
      '<div class="barActions">' +
      b('undo', 'undo', 'Undo') +
      b('redo', 'redo', 'Redo') +
      line +
      b('save', 'save', 'Save project', { text: 'Save', cls: 'saveBtn' }) +
      txt('import', 'addPhoto', 'Add photo', 'darkBtn importBtn') +
      b('export', 'export', 'Export', { text: 'Export', cls: 'primary exportBtn' }) +
      '</div></header>' +
      '<div class="space" data-role="mat"><canvas data-role="stage" class="stage" tabindex="0" aria-label="Editing canvas"></canvas>' +
      '<div data-role="blank" class="empty" hidden><img src="assets/mark.svg" alt=""><h1>Start with a photo</h1><p>Drop an image here or paste from the clipboard.</p><div>' +
      txt('import', 'addPhoto', 'Add photo', 'primary') +
      txt('open', 'folder', 'Open project', 'darkBtn') +
      '</div><button data-action="example" class="textLink">Try the example</button></div>' +
      '<nav data-role="rail" class="tools surface" aria-label="Editing tools"></nav>' +
      '<aside data-role="stack" class="stack surface"><div class="stackHead"><strong>Layers</strong><span data-role="count" class="count"></span>' +
      gap +
      b('multi', 'selectAll', 'Select several', { size: 17 }) +
      b('layers', 'chevron', 'Hide layers', { size: 17 }) +
      '</div>' +
      '<div class="layerList" data-role="list" role="list" aria-label="Layer order"></div>' +
      '<div class="stackFoot">' +
      b('backward', 'down', 'Move backward', { size: 17 }) +
      b('forward', 'up', 'Move forward', { size: 17 }) +
      line +
      b('duplicate', 'duplicate', 'Duplicate', { size: 17 }) +
      b('savePiece', 'heart', 'Keep in library', { size: 17 }) +
      b('delete', 'trash', 'Delete', { size: 17 }) +
      '</div></aside>' +
      '<div class="stackReopen" data-role="reopen" hidden>' +
      b('layers', 'layers', 'Show layers', { cls: 'surface' }) +
      '</div>' +
      '<div class="miniMap surface" data-role="overview" hidden><canvas data-role="map" width="312" height="190" aria-label="Overview • drag to navigate"></canvas></div>' +
      '<div class="viewbar surface">' +
      b('zoomOut', 'minus', 'Zoom out', { size: 16 }) +
      '<button data-action="actual" data-role="zoomText" data-tip="Actual pixels">100%</button>' +
      b('zoomIn', 'plus', 'Zoom in', { size: 16 }) +
      line +
      b('fit', 'fit', 'Fit all', { size: 17 }) +
      b('overview', 'frame', 'Overview', { size: 17 }) +
      '</div>' +
      '<div class="lower"><span data-role="fps" hidden></span><button data-action="frame" class="dimensions" data-role="dimensions"></button>' +
      b('help', 'help', 'Help & shortcuts', { size: 19 }) +
      '</div>' +
      '<div class="hint" data-role="hint" hidden></div>' +
      '<div data-role="dock" class="dock surface" hidden></div>' +
      '<button type="button" class="mobileLayers surface" aria-label="Toggle layers" data-action="layers">' +
      icon('layers', 19) +
      '</button>' +
      '<div data-role="drop" class="dropZone" hidden>' +
      icon('photo', 36) +
      'Drop photos to add layers</div>' +
      '</div><div class="clickAway" data-role="shade" hidden></div><section class="popover surface" role="dialog" data-role="pop" hidden></section>' +
      '<section class="panel surface" role="dialog" data-role="panel" hidden></section>' +
      '<div class="tip" data-role="tip" role="tooltip" hidden></div><div class="toast" data-role="toast" role="status" aria-live="polite" hidden></div>' +
      '<div class="working surface" data-role="busy" hidden><span class="spin"></span><span data-role="busyText"></span>' +
      b('stop', 'close', 'Cancel') +
      '</div>' +
      '<input hidden type="file" data-role="pictures" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,image/avif,image/gif,image/bmp" multiple>' +
      '<input hidden type="file" data-role="pieces" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,image/avif,image/gif,image/bmp" multiple>' +
      '<input hidden type="file" data-role="project" accept=".peel,application/json">'
    );
  }
  const toolbar = {
    refresh() {
      const d = this.doc,
        l = this.active,
        n = d.selection.length;
      this.$('title').textContent = d.title;
      this.root.dataset.tool = this.tool;
      this.$('blank').hidden = !!d.layers.length || this.tool === 'frame';
      this.$('stack').hidden = this.stackClosed || !d.layers.length;
      this.$('reopen').hidden = !this.stackClosed || !d.layers.length;
      this.$('count').textContent = d.layers.length;
      const disabled = (id, on) => {
        for (const el of this.root.querySelectorAll('[data-action="' + id + '"]')) el.disabled = !!on;
      };
      disabled('undo', !this.editor.canUndo);
      disabled('redo', !this.editor.canRedo);
      disabled('export', !d.layers.length);
      for (const id of ['duplicate', 'delete', 'savePiece', 'forward', 'backward']) disabled(id, !n);
      disabled('savePiece', !n || !this.shelf);
      this.root.querySelector('[data-action=multi]')?.setAttribute('aria-pressed', String(this.multi));
      this.$('fps').hidden = !this.stats;
      this.syncRail();
      this.syncLayers();
      this.syncDock();
      this.syncReadout();
      this.stage?.invalidate();
    },
    syncRail() {
      const mobile = this.compact;
      const items = mobile
        ? [
            'move',
            'select',
            'caption',
            'shapes',
            'draw',
            'erase',
            'foreground',
            'repair',
            'crop',
            'effects',
            'seam',
            'hand',
            'shelf',
          ]
        : controls.map((a) => a[0]);
      const root = this.$('rail'),
        x = root.scrollLeft;
      root.innerHTML = items
        .map((id) => {
          const [, glyph, title, key, short] = controls.find((a) => a[0] === id);
          return (
            (!mobile && ['select', 'draw', 'crop', 'caption', 'shelf'].includes(id) ? line : '') +
            b(id, glyph, title, {
              text: mobile ? short : null,
              active: this.tool === id || this.panel === id,
              key: mobile ? '' : key,
              size: mobile ? 21 : 22,
              cls: 'toolButton',
            })
          );
        })
        .join('');
      root.scrollLeft = x;
    },
    syncReadout() {
      const f = this.frameDraft || this.doc.frame,
        l = this.active,
        r = this.cropDraft;
      const label = Math.round(f.width) + ' × ' + Math.round(f.height);
      this.$('dimensions').textContent = label + ' px';
      const out = this.$('readout');
      if (out)
        out.textContent =
          this.tool === 'crop' && r && l ? Math.round(r.w * l.sw) + ' × ' + Math.round(r.h * l.sh) : label;
    },
    syncLayers() {
      const list = this.$('list'),
        d = this.doc,
        ls = [...d.layers].reverse(),
        mobile = this.compact;
      const scroll = { x: list.scrollLeft, y: list.scrollTop };
      if (this.reorder) return;
      list.innerHTML = ls
        .map(
          (l, idx) =>
            '<div role="listitem" data-row="' +
            l.id +
            '" class="row' +
            (l.visible ? '' : ' muted') +
            (d.selection.includes(l.id) ? ' selected' : '') +
            '" style="--tone:' +
            P.tone(l) +
            '">' +
            '<button type="button" class="layerPick" aria-label="Select ' +
            esc(l.name) +
            '" aria-pressed="' +
            d.selection.includes(l.id) +
            '" data-action="layer:' +
            l.id +
            '">' +
            '<div class="thumb"><canvas width="80" height="80"></canvas><i>' +
            (ls.length - idx) +
            '</i></div><span>' +
            esc(l.name) +
            (l.repair?.stale ? ' · check' : '') +
            '</span></button>' +
            b('lock:' + l.id, l.locked ? 'lock' : 'unlock', l.locked ? 'Unlock' : 'Lock position', {
              size: 15,
              cls: l.locked ? 'locked' : 'toggle',
            }) +
            b('eye:' + l.id, l.visible ? 'eye' : 'eyeOff', l.visible ? 'Hide layer' : 'Show layer', {
              size: 15,
              cls: l.visible ? 'toggle' : 'hiddenEye',
            }) +
            '</div>'
        )
        .join('');
      const rr = this.editor.renderer;
      list.querySelectorAll('.thumb canvas').forEach((c, i) => {
        const l = ls[i],
          context = c.getContext('2d'),
          bounds = P.bounds([l]);
        const k = Math.min(80 / bounds.width, 80 / bounds.height);
        context.translate(40, 40);
        context.scale(k, k);
        context.translate(-l.x, -l.y);
        try {
          rr.drawLayer(context, l, null, 1);
        } catch {}
      });
      list.scrollLeft = scroll.x;
      list.scrollTop = scroll.y;
    },
    syncDock() {
      if (!this.doc.mask && this.sub === 'lift') this.sub = 'plus';
      const el = this.$('dock'),
        d = this.doc,
        l = this.active,
        ls = P.chosen(d),
        n = ls.length,
        tool = this.tool,
        sub = this.sub;
      const t = (id, k, text, opts = {}) => b(id, k, text, { text: true, size: 18, ...opts });
      const i = (id, k, text, active) => b(id, k, text, { size: 19, active });
      const done = b('done', 'check', 'Done', { text: true, cls: 'primary', size: 17 });
      const cancel = i('cancel', 'close', 'Exit tool');
      const slider = () =>
        '<label class="sizeControl" data-tip="Brush diameter"><span class="sizeDot" style="background:' +
        esc(tool === 'draw' ? this.ink : '#e7e9ef') +
        '"></span><input type="range" aria-label="Brush size" data-param="radius" min="1" max="' +
        Math.max(80, Math.ceil((l?.sw || 500) / 8), this.radius) +
        '" step="1" value="' +
        this.radius +
        '"><output>' +
        Math.round(2 * this.radius) +
        '</output></label>';
      let html = '',
        hint =
          tool === 'move' && ls.some((a) => a.repair?.stale)
            ? 'Source changed · Check this patch or hide it'
            : '';
      if (tool === 'frame' || tool === 'crop') {
        html =
          cancel +
          '<strong>' +
          (tool === 'frame' ? 'Export frame' : 'Crop') +
          '</strong><span data-role="readout" class="readout"></span>' +
          i('resetRegion', 'reset', 'Restore original bounds') +
          i('ratio', 'frame', 'Aspect presets') +
          done;
        hint = 'Drag the grips to change the ' + (tool === 'crop' ? 'crop' : 'frame');
      } else if (tool === 'hand')
        html =
          t('move', 'pointer', 'Move objects') +
          i('fit', 'fit', 'Fit all') +
          i('fitSelection', 'shrink', 'Fit selection') +
          done;
      else if (l && ['select', 'repair', 'seam'].includes(tool)) {
        const action = (id, k, text) =>
          t(id, k, text, { disabled: !d.mask || !!this.pendingPick, cls: 'primary' });
        const opt = (id, k, text) => i('sub:' + id, k, text, sub === id);
        const compactMask = this.compact && tool === 'select';
        html = compactMask ? '<div class="maskBrushes">' : cancel;
        if (tool === 'select') {
          html +=
            opt('plus', 'plus', 'Include point') +
            opt('minus', 'minus', 'Exclude point') +
            opt('box', 'box', 'Select by box') +
            opt('paint', 'brush', 'Brush in') +
            opt('remove', 'eraser', 'Brush out') +
            opt('lasso', 'lasso', 'Draw a lasso') +
            opt('wand', 'pick', 'Color wand') +
            (d.mask ? opt('lift', 'pointer', 'Drag selection to copy') : '');
        } else html += opt('paint', 'brush', 'Paint the area') + opt('remove', 'eraser', 'Unpaint');
        const review =
          tool === 'select' && d.mask ? i('reviewMask', 'eye', 'Check edges', !!this.review) : '';
        if (compactMask)
          html +=
            '</div><div class="maskActions">' + cancel + review + i('maskMore', 'more', 'Mask options') + gap;
        if (['paint', 'remove'].includes(sub)) html += slider();
        if (sub === 'wand')
          html +=
            '<label class="sizeControl"><input type="range" min="0" max="190" data-param="tolerance" value="' +
            this.tolerance +
            '" aria-label="Wand tolerance"><output>' +
            this.tolerance +
            '</output></label>';
        if (!compactMask) html += line + review + i('maskMore', 'more', 'Mask options');
        if (tool === 'select') {
          const labels = {
            plus: 'Tap to include',
            minus: 'Tap to exclude',
            lift: 'Drag selection to copy',
            box: 'Draw a box',
            paint: 'Brush in',
            remove: 'Brush out',
            wand: 'Drag to change tolerance',
            lasso: 'Loop around a piece',
          };
          hint =
            labels[sub] +
            ' · ' +
            (sub === 'wand'
              ? 'Color wand'
              : sub === 'lasso' || sub === 'paint' || sub === 'remove'
                ? 'Manual mask'
                : this.maskLabel || this.features?.segment || 'Select');
          if (sub === 'lift') hint = 'Drag inside to copy · Brush to refine';
          if (!this.review && sub === 'plus' && d.mask && !this.pendingPick)
            hint = 'Drag inside to copy · Tap to refine';
          if (this.review && d.mask)
            hint =
              labels[sub] + ' · ' + { light: 'On white', dark: 'On dark', matte: 'Mask only' }[this.review];
          html +=
            (compactMask ? gap : '') +
            action('applyMask', 'check', this.pendingPick ? 'Picking…' : d.mask ? 'Use selection' : 'Apply') +
            (compactMask ? '</div>' : '');
        } else {
          hint =
            tool === 'repair'
              ? 'Paint over an object · ' + (this.features?.repair || 'Magic eraser')
              : this.seamSources
                ? 'Paint across a join · ' + this.seamSources.length + ' layers'
                : 'Paint across a join · Blend the visible layers';
          html += action('commitPatch', tool, tool === 'seam' ? 'Blend' : 'Repair');
        }
      } else if (l && ['draw', 'erase'].includes(tool)) {
        html =
          i('draw', 'brush', 'Draw', tool === 'draw') +
          i('erase', 'eraser', 'Erase', tool === 'erase') +
          line +
          (tool === 'draw'
            ? '<input class="inkColor" type="color" aria-label="Brush color" data-param="ink" value="' +
              this.ink +
              '">'
            : '') +
          slider() +
          i('strokeOptions', 'settings', 'Brush options') +
          line +
          i('undo', 'undo', 'Undo last stroke') +
          done;
      } else if (n > 1) {
        html =
          '<strong>' +
          n +
          ' selected</strong>' +
          line +
          t('align', 'align', 'Align') +
          t('merge', 'merge', 'Merge') +
          i('duplicate', 'duplicate', 'Duplicate') +
          i('delete', 'trash', 'Delete') +
          i('context', 'more', 'More actions');
      } else if (l) {
        if (l.locked)
          html =
            t('lock', 'lock', 'Unlock') +
            t('duplicate', 'duplicate', 'Duplicate') +
            i('context', 'more', 'Layer menu');
        else {
          if (l.type === 'shape' && l.name.startsWith('Replace this '))
            html = t('replaceImage', 'addPhoto', 'Replace');
          else if (l.type === 'caption') html = t('editText', 'pencil', 'Edit text');
          else if (l.type === 'shape') html = t('editShape', 'color', 'Style');
          else html = t('select', 'segment', 'Pick') + t('foreground', 'foreground', 'Cutout');
          html +=
            line +
            i(
              'aspect',
              l.aspect ? 'lock' : 'unlock',
              l.aspect ? 'Keep proportions' : 'Free resize',
              l.aspect
            ) +
            i('props', 'settings', 'Size, rotation and opacity') +
            i('flipX', 'flipX', 'Flip horizontally') +
            i('duplicate', 'duplicate', 'Duplicate') +
            i('delete', 'trash', 'Delete') +
            i('context', 'more', 'Layer menu');
        }
      }
      const offset = el.dataset.tool === tool ? el.scrollLeft : 0;
      el.dataset.tool = tool;
      el.hidden = !html;
      el.innerHTML = html;
      el.scrollLeft = offset;
      const chip = this.$('hint'),
        picks = tool === 'select' && !this.pendingPick && d.mask?.choices;
      chip.classList.toggle('proposals', !!picks);
      chip.hidden = !hint && !picks;
      if (picks) {
        const layer = P.maskLayer(d),
          image = this.editor.renderer.pixels(layer);
        const [w, h] = P.boundedSize(layer.sw, layer.sh, 300);
        const box = d.mask.box;
        const below =
          box &&
          this.stage &&
          this.stage.screen(P.world(layer, { x: box.x + box.w / 2, y: box.y + box.h / 2 })).y >
            this.stage.h / 2;
        chip.dataset.side = below ? 'above' : 'below';
        chip.innerHTML =
          (sub === 'lift' || (box && sub === 'plus')) && !this.review
            ? '<span>Choose · drag to copy</span>'
            : '<span>Choose a cutout</span>';
        for (const [index, asset] of picks.entries()) {
          const item = document.createElement('button');
          item.type = 'button';
          item.dataset.action = 'maskVariant:' + index;
          item.setAttribute('aria-label', 'Cutout ' + (index + 1) + ' of ' + picks.length);
          item.setAttribute('aria-pressed', String(asset === d.mask.asset));
          // Show what changes, not the whole photograph with a tiny dot in
          // its corner. Only the preview is cropped; source coordinates stay put.
          const source = this.editor.assets.image(asset);
          const proxy = P.surface(source, w, h);
          let r;
          try {
            r = P.maskBox(proxy, 40);
          } catch {
            r = box || P.full;
          }
          P.release(proxy);
          const scale = Math.min(96 / (w * r.w), 76 / (h * r.h));
          const a = Math.max(1, Math.round(w * r.w * scale)),
            b = Math.max(1, Math.round(h * r.h * scale));
          const draw = (c, img) =>
            c
              .getContext('2d')
              .drawImage(
                img,
                r.x * img.width,
                r.y * img.height,
                r.w * img.width,
                r.h * img.height,
                0,
                0,
                a,
                b
              );
          const sample = P.canvas(a, b),
            matte = P.canvas(a, b);
          draw(sample, image);
          draw(matte, source);
          const ctx = sample.getContext('2d'),
            mask = P.maskAlpha(matte);
          ctx.globalCompositeOperation = 'destination-in';
          ctx.drawImage(mask, 0, 0);
          P.release(matte);
          P.release(mask);
          item.append(sample);
          chip.append(item);
        }
      } else chip.textContent = hint;
      this.root.classList.toggle('withDock', !!html);
      this.syncReadout();
    },
    bindLayerDrag() {
      const list = this.$('list');
      let start = null,
        hold = 0;
      const reset = () => {
        clearTimeout(hold);
        start = null;
        this.reorder = null;
        list.querySelectorAll('.over,.dragging').forEach((x) => x.classList.remove('over', 'dragging'));
      };
      list.addEventListener('pointerdown', (e) => {
        const row = e.target.closest('[data-row]');
        if (!row || !e.target.closest('.layerPick') || e.button !== 0 || this.editor.busy) return;
        const id = row.dataset.row,
          layer = P.find(this.doc, id);
        const pt = {
          id,
          row,
          x: e.clientX,
          y: e.clientY,
          pid: e.pointerId,
          left: list.scrollLeft,
          top: list.scrollTop,
          armed: !layer.locked && e.pointerType !== 'touch',
          index: this.doc.layers.indexOf(layer),
        };
        start = pt;
        if (!pt.armed && !layer.locked)
          hold = setTimeout(() => {
            pt.armed = true;
            row.classList.add('dragging');
          }, 360);
      });
      list.addEventListener('pointermove', (e) => {
        if (!start || e.pointerId !== start.pid || Math.hypot(start.x - e.clientX, start.y - e.clientY) < 5)
          return;
        if (!start.armed) {
          // With native pan-x enabled WebKit/Chromium cancel pointer capture on a
          // held horizontal reorder. Use one recognizer for scroll and long drag.
          clearTimeout(hold);
          start.scrolling = true;
          list.scrollLeft = start.left + start.x - e.clientX;
          list.scrollTop = start.top + start.y - e.clientY;
          return;
        }
        if (!this.reorder) {
          list.setPointerCapture(e.pointerId);
          this.reorder = start;
          start.row.classList.add('dragging');
          this.hideTip();
        }
        const box = list.getBoundingClientRect(),
          x = e.clientX,
          y = e.clientY;
        if (this.compact) list.scrollLeft += x < box.left + 15 ? -9 : x > box.right - 15 ? 9 : 0;
        else list.scrollTop += y < box.top + 16 ? -9 : y > box.bottom - 16 ? 9 : 0;
        const r = this.root.ownerDocument.elementFromPoint(x, y)?.closest('[data-row]');
        if (!r || !list.contains(r)) return;
        list.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
        r.classList.add('over');
        start.index = this.doc.layers.findIndex((l) => l.id === r.dataset.row);
      });
      list.addEventListener('pointerup', (e) => {
        if (start?.scrolling) this.suppressClick = performance.now() + 120;
        const r = this.reorder;
        reset();
        if (r) {
          this.suppressClick = performance.now() + 120;
          this.perform({ op: 'order', id: r.id, index: r.index });
        }
      });
      list.addEventListener('pointercancel', reset);
      this.events.signal.addEventListener('abort', reset, { once: true });
      list.addEventListener('pointerleave', () => {
        if (!this.reorder) reset();
      });
      list.addEventListener('dblclick', (e) => {
        const row = e.target.closest('[data-row]');
        if (!row) return;
        this.editor.select([row.dataset.row]);
        this.action('renameLayer');
      });
    },
  };
  Object.assign(P, { markup, toolbar, controls, shortcuts, knowledge, line, gap });
})();
