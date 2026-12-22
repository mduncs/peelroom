(() => {
  'use strict';
  const P = window.Peel,
    { button: b, escape: esc, icon, check, copy, number, uid, find, chosen, centerOf, clamp } = P;
  const textBtn = (id, glyph, label, cls = '') =>
    b(id, glyph, label, { cls, text: true, tip: false, size: 17 });
  const row = (...items) => '<div class="fields">' + items.join('') + '</div>';
  const pick = (k, title, value, options) =>
    '<label class="field"><span>' +
    esc(title) +
    '</span><select name="' +
    k +
    '" aria-label="' +
    esc(title) +
    '">' +
    options
      .map((o) => {
        const [v, n] = Array.isArray(o) ? o : [o, o];
        return (
          '<option value="' + esc(v) + '"' + (v === value ? ' selected' : '') + '>' + esc(n) + '</option>'
        );
      })
      .join('') +
    '</select></label>';
  const num = (k, title, value, min = -999999, max = 999999, step = 1) =>
    '<label class="field"><span>' +
    esc(title) +
    '</span><input type="number" inputmode="decimal" name="' +
    k +
    '" aria-label="' +
    esc(title) +
    '" value="' +
    +value.toFixed(3) +
    '" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '"></label>';
  const toggle = (k, label, on) =>
    '<label class="toggleLine"><span>' +
    esc(label) +
    '</span><input name="' +
    k +
    '" type="checkbox" ' +
    (on ? ' checked' : '') +
    '></label>';
  const color = (k, label, v) =>
    '<label class="field"><span>' +
    esc(label) +
    '</span><div class="swatch"><input type="color" value="' +
    esc(v === 'transparent' ? '#000000' : v.slice(0, 7)) +
    '" name="' +
    k +
    '" aria-label="' +
    esc(label) +
    '"><output>' +
    esc(v.slice(0, 7).toUpperCase()) +
    '</output></div></label>';
  const slider = (k, label, v, min, max, step = 1) =>
    '<label class="slider"><span>' +
    esc(label) +
    '</span><output>' +
    esc(v) +
    '</output><input name="' +
    k +
    '" aria-label="' +
    esc(label) +
    '" type="range" min="' +
    min +
    '" max="' +
    max +
    '" value="' +
    esc(v) +
    '" step="' +
    step +
    '"></label>';
  const field = (k, label, v) =>
    '<label class="field"><span>' +
    esc(label) +
    '</span><input name="' +
    k +
    '" aria-label="' +
    esc(label) +
    '" value="' +
    esc(v) +
    '" maxlength="160"></label>';
  const choices = (k, v, opts) =>
    '<div class="choice" role="group">' +
    opts
      .map(
        ([value, label]) =>
          '<button data-action="choice:' +
          k +
          ':' +
          value +
          '" data-which="' +
          k +
          '" data-value="' +
          value +
          '" aria-pressed="' +
          (value === v) +
          '">' +
          esc(label) +
          '</button>'
      )
      .join('') +
    '</div>';
  const palette = [
    '#fff9ee',
    '#191b22',
    '#fce541',
    '#dafa65',
    '#22d4bb',
    '#68b9ff',
    '#9e8afe',
    '#ff91bb',
    '#ff553d',
  ];
  function swatches(key) {
    return (
      '<div class="palette">' +
      palette
        .map(
          (c) =>
            '<button data-action="color:' +
            key +
            ':' +
            c +
            '" style="background:' +
            c +
            '" aria-label="Set ' +
            key +
            ' to ' +
            c +
            '"></button>'
        )
        .join('') +
      '</div>'
    );
  }
  const divider = '<hr>';
  const toolsTitle = {
    caption: 'New caption',
    editText: 'Edit caption',
    editShape: 'Shape style',
    effects: 'Adjust image',
    props: 'Transform',
    renameLayer: 'Rename layer',
    rename: 'Rename project',
    new: 'New project',
  };
  const panels = {
    closePanel(refresh = true) {
      const was = this.panel || this.pop;
      this.panel =
        this.pop =
        this.onPanelInput =
        this.acceptPanel =
        this.panelValues =
        this.draft =
        this.updateShelf =
          null;
      this.comparing = false;
      this.$('panel').hidden = this.$('pop').hidden = this.$('shade').hidden = true;
      this.$('panel').innerHTML = this.$('pop').innerHTML = '';
      this.root.classList.remove('panelOpen', 'popOpen', 'dialogOpen');
      if (this.panelPose && this.stage) {
        this.stage.view = this.panelPose;
        this.panelPose = null;
        this.stage.invalidate();
      }
      if (this.question) {
        this.question(false);
        this.question = null;
      }
      if (was && refresh) this.refresh();
    },
    openPanel(
      id,
      title,
      content,
      { foot = '', accept, button = 'Apply', center = false, wide = false, focus } = {}
    ) {
      this.closePanel(false);
      this.hideTip();
      this.panel = id;
      this.$('toast').hidden = true;
      const el = this.$('panel');
      this.root.classList.add('panelOpen');
      if (center) this.root.classList.add('dialogOpen');
      el.className = 'panel surface ' + (center ? 'centerPanel ' : '') + (wide ? 'widePanel' : '');
      el.setAttribute('aria-label', title);
      this.$('shade').hidden = el.hidden = false;
      el.innerHTML =
        '<div class="panelHead"><span class="grip"></span><h2>' +
        esc(title) +
        '</h2>' +
        P.gap +
        b('close', 'close', 'Close', { size: 17 }) +
        '</div>' +
        '<div class="panelBody">' +
        content +
        '</div>' +
        (foot || accept
          ? '<div class="panelFoot">' +
            (foot || '') +
            (accept ? textBtn('accept', 'check', button, 'primary') : '') +
            '</div>'
          : '');
      this.acceptPanel = accept;
      this.syncRail();
      if (focus) {
        const control = el.querySelector(focus);
        if (control) {
          control.focus({ preventScroll: true });
          control.select?.();
        }
      }
    },
    ask(title, message, button) {
      return new Promise((resolve) => {
        this.openPanel('question', title, '<p>' + esc(message) + '</p>', {
          center: true,
          button,
          accept: () => {
            this.question = null;
            resolve(true);
            this.closePanel();
          },
          foot: textBtn('close', null, 'Cancel', 'darkBtn'),
        });
        this.question = resolve;
      });
    },
    readFields() {
      const obj = Object.create(null);
      for (const el of this.$('panel').querySelectorAll('[name]')) {
        obj[el.name] =
          el.type === 'checkbox'
            ? el.checked
            : el.type === 'number' || el.type === 'range'
              ? el.valueAsNumber
              : el.value;
      }
      for (const el of this.$('panel').querySelectorAll('[data-which][aria-pressed="true"]'))
        obj[el.dataset.which] = el.dataset.value;
      return obj;
    },
    panelInput(el) {
      if (!this.panel) return;
      const output = el?.closest('label')?.querySelector('output');
      if (output) output.textContent = el.value.toUpperCase();
      try {
        this.onPanelInput?.(this.readFields(), el);
        this.$('panel').querySelector('[data-action=accept]')?.removeAttribute('disabled');
      } catch (err) {
        this.$('panel').querySelector('[data-action=accept]')?.setAttribute('disabled', '');
        if (el?.type !== 'number') this.error(err);
      }
    },
    choice(k, v) {
      for (const el of this.$('panel').querySelectorAll('[data-which]'))
        if (el.dataset.which === k) el.setAttribute('aria-pressed', String(el.dataset.value === v));
      this.panelInput();
    },
    quick(title, items, anchor = this.trigger) {
      const rect = anchor?.getBoundingClientRect?.() || anchor || {};
      this.closePanel(false);
      this.hideTip();
      this.pop = title;
      const p = this.$('pop');
      p.innerHTML =
        (title ? '<h3>' + esc(title) + '</h3>' : '') +
        items
          .map((item) => {
            if (!item) return divider;
            const [id, k, label, key = '', disabled = false] = item;
            return b(id, k, label, {
              key,
              text: true,
              tip: false,
              size: 18,
              disabled,
              cls: id === 'delete' ? 'danger' : '',
            });
          })
          .join('');
      p.setAttribute('aria-label', title || 'Menu');
      this.root.classList.add('popOpen');
      this.$('shade').hidden = p.hidden = false;
      const base = this.root.getBoundingClientRect(),
        x = (rect.left ?? rect.x ?? base.left + 18) - base.left,
        top = (rect.top ?? rect.y ?? base.top + 68) - base.top,
        bottom = (rect.bottom ?? rect.y ?? base.top + 68) - base.top;
      p.style.left = clamp(x, 8, base.width - p.offsetWidth - 8) + 'px';
      p.style.top =
        clamp(
          bottom + p.offsetHeight + 8 < base.height ? bottom + 6 : top - p.offsetHeight - 7,
          8,
          base.height - p.offsetHeight - 8
        ) + 'px';
    },
    menuAt(x, y) {
      this.context({ x, y });
    },
    context(at) {
      const l = this.active,
        ls = chosen(this.doc),
        single = ls.length === 1;
      if (!l) {
        this.quick(
          'Canvas',
          [
            ['import', 'addPhoto', 'Add photo'],
            ['caption', 'type', 'Caption', 'T'],
            ['shapes', 'shapes', 'Shape'],
            ['paste', 'clipboard', 'Paste', '⌘V'],
            ['selectAll', 'selectAll', 'Select all', '⌘A'],
            ['fit', 'fit', 'Fit all', '0'],
            ['frame', 'frame', 'Export frame'],
          ],
          at
        );
        return;
      }
      const items = [
        ['fitSelection', 'shrink', 'Fit selection', '1'],
        ['props', 'settings', 'Transform', '', !single || l.locked],
        ['multi', 'selectAll', this.multi ? 'Finish choosing layers' : 'Select several', 'M'],
        ['renameLayer', 'pencil', 'Rename', '', !single],
        ['lock', l.locked ? 'unlock' : 'lock', l.locked ? 'Unlock' : 'Lock position'],
        ['eye', l.visible ? 'eyeOff' : 'eye', l.visible ? 'Hide' : 'Show'],
        null,
        ['front', 'up', 'Bring to front', '⇧]'],
        ['forward', 'up', 'Move forward', ']'],
        ['backward', 'down', 'Move backward', '['],
        ['back', 'down', 'Send to back', '⇧['],
        null,
      ];
      if (single) {
        if (['image', 'shape'].includes(l.type) && !l.locked)
          items.push(['replaceImage', 'addPhoto', 'Replace image…']);
        if (this.features?.apple?.playground && l.visible)
          items.push(['playground:reference', 'spark', 'Remix in Image Playground…']);
        if (l.type === 'caption') items.push(['editText', 'type', 'Edit text']);
        if (l.type === 'shape') items.push(['editShape', 'shapes', 'Style shape']);
        items.push(
          ['flipX', 'flipX', 'Flip horizontally'],
          ['flipY', 'flipY', 'Flip vertically'],
          ['split', 'split', 'Split by transparency']
        );
        if (l.alpha || l.strokes.length || l.crop.w < 1 || l.crop.h < 1 || Object.keys(l.effects).length)
          items.push(['restore', 'reset', 'Restore original']);
      } else items.push(['align', 'align', 'Align'], ['merge', 'merge', 'Merge selection', 'J']);
      items.push(
        null,
        ['copy', 'copy', 'Copy layers', '⌘C'],
        ['duplicate', 'duplicate', 'Duplicate', '⌘D'],
        ['savePiece', 'heart', 'Save to library', '', !this.shelf],
        ['frameSelection', 'frame', 'Set frame to selection'],
        ['saveSelection', 'save', 'Save selected layers…'],
        ['exportSelection', 'export', 'Export selection'],
        ['delete', 'trash', 'Delete', '⌫']
      );
      this.quick(single ? l.name : ls.length + ' layers', items, at);
    },
    fileMenu() {
      this.quick('Project', [
        ['new', 'plus', 'New project', '⌘N'],
        ['open', 'folder', 'Open project', '⌘O'],
        ['import', 'addPhoto', 'Add photos', '⌘I'],
        ['pasteImage', 'clipboard', 'Paste image'],
        ...(this.features?.apple?.playground ? [['playground', 'spark', 'Image Playground…']] : []),
        ['shelf', 'library', 'Library', 'L'],
        ['saveTemplate', 'copy', 'Save as layout', '', !this.shelf || !this.doc.layers.length],
        ['rename', 'pencil', 'Rename project'],
        ['save', 'save', 'Save .peel file', '⌘S'],
        null,
        ['frame', 'frame', 'Set export frame'],
        ['copyImage', 'copy', 'Copy image', '⇧⌘C'],
        ['export', 'export', 'Export', '⌘E'],
        null,
        ['practice', 'segment', 'Try a lift'],
        ['example', 'spark', 'Load example'],
        ['preferences', 'settings', 'Canvas settings'],
        ['help', 'help', 'Help & shortcuts', '?'],
      ]);
    },
    playground(reference = false) {
      check(this.features?.apple?.playground, 'Image Playground is not available here.');
      const ed = this.editor,
        revision = ed.revision;
      let input;
      if (reference) {
        const ref = ed.renderer.output(ed.state, { area: 'selection', maxEdge: 2048 });
        const size = Math.max(384, ref.width, ref.height);
        const image = P.canvas(size, size);
        image
          .getContext('2d')
          .drawImage(ref, Math.floor((size - ref.width) / 2), Math.floor((size - ref.height) / 2));
        input = P.outputURL(image);
        P.release(image);
        P.release(ref);
      }
      const preview = input
        ? '<div class="exportPreview"><img alt="Selected reference" style="height:100%;max-width:100%;object-fit:contain" src="' +
          input +
          '"></div>'
        : '';
      const html =
        preview +
        '<label class="field"><span>Describe a new image</span><textarea name="description" rows="3" maxlength="500" placeholder="A bright red paper kite"></textarea></label>' +
        '<p class="mutedText">' +
        (input ? 'Only this flat reference and your description go to the system sheet. ' : '') +
        'Review the result in Image Playground. Only an image you choose comes back as a new layer.</p>';
      this.openPanel('playground', 'Image Playground', html, {
        button: 'Continue',
        center: true,
        focus: 'textarea',
        accept: async () => {
          const description = this.readFields().description.trim();
          this.closePanel();
          const files = await window.PeelNative.playground({ description, reference: input || null });
          if (!files?.length) return;
          check(
            this.editor === ed && ed.revision === revision,
            'The document changed while the picker was open.'
          );
          if (reference) {
            const loc = P.bounds(ed.selected);
            await this.perform(
              {
                op: 'addImage',
                input: 'result',
                x: loc.x + loc.width / 2,
                y: loc.y + loc.height / 2,
                width: loc.width,
                name: 'Playground',
              },
              () => this.stage.fit(),
              { result: files[0].dataURL }
            );
          } else await this.receive(files);
        },
      });
    },
    async editPanel(kind, shape = 'rect') {
      const ed = this.editor,
        doc = copy(ed.state),
        f = doc.frame;
      const fresh = ['caption', 'shape'].includes(kind);
      let l;
      if (fresh) {
        const size = Math.round(Math.min(f.width, f.height) * 0.29);
        const center = this.stage.unproject(P.centerOf(this.stage.available()));
        const at = P.intersects({ x: center.x, y: center.y, width: 1, height: 1 }, f)
          ? center
          : P.centerOf(f);
        const s =
          kind === 'caption'
            ? {
                op: 'caption',
                text: 'Your caption',
                ...at,
                fontSize: clamp(Math.round(f.width * 0.084), 12, 220),
                width: Math.min(f.width * 0.83, 1900),
              }
            : {
                op: 'shape',
                shape,
                name: shape[0].toUpperCase() + shape.slice(1),
                ...at,
                width: size,
                height: shape === 'line' ? Math.max(8, size * 0.038) : shape === 'arrow' ? size * 0.45 : size,
                fill: '#fce541',
                strokeWidth: shape === 'line' ? Math.max(3, Math.round(size * 0.032)) : 0,
                stroke: shape === 'line' ? '#fce541' : '#16181b',
              };
        l = await P.apply(ed, doc, s);
        kind = kind === 'shape' ? 'editShape' : kind;
      } else {
        l = find(doc, doc.selection.at(-1));
        check(!l.locked || kind === 'renameLayer', 'Unlock this layer first.');
      }
      const base = copy(l),
        id = l.id,
        txt = kind === 'caption' || kind === 'editText';
      let html = '',
        foot = '',
        title = toolsTitle[kind];
      if (txt) {
        html =
          '<label class="field"><span>Caption</span><textarea name="text" rows="3" maxlength="6000" aria-label="Caption text" placeholder="Type a caption">' +
          esc(l.text) +
          '</textarea></label>' +
          row(
            pick('font', 'Typeface', l.font, Object.keys(P.fonts)),
            num('fontSize', 'Size', l.fontSize, 1, 4096)
          ) +
          choices('align', l.align, [
            ['left', 'Left'],
            ['center', 'Center'],
            ['right', 'Right'],
          ]) +
          row(color('fill', 'Fill', l.fill), color('outline', 'Outline', l.outline)) +
          swatches('fill') +
          slider(
            'outlineWidth',
            'Outline width',
            l.outlineWidth,
            0,
            Math.max(24, Math.round(l.fontSize * 0.36), l.outlineWidth),
            0.5
          ) +
          row(
            num('wrap', 'Wrap width', l.wrap, 0, 16384),
            num('lineSpacing', 'Line height', l.lineSpacing, 0.5, 4, 0.05)
          ) +
          toggle('italic', 'Italic', l.italic);
      } else if (kind === 'editShape') {
        html =
          '<div class="shapeChoices">' +
          P.shapes.map((k) => b('chooseShape:' + k, k, k, { active: k === l.shape })).join('') +
          '</div>' +
          row(color('fill', 'Fill', l.fill), color('stroke', 'Stroke', l.stroke)) +
          swatches('fill') +
          toggle('transparent', 'No fill', l.fill === 'transparent') +
          slider('strokeWidth', 'Stroke width', l.strokeWidth, 0, Math.max(45, l.strokeWidth)) +
          slider(
            'radius',
            'Corner radius',
            l.radius,
            0,
            Math.max(l.radius, Math.ceil(Math.min(l.sw, l.sh) / 2))
          );
      } else if (kind === 'effects') {
        html = Object.keys(P.fxDefaults)
          .map((k) => slider(k, k[0].toUpperCase() + k.slice(1), l.effects[k] || 0, ...P.effectsLimits[k]))
          .join('');
        foot = b('resetEffects', 'reset', 'Reset adjustments') + b('compare', 'eye', 'Hold to compare');
      } else if (kind === 'props') {
        html =
          row(num('x', 'Center X', l.x), num('y', 'Center Y', l.y)) +
          row(
            num('width', 'Width', l.width, 0.01, 1e6, 0.1),
            num('height', 'Height', l.height, 0.01, 1e6, 0.1)
          ) +
          toggle('aspect', 'Keep proportions', l.aspect) +
          slider('rotation', 'Rotation °', (((l.rotation % 360) + 540) % 360) - 180, -180, 180) +
          slider('opacity', 'Opacity %', Math.round(l.opacity * 100), 0, 100) +
          toggle('flipX', 'Flip horizontally', l.flipX) +
          toggle('flipY', 'Flip vertically', l.flipY);
      } else if (kind === 'renameLayer') html = field('name', 'Layer name', l.name);
      else throw new Error('No edit panel for this layer.');
      const apply = () => {
        const next = this.draft;
        const item = find(next, id);
        if (txt) check(item.text.trim(), 'Type a caption first.');
        if (kind === 'editShape')
          check(!(item.fill === 'transparent' && !item.strokeWidth), 'Add a fill or stroke first.');
        P.validate(next, ed.assets);
        this.closePanel(false);
        this.tool = 'move';
        ed.record(next, title);
        this.refresh();
      };
      this.openPanel(kind, title, html, {
        foot,
        accept: apply,
        button: fresh ? 'Add' : 'Done',
        focus: txt ? 'textarea' : kind === 'renameLayer' ? 'input' : null,
      });
      this.draft = doc;
      this.onPanelInput = (o, el) => {
        const next = copy(base);
        if (txt) {
          P.captionStyle(next, o);
          P.reflow(next);
          if (fresh || base.name === 'Caption' || base.name === base.text.slice(0, 33))
            next.name = o.text.trim().split('\n')[0].slice(0, 33) || 'Caption';
        } else if (kind === 'editShape') {
          const shape = this.$('panel')
            .querySelector('[data-action^="chooseShape:"][aria-pressed=true]')
            .dataset.action.split(':')[1];
          P.appearance(next, { ...o, shape, fill: o.transparent ? 'transparent' : o.fill });
          if (fresh) next.name = shape[0].toUpperCase() + shape.slice(1);
        } else if (kind === 'effects') next.effects = { ...o };
        else if (kind === 'props') {
          if (o.aspect && ['width', 'height'].includes(el?.name)) {
            const other = el.name === 'width' ? 'height' : 'width';
            o[other] = Math.round(((o[el.name] * base[other]) / base[el.name]) * 1000) / 1000;
            this.$('panel').querySelector('[name="' + other + '"]').value = o[other];
          }
          P.geometry(next, { ...o, opacity: o.opacity / 100 });
        } else if (kind === 'renameLayer') next.name = o.name.trim() || base.name;
        P.validateLayer(next);
        doc.layers[doc.layers.findIndex((a) => a.id === id)] = next;
        doc.mask = null;
        this.stage.invalidate();
      };
      this.panelInput();
      this.makeRoom(l);
      this.stage.invalidate();
    },
    makeRoom(l) {
      const a = this.$('panel').getBoundingClientRect(),
        s = this.stage.el.getBoundingClientRect();
      const p = this.stage.screen(l),
        isBottom = this.compact;
      this.panelPose = { ...this.stage.view };
      const viewport = {
        x: isBottom ? 16 : 96,
        y: isBottom ? 16 : 24,
        width: isBottom ? s.width - 32 : a.left - s.left - 118,
        height: isBottom ? a.top - s.top - 36 : s.height - 80,
      };
      if (viewport.width < 40 || viewport.height < 40) return;
      const b = P.bounds([l]),
        z = Math.min(this.stage.z, (viewport.width - 14) / b.width, (viewport.height - 14) / b.height);
      if (
        p.x - (b.width * z) / 2 < viewport.x ||
        p.x + (b.width * z) / 2 > viewport.x + viewport.width ||
        p.y + (b.height * z) / 2 > viewport.y + viewport.height ||
        p.y - (b.height * z) / 2 < viewport.y ||
        z !== this.stage.z
      ) {
        this.stage.place(l, centerOf(viewport), z);
      }
    },
    preferredArea() {
      return this.exportArea === 'all'
        ? 'all'
        : this.exportArea === 'frame' || this.doc.preferFrame
          ? 'frame'
          : 'all';
    },
    exportPanel(selection = false) {
      const d = this.doc;
      check(
        d.layers.some((l) => l.visible),
        'Add or unhide an image first.'
      );
      const has = d.selection.length > 0 && chosen(d).some((l) => l.visible);
      const opts = [
        ['all', 'All'],
        ['frame', 'Frame'],
      ];
      if (has) opts.push(['selection', 'Selected']);
      const area = selection && has ? 'selection' : this.preferredArea();
      const share = window.PeelNative?.platform === 'ios' || (!window.PeelNative && navigator.share);
      const html =
        '<div class="exportPreview" data-role="exportPreview"></div><div class="exportSize" data-role="exportSize"></div>' +
        choices('area', area, opts) +
        row(
          pick('kind', 'Format', 'png', [
            ['png', 'PNG'],
            ['jpeg', 'JPEG'],
          ]),
          pick('backdrop', 'Background', 'transparent', [
            ['transparent', 'Transparent'],
            ['#ffffff', 'White'],
            ['#16181b', 'Dark'],
            ['custom', 'Custom…'],
          ])
        ) +
        '<div data-role="bgField" hidden>' +
        color('color', 'Background color', '#f5ecdf') +
        '</div>' +
        slider('percent', 'Size %', 100, 5, 400, 5) +
        '<p class="mutedText">A flat image, with no editor watermark. Save a .peel project to keep editing.</p>';
      this.openPanel('export', 'Export image', html, {
        button: window.PeelNative ? 'Save image' : 'Download',
        center: true,
        accept: () => this.sendImage(this.exportOptions),
        foot:
          b('copyExport', 'copy', 'Copy image') + (share ? b('shareExport', 'export', 'Share image') : ''),
      });
      this.onPanelInput = (o) => {
        const box = this.$('panel').querySelector('[name=backdrop]');
        box.options[0].disabled = o.kind === 'jpeg';
        if (o.kind === 'jpeg' && o.backdrop === 'transparent') o.backdrop = box.value = '#ffffff';
        this.$('bgField').hidden = o.backdrop !== 'custom';
        const opts = (this.exportOptions = {
          area: o.area,
          kind: o.kind,
          scale: o.percent / 100,
          background:
            o.backdrop === 'transparent' ? undefined : o.backdrop === 'custom' ? o.color : o.backdrop,
        });
        const dimensions = P.sceneBounds(d, o.area);
        const w = Math.max(1, Math.round(dimensions.width * opts.scale)),
          h = Math.max(1, Math.round(dimensions.height * opts.scale));
        this.$('exportSize').textContent = w + ' × ' + h + ' px';
        this.exportArea = o.area;
        const big = w > 16384 || h > 16384 || w * h > 48e6;
        if (big) this.$('exportSize').textContent += ' · Reduce size';
        const c = this.editor.renderer.output(d, { ...opts, maxEdge: 640 });
        this.$('exportPreview').replaceChildren(c);
        if (big) throw new Error('Reduce the size to fit a single canvas.');
      };
      this.panelInput();
    },
    newPanel() {
      const html =
        pick('preset', 'Canvas', 'square', [
          ['square', 'Square · 1080 × 1080'],
          ['tall', 'Story · 1080 × 1920'],
          ['wide', 'Wide · 1920 × 1080'],
          ['post', 'Portrait · 1080 × 1350'],
          ['custom', 'Custom size'],
        ]) +
        row(num('width', 'Width', 1080, 1, 16384), num('height', 'Height', 1080, 1, 16384)) +
        '<p class="mutedText">Or start from an image at its original size.</p>' +
        textBtn('startPhoto', 'photo', 'Choose a photo', 'darkBtn fullWidth');
      this.openPanel('new', 'New project', html, {
        center: true,
        button: 'Create',
        accept: async () => {
          const { width, height } = this.readFields();
          number(width, 'width', 1, 16384);
          number(height, 'height', 1, 16384);
          check(width * height <= 48e6, 'Use a smaller canvas.');
          await this.startFresh(false, { x: 0, y: 0, width: Math.round(width), height: Math.round(height) });
        },
      });
      this.onPanelInput = (o, el) => {
        const panel = this.$('panel');
        if (el?.name === 'preset') {
          const pair = { square: [1080, 1080], tall: [1080, 1920], wide: [1920, 1080], post: [1080, 1350] }[
            o.preset
          ];
          if (pair) {
            panel.querySelector('[name=width]').value = pair[0];
            panel.querySelector('[name=height]').value = pair[1];
          }
        } else panel.querySelector('[name=preset]').value = 'custom';
      };
    },
    rename() {
      this.openPanel('rename', 'Rename project', field('title', 'Name', this.doc.title), {
        center: true,
        button: 'Rename',
        focus: 'input',
        accept: () => {
          const title = this.readFields().title;
          this.closePanel();
          return this.perform({ op: 'title', title });
        },
      });
    },
    preferences() {
      const methods = this.features?.apple;
      const picker =
        pick('picker', 'Local processing', this.picker || 'auto', [
          ['auto', 'Automatic'],
          ...(methods?.vision ? [['vision', 'Apple Vision']] : []),
          ...(methods?.pocket ? [['pocket', 'MobileSAM']] : []),
          ['basic', 'Lightweight · no models'],
        ]) +
        '<p class="mutedText">Lightweight uses color and edges to pick, and nearby pixels to repair. It skips all model loads.</p>';
      const prefs =
        picker +
        toggle('snap', 'Snap to edges and centers', this.stage.snap) +
        toggle('wheel', 'Zoom with plain wheel', this.wheelZoom) +
        toggle('reverse', 'Reverse wheel direction', this.reverseWheel) +
        slider('speed', 'Wheel speed %', this.wheelSpeed, 25, 250, 5) +
        toggle('stats', 'Show active frame rate', this.stats) +
        toggle('map', 'Show overview', !this.$('overview').hidden) +
        '<p class="mutedText">Hold Option to suppress snapping during a move. Pinch zoom always follows your fingers.</p>';
      this.openPanel('preferences', 'Canvas settings', prefs, {
        center: true,
        button: 'Done',
        accept: () => this.closePanel(),
      });
      this.onPanelInput = (o) => {
        if (o.picker && o.picker !== this.picker) {
          this.picker = o.picker;
          const ed = this.editor;
          ed.analysis.reset();
          ed.analysis.picker = this.picker;
          ed.analysis.features = null;
          ed.analysis.status().then((f) => {
            if (ed === this.editor) {
              this.features = f;
              this.syncDock();
            }
          });
        }
        this.stage.snap = o.snap;
        this.wheelZoom = o.wheel;
        this.wheelSpeed = o.speed;
        this.reverseWheel = o.reverse;
        this.stats = o.stats;
        this.$('overview').hidden = !o.map;
        this.$('fps').hidden = !this.stats;
        this.stage.invalidate();
        try {
          if (this.shelf) localStorage.setItem('peelroom:prefs', JSON.stringify(o));
        } catch {}
      };
    },
    help(tool) {
      const f = this.features || {};
      const intro =
        '<p>Drag a layer to move it. Drag empty space to select several. Pinch or use ⌘ + wheel to zoom under the pointer. Two fingers pan, even while drawing.</p><p>To practice, tap the project title and choose <strong>Try a lift</strong>. Drag the tinted glasses onto the sun. Undo restores the selection.</p>';
      const html =
        (tool ? '<div class="callout">' + esc(P.knowledge[tool] || '') + '</div>' : intro) +
        '<div class="methods"><strong>On this device</strong>' +
        [
          ['Pick', f.segment],
          ['Cutout', f.foreground],
          ['Repair', f.repair],
          ['Seam', f.seam],
        ]
          .map(
            ([label, method]) => '<div>' + esc(label) + ' <span>' + esc(method || 'Manual') + '</span></div>'
          )
          .join('') +
        '</div>' +
        '<p class="mutedText">Images stay local. Apple may need its system model on first use. A .peel file includes the source images and recent undo steps. Share a flat export instead of a project to hide removed content.</p>' +
        P.controls
          .map(
            ([id, glyph, label, key]) =>
              '<details><summary>' +
              icon(glyph, 17) +
              esc(label) +
              P.gap +
              '<kbd>' +
              key +
              '</kbd></summary><p>' +
              esc(P.knowledge[id]) +
              '</p></details>'
          )
          .join('') +
        '<p>⌘/Ctrl + Z undoes one edit. Shift + ⌘/Ctrl + Z redoes it. 0 fits all, 1 fits the selection. J merges. [ and ] change order. Double-click or double-tap a caption to edit. Hold any tool to learn it.</p>';
      this.openPanel(
        'help',
        tool ? P.controls.find((a) => a[0] === tool)?.[2] || 'How it works' : 'Using Peelroom',
        html,
        { center: true }
      );
    },
    async library(filter = this.shelf ? 'projects' : 'layouts') {
      const html =
        '<input type="search" placeholder="Search this device" aria-label="Search library" name="query">' +
        choices(
          'filter',
          filter,
          this.shelf
            ? [
                ['projects', 'Projects'],
                ['cutouts', 'Cutouts'],
                ['layouts', 'Layouts'],
                ['favorites', 'Starred'],
              ]
            : [['layouts', 'Layouts']]
        ) +
        '<div class="shelfGrid" data-role="shelfGrid"></div>';
      const foot = this.shelf
        ? textBtn('addPieces', 'addPhoto', 'Import cutouts', 'darkBtn')
        : '<span class="mutedText">This workspace is temporary. Save a .peel file to keep your work.</span>';
      this.openPanel('shelf', 'Library', html, { center: true, wide: true, foot });
      const grid = this.$('shelfGrid');
      let entries = [];
      try {
        entries = (await this.shelf?.list()) || [];
      } catch {
        this.notify('Storage unavailable here. Use Save project to keep a file.');
      }
      if (this.$('shelfGrid') !== grid) return;
      this.updateShelf = (updated) => {
        entries = entries.map((a) => (a.id === updated.id ? updated : a));
        this.panelInput();
      };
      this.onPanelInput = (o) => {
        const q = o.query.toLowerCase();
        const filtered = entries.filter(
          (a) =>
            (o.filter === 'favorites'
              ? a.favorite
              : !!a.template === (o.filter === 'layouts') && !!a.piece === (o.filter === 'cutouts')) &&
            a.title.toLowerCase().includes(q)
        );
        const builtins =
          o.filter === 'layouts'
            ? [
                ['example', 'Out of office'],
                ['classic', 'Top + bottom'],
                ['pair', 'Two panels'],
                ['story', 'Story'],
              ]
                .filter(([, n]) => n.toLowerCase().includes(q))
                .map(
                  ([k, n]) =>
                    '<button class="layoutCard ' +
                    k +
                    '" data-action="layout:' +
                    k +
                    '"><span></span>' +
                    esc(n) +
                    '</button>'
                )
                .join('')
            : '';
        const content =
          builtins +
          filtered
            .map(
              (a) =>
                '<article class="shelfItem"><button data-action="loadShelf:' +
                a.id +
                ':' +
                (a.piece ? 'piece' : a.template ? 'template' : 'file') +
                '"><img alt="" src="' +
                esc(a.thumb) +
                '"><span>' +
                esc(a.title) +
                '</span><small>' +
                a.layers +
                ' layer' +
                (a.layers !== 1 ? 's' : '') +
                ' · ' +
                (a.piece ? 'Insert' : a.template ? 'Use a copy' : new Date(a.stamp).toLocaleDateString()) +
                '</small></button>' +
                b('starShelf:' + a.id, 'star', a.favorite ? 'Remove star' : 'Star this item', {
                  size: 16,
                  active: !!a.favorite,
                  cls: 'starItem',
                }) +
                (a.id !== this.id
                  ? b('removeShelf:' + a.id, 'trash', 'Remove local copy', { size: 15 })
                  : '') +
                '</article>'
            )
            .join('');
        this.$('shelfGrid').innerHTML =
          content ||
          '<p class="mutedText">' +
            (q
              ? 'No matches.'
              : o.filter === 'favorites'
                ? 'Star a project, cutout or saved layout to find it here.'
                : o.filter === 'cutouts'
                  ? 'Save a layer with the heart in Layers to keep it here.'
                  : 'Your local drafts will appear here.') +
            '</p>';
      };
      this.panelInput();
    },
    async layout(key) {
      this.closePanel();
      if (key === 'example') return this.startFresh(true);
      const ed = new P.Editor(),
        h = key === 'story' ? 1920 : 1080;
      const steps = [
        { op: 'frame', x: 0, y: 0, width: 1080, height: h },
        {
          op: 'shape',
          shape: 'rect',
          name: 'Backdrop',
          fill: '#1c2665',
          width: 1080,
          height: h,
          locked: true,
        },
      ];
      if (key === 'pair')
        for (const y of [270, 810])
          steps.push({
            op: 'shape',
            shape: 'rect',
            name: 'Replace this panel',
            fill: y === 270 ? '#ffe89e' : '#c4acff',
            width: 1024,
            height: 504,
            y,
          });
      else {
        steps.push({
          op: 'shape',
          shape: 'rect',
          name: 'Replace this photo',
          fill: '#34377b',
          width: 1080,
          height: h,
        });
        for (const [text, y] of [
          ['TOP TEXT', 110],
          ['BOTTOM TEXT', h - 110],
        ])
          steps.push({ op: 'caption', name: text, text, y, fontSize: 128 });
      }
      steps.push({
        op: 'title',
        title: key === 'story' ? 'Story' : key === 'pair' ? 'Two panels' : 'Classic meme',
      });
      await ed.batch(steps, {}, 'Layout');
      ed.state.selection = [ed.state.layers[1].id];
      ed.undoStack = [];
      ed.revision = 0;
      if (await this.replace(ed)) {
        this.modified = true;
        this.scheduleSave();
      }
    },
  };
  Object.assign(P, { panels, field, num, toggle, slider, colorField: color, pick, swatches, textBtn });
})();
