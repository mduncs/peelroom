(() => {
  'use strict';
  const P = window.Peel,
    { check, copy, chosen, find, number, clamp } = P;
  const isInput = (el) => el?.isContentEditable || el?.matches?.('input,textarea,select');
  const byName = (s) => s.slice(0, 1).toUpperCase() + s.slice(1);
  class Room {
    constructor(root, options = {}) {
      this.root = root;
      this.options = options;
      this.shelf = options.storage === false ? null : new P.Shelf(options.namespace || 'local');
      this.editor = new P.Editor();
      this.id = P.uid();
      this.working = false;
      this.tool = 'move';
      this.sub = 'plus';
      this.ink = '#ff553d';
      this.inkOpacity = 1;
      this.radius = 14;
      this.tolerance = 34;
      this.stats = false;
      this.stackClosed = !!options.collapseLayers;
      this.wheelZoom = false;
      this.wheelSpeed = 100;
      this.reverseWheel = false;
      this.root.classList.add('peel');
      this.root.innerHTML = P.markup();
      this.events = new AbortController();
      this.stage = new P.Stage(this);
      this.bindEditor(this.editor);
      this.bindLayerDrag();
      this.bind();
      try {
        const prefs = this.shelf && JSON.parse(localStorage.getItem('peelroom:prefs'));
        if (prefs) {
          this.stage.snap = prefs.snap !== false;
          this.wheelZoom = !!prefs.wheel;
          this.reverseWheel = !!prefs.reverse;
          this.wheelSpeed = Number.isFinite(prefs.speed) ? clamp(prefs.speed, 25, 250) : 100;
          this.picker = prefs.picker || 'auto';
          this.stats = !!prefs.stats;
          this.$('overview').hidden = !prefs.map;
        }
      } catch {}
      this.observer = new ResizeObserver(() => {
        const compact = this.compact;
        if (compact !== this.wasCompact) {
          this.wasCompact = compact;
          this.refresh();
          this.stage.size();
        }
      });
      this.observer.observe(root);
    }
    $(key) {
      return this.root.querySelector('[data-role="' + key + '"]');
    }
    get compact() {
      return this.root.clientWidth <= 740;
    }
    get doc() {
      return this.draft || this.editor.state;
    }
    get active() {
      return this.doc.layers.find((l) => l.id === this.doc.selection.at(-1));
    }
    status(text, bad = false) {
      if (this.destroyed) return;
      const status = this.$('status');
      status.textContent = text;
      status.classList.toggle('bad', bad);
      status.classList.toggle('example', text === 'Example');
    }
    notify(message, delay = 2800) {
      if (this.destroyed) return;
      const el = this.$('toast');
      el.textContent = message;
      el.hidden = false;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => (el.hidden = true), delay);
    }
    error(err) {
      if (this.destroyed || err?.name === 'AbortError') return;
      this.notify(err?.message || String(err) || 'That action did not finish.', 4400);
    }
    guard(callback) {
      try {
        return Promise.resolve(callback()).catch((err) => this.error(err));
      } catch (err) {
        this.error(err);
        return Promise.resolve();
      }
    }
    busyMessage(s) {
      this.$('busyText').textContent = s;
      this.$('busy').hidden = false;
    }
    // Show the complete prompt immediately. The expensive first encode is
    // never restarted by taps. While it runs, keep one latest prompt, not a
    // backlog of previews or a pile of full-resolution masks.
    requestPick(point, box = null) {
      const ed = this.editor,
        l = ed.active;
      if (!l || this.tool !== 'select') return;
      const old = this.pendingPick || ed.state.mask;
      const points = box ? [] : copy(old?.points || []);
      if (point) points.push(point);
      const step = { op: 'segment', id: l.id, points, box: box || old?.box || null };
      const limit = ed.analysis.pointLimit(!!step.box);
      if (points.length > limit) {
        this.notify('Point limit reached. Continue with the refine brush.');
        return;
      }
      this.pendingPick = step;
      if (box) this.sub = 'plus';
      this.syncDock();
      this.stage.invalidate();
      if (!this.pickRun) this.guard(() => this.drainPicks(ed));
    }
    async drainPicks(ed) {
      const run = (this.pickRun = {});
      try {
        while (this.pendingPick && this.pickRun === run && this.editor === ed) {
          const step = this.pendingPick;
          try {
            await ed.execute(step);
            this.maskLabel = ed.analysis.trace.at(-1)?.method;
          } catch (err) {
            // A later hint can rescue a no-result seed. Let it try first.
            if (this.pickRun === run && this.pendingPick === step) this.error(err);
          }
          if (this.pendingPick === step) break;
        }
      } finally {
        if (this.pickRun === run) {
          this.pendingPick = this.pickRun = null;
          if (!this.destroyed) {
            this.$('busy').hidden = true;
            this.refresh();
          }
        }
      }
    }
    stopWork() {
      this.pendingPick = this.pickRun = null;
      this.stage.cancel();
      this.editor.cancel();
      if (!this.destroyed) {
        this.$('busy').hidden = true;
        this.refresh();
      }
    }
    async perform(step, then, inputs = {}) {
      if (this.editor.busy) {
        this.notify('Finish the current action or press Escape.');
        return;
      }
      const ed = this.editor;
      try {
        const multiple = Array.isArray(step);
        const work = multiple ? ed.batch(step, inputs, 'Edit selection') : ed.execute(step, inputs);
        const result = await work;
        if (ed !== this.editor) return;
        if (!multiple && ['segment', 'foreground'].includes(step.op))
          this.maskLabel = ed.analysis.trace.at(-1)?.method;
        if (then) await then(result);
        return result;
      } catch (err) {
        this.error(err);
      } finally {
        if (!this.destroyed) {
          this.$('busy').hidden = true;
          this.refresh();
        }
      }
    }
    async history(redo = false) {
      if (this.panel || this.pop) {
        this.closePanel();
        return;
      }
      if (this.editor.busy) {
        this.stopWork();
        return;
      }
      this.stage.cancel();
      if (redo ? !this.editor.canRedo : !this.editor.canUndo) return;
      const activeId = this.active?.id;
      await this.perform({ op: redo ? 'redo' : 'undo' });
      if (activeId !== this.active?.id && this.tool !== 'move') this.leaveTool(false);
      if (this.doc.mask && this.tool === 'move') this.switchTool('select', true);
      this.refresh();
    }
    leaveTool(clear = true) {
      this.stage.cancel();
      this.tool = 'move';
      this.cropDraft = this.frameDraft = null;
      this.sub = 'plus';
      this.maskLabel = null;
      this.seamSources = null;
      this.seamSpace = false;
      this.comparing = false;
      this.review = null;
      if (clear && this.editor.state.mask) {
        this.editor.dismissMask();
      }
      this.editor.analysis.reset({ keepPreview: true });
      this.refresh();
    }
    switchTool(tool, resume = false) {
      if (tool === 'move') {
        this.leaveTool();
        return;
      }
      if (this.editor.state.mask?.space === 'stack') {
        if (resume) tool = 'seam';
        else if (tool !== 'seam') this.editor.dismissMask();
      }
      this.stage.cancel();
      this.multi = false;
      this.cropDraft = this.frameDraft = null;
      if (tool === 'hand') {
        this.tool = tool;
        this.refresh();
        return;
      }
      if (tool === 'frame') {
        this.frameDraft = copy(this.doc.frame);
        this.tool = tool;
        this.stage.fit('frame');
        this.refresh();
        return;
      }
      const ed = this.editor;
      if (!ed.active) {
        const item =
          [...ed.state.layers].reverse().find((l) => l.type === 'image' && l.visible && !l.locked) ||
          ed.state.layers.findLast((l) => l.visible && !l.locked);
        check(item, 'Select or add a layer first.');
        ed.select([item.id]);
      }
      if (tool === 'seam' && ed.selected.length > 1) {
        const layers = ed.selected.filter((l) => l.visible),
          owner = layers.filter((l) => !l.locked).sort((a, b) => b.width * b.height - a.width * a.height)[0];
        check(owner && layers.length >= 2, 'Choose at least two visible layers with one unlocked.');
        this.seamSources = layers.map((l) => l.id);
        ed.select([owner.id]);
      } else this.seamSources = ed.state.mask?.sources || null;
      const l = ed.active;
      this.seamSpace = false;
      if (tool === 'seam' && (!ed.state.mask || ed.state.mask.space === 'stack')) {
        const ids = this.seamSources || ed.state.layers.filter((l) => l.visible).map((l) => l.id);
        if (ids.length > 1) {
          this.seamSpace = true;
          this.seamSources = ids;
        }
      }
      check(l.visible, 'Show the layer first.');
      check(!l.locked, 'Unlock this layer first.');
      if (ed.selected.length > 1 && tool !== 'seam') ed.select([l.id]);
      if (tool === 'crop') this.cropDraft = copy(l.crop);
      const wasSelecting = ['select', 'repair', 'seam'].includes(this.tool);
      if (!resume && !wasSelecting && tool !== 'select') ed.dismissMask();
      this.sub = ['repair', 'seam'].includes(tool) ? 'paint' : 'plus';
      this.maskLabel = null;
      if (tool === 'select' && ed.state.mask && !ed.state.mask.points.length && !ed.state.mask.box)
        this.sub = 'lift';
      if (tool !== this.tool && ['draw', 'erase', 'select', 'repair', 'seam'].includes(tool)) {
        const pixels = this.seamSpace ? P.stackPlane(ed.state, this.seamSources, l.id).sw : l.sw;
        this.radius = clamp(Math.round(pixels / 65), 2, 140);
      }
      if (tool === 'effects') {
        this.tool = 'move';
        return this.editPanel('effects');
      }
      this.tool = tool;
      this.refresh();
    }
    hideTip() {
      clearTimeout(this.tipTimer);
      this.$('tip').hidden = true;
    }
    showTip(button) {
      if (!button?.isConnected || button.disabled || button.matches(':active') || this.reorder) return;
      const tip = this.$('tip'),
        r = button.getBoundingClientRect(),
        root = this.root.getBoundingClientRect();
      tip.textContent = button.dataset.tip + (button.dataset.key ? '  ·  ' + button.dataset.key : '');
      tip.hidden = false;
      let x = r.left - root.left + (r.width - tip.offsetWidth) / 2,
        y = r.bottom - root.top + 8;
      if (r.bottom - root.top > root.height * 0.65) y = r.top - root.top - tip.offsetHeight - 8;
      if (button.closest('.tools') && !this.compact) {
        x = r.right - root.left + 20;
        y = r.top - root.top + (r.height - tip.offsetHeight) / 2;
      }
      tip.style.left = clamp(x, 6, root.width - tip.offsetWidth - 6) + 'px';
      tip.style.top = clamp(y, 6, root.height - tip.offsetHeight - 6) + 'px';
    }
    selectLayer(id, extend) {
      const ed = this.editor;
      this.leaveTool();
      const ids = ed.state.selection;
      ed.select(extend ? (ids.includes(id) ? ids.filter((k) => k !== id) : [...ids, id]) : [id]);
      if (ed.active && !P.intersects(this.stage.viewport(), P.bounds(ed.selected)))
        this.stage.fit('selection');
    }
    applyMaskMenu() {
      const m = this.doc.mask;
      check(m, 'Tap the subject or paint a mask first.');
      this.quick('Use selection', [
        ['copyPart', 'copy', 'Copy to new layer'],
        ['cutPart', 'cut', 'Cut to new layer'],
        ['moveHeal', 'repair', 'Move & heal behind'],
        ['isolate', 'foreground', 'Keep selection only'],
        ['erasePart', 'eraser', 'Clear selected pixels'],
        null,
        ['repair', 'repair', 'Repair selected area'],
        ['seam', 'seam', 'Blend selected seam'],
      ]);
    }
    async finishTool() {
      const tool = this.tool,
        ed = this.editor;
      if (tool === 'select' && ed.state.mask) {
        this.applyMaskMenu();
        return;
      }
      if (tool === 'crop') {
        const r = this.cropDraft;
        check(r, 'Choose a crop first.');
        return this.perform({ op: 'crop', rect: r }, () => this.leaveTool());
      }
      if (tool === 'frame')
        return this.perform({ op: 'frame', ...this.frameDraft }, () => {
          this.leaveTool();
          this.exportArea = 'frame';
          this.notify('Export frame updated');
        });
      if (['seam', 'repair'].includes(tool) && ed.state.mask) return this.action('commitPatch');
      this.leaveTool();
    }
    ratio(value) {
      const r = this.tool === 'frame' ? this.frameDraft : this.cropDraft;
      const w = this.tool === 'frame' ? r.width : r.w * this.active.sw,
        h = this.tool === 'frame' ? r.height : r.h * this.active.sh;
      const factor = Math.min(w / value, h);
      if (this.tool === 'frame') {
        const ww = Math.round(factor * value),
          hh = Math.round(factor);
        this.frameDraft = {
          x: Math.round(r.x + (w - ww) / 2),
          y: Math.round(r.y + (h - hh) / 2),
          width: ww,
          height: hh,
        };
      } else {
        const ww = (factor * value) / this.active.sw,
          hh = factor / this.active.sh;
        this.cropDraft = { x: r.x + (r.w - ww) / 2, y: r.y + (r.h - hh) / 2, w: ww, h: hh };
      }
      this.stage.invalidate();
      this.syncReadout();
    }
    async action(code, event) {
      if (this.suppressClick > performance.now() && event?.type === 'click') return;
      const [id, k, value] = code.split(':'),
        ed = this.editor,
        l = this.active,
        ids = ed.state.selection.slice();
      const open = this.pop;
      if (open) this.closePanel(false);
      if (id === 'close') {
        this.closePanel();
        return;
      }
      if (id === 'stop') {
        this.stopWork();
        return;
      }
      if (id === 'accept') {
        return this.acceptPanel?.();
      }
      if (id === 'choice') {
        this.choice(k, value);
        return;
      }
      if (id === 'color') {
        const el = this.$('panel').querySelector('[name="' + k + '"]');
        el.value = value;
        const transparent = this.$('panel').querySelector('[name=transparent]');
        if (transparent) transparent.checked = false;
        this.panelInput(el);
        return;
      }
      if (id === 'chooseShape') {
        for (const btn of this.$('panel').querySelectorAll('[data-action^="chooseShape:"]'))
          btn.setAttribute('aria-pressed', String(btn.dataset.action === code));
        this.panelInput();
        return;
      }
      if (id === 'resetEffects') {
        for (const range of this.$('panel').querySelectorAll('input[type=range]')) {
          range.value = 0;
          range.closest('label').querySelector('output').textContent = '0';
        }
        this.panelInput();
        return;
      }
      if (id === 'compare') return;
      if (id === 'shareExport' || id === 'copyExport')
        return this.sendImage(this.exportOptions, id === 'copyExport' ? 'copy' : 'share');
      if (id === 'layout') return this.layout(k);
      if (id === 'loadShelf') return this.fromShelf(k, value);
      if (id === 'addPieces') return this.choosePieces();
      if (id === 'starShelf') {
        const grid = this.$('shelfGrid');
        const item = await this.shelf.favorite(k);
        if (grid && this.$('shelfGrid') === grid) this.updateShelf?.(item);
        return;
      }
      if (id === 'removeShelf') {
        if (
          await this.ask(
            'Remove this local copy?',
            'This only removes it from this device’s Peelroom library. Exported files are not changed.',
            'Remove'
          )
        )
          await this.shelf.remove(k);
        return this.library();
      }
      if (id === 'replaceImage') {
        this.closePanel();
        return this.replaceContents();
      }
      if (id === 'saveTemplate') {
        this.closePanel();
        return this.saveTemplate();
      }
      if (id === 'startPhoto') {
        this.closePanel();
        return this.chooseFiles('image', true);
      }
      if (this.panel) this.closePanel();
      const liveHint = this.pendingPick && id === 'sub' && ['plus', 'minus', 'box'].includes(k);
      if (ed.busy && ['undo', 'redo'].includes(id)) {
        this.stopWork();
        return;
      }
      if (ed.busy && !liveHint && id !== 'cancel') {
        this.notify('Wait for the current action or cancel it.');
        return;
      }
      const one = () => {
        check(l, 'Select a layer first.');
        return l;
      };
      switch (id) {
        case 'fileMenu':
          return this.fileMenu();
        case 'playground':
          return this.playground(k === 'reference');
        case 'new':
          return this.newPanel();
        case 'practice':
          return this.tryLift();
        case 'example':
          return this.startFresh(true);
        case 'open':
          return this.chooseFiles('project');
        case 'import':
          return this.chooseFiles('image');
        case 'save':
          return this.saveProject();
        case 'saveSelection':
          return this.saveProject(true);
        case 'rename':
          return this.rename();
        case 'export':
        case 'exportSelection':
          return this.exportPanel(id === 'exportSelection');
        case 'copyImage':
          return this.sendImage({ kind: 'png', area: this.preferredArea() }, 'copy');
        case 'cut':
        case 'copy':
          return this.copyLayers(id === 'cut');
        case 'paste':
          return this.pasteLayers();
        case 'pasteImage':
          this.clipboard = null;
          return this.pasteLayers();
        case 'shelf':
          return this.library();
        case 'savePiece':
          return this.savePiece();
        case 'help':
          return this.help();
        case 'preferences':
          return this.preferences();
        case 'undo':
        case 'redo':
          return this.history(id === 'redo');
        case 'cancel':
          if (ed.busy) this.stopWork();
          this.leaveTool();
          return;
        case 'done':
          return this.finishTool();
        case 'frameSelection':
          return this.perform({ op: 'frame', ...P.bounds(ed.selected) }, () => {
            this.exportArea = null;
            this.leaveTool(false);
            this.notify('Export frame set to selection');
          });
        case 'fit':
        case 'fitSelection':
          this.stage.fit(id === 'fit' ? 'all' : 'selection');
          return;
        case 'overview':
          this.$('overview').hidden = !this.$('overview').hidden;
          this.stage.invalidate();
          return;
        case 'zoomIn':
        case 'zoomOut':
        case 'actual':
          this.stage.zoom(id === 'zoomIn' ? 1.25 : id === 'zoomOut' ? 0.8 : 1 / this.stage.z);
          return;
        case 'multi':
          this.multi = !this.multi;
          this.refresh();
          this.notify(this.multi ? 'Tap layers to extend the selection' : 'Single selection');
          return;
        case 'layers':
          this.stackClosed = !this.stackClosed;
          this.refresh();
          if (this.stage.pinned) this.stage.fit();
          return;
        case 'layer':
          this.selectLayer(k, this.multi || event?.shiftKey || event?.metaKey || event?.ctrlKey);
          return;
        case 'selectAll':
          this.leaveTool();
          ed.select(ed.state.layers.filter((l) => !l.locked && l.visible).map((l) => l.id));
          return;
        case 'eye':
        case 'lock': {
          const target = k ? find(this.doc, k) : one(),
            prop = id === 'eye' ? 'visible' : 'locked';
          return this.perform({ op: 'transform', ids: k ? [k] : ids, [prop]: !target[prop] }, () => {
            if (target.id === l?.id) this.leaveTool();
          });
        }
        case 'shapes':
          return this.quick(
            'Add shape',
            P.shapes.map((key) => ['shape:' + key, key, key === 'rect' ? 'Rectangle' : byName(key)])
          );
        case 'shape':
        case 'caption':
        case 'editText':
        case 'editShape':
        case 'props':
        case 'renameLayer': {
          this.leaveTool();
          return this.editPanel(id, k);
        }
        case 'move':
        case 'hand':
        case 'select':
        case 'crop':
        case 'frame':
        case 'draw':
        case 'erase':
        case 'repair':
        case 'seam':
        case 'effects': {
          if (id === 'draw' && !ed.active) {
            await this.perform({ op: 'drawing', name: 'Ink' });
            if (!ed.active) return;
          }
          return this.switchTool(id);
        }
        case 'foreground': {
          const batch = ed.selected.filter((l) => l.visible && !l.locked && l.type === 'image');
          if (batch.length > 1) {
            return this.perform(
              batch.flatMap((l) => [
                { op: 'foreground', id: l.id, alternatives: false },
                { op: 'lift', mode: 'isolate', id: l.id },
              ]),
              () => {
                ed.select(batch.map((l) => l.id));
                this.notify('Isolated ' + batch.length + ' subjects · Undo restores all');
              }
            );
          }
          this.switchTool('select');
          return this.perform({ op: 'foreground' }, () => {
            this.sub = 'lift';
            if (!this.doc.mask?.choices) this.notify('Drag the subject to copy, or choose Use selection');
          });
        }
        case 'sub': {
          if (k === 'minus' && !this.pendingPick && !this.doc.mask?.box && !this.doc.mask?.points.length) {
            this.notify('Start with an include point.');
            return;
          }
          if (
            ['plus', 'box', 'wand'].includes(k) &&
            this.doc.mask &&
            !this.doc.mask.points.length &&
            !this.doc.mask.box
          )
            this.notify('A new pick replaces the painted mask. Undo to restore it.');
          if (k === 'lift') this.review = null;
          this.sub = k;
          this.maskLabel = null;
          this.syncDock();
          this.stage.invalidate();
          return;
        }
        case 'maskVariant':
          return this.perform({ op: 'chooseMask', index: Number(k) });
        case 'applyMask':
          return this.applyMaskMenu();
        case 'reviewMask':
          return this.quick('Check edges', [
            ['review:overlay', this.review ? 'color' : 'check', 'Tint on original'],
            ['review:light', this.review === 'light' ? 'check' : 'eye', 'Subject on white'],
            ['review:dark', this.review === 'dark' ? 'check' : 'eye', 'Subject on dark'],
            ['review:matte', this.review === 'matte' ? 'check' : 'mask', 'White mask on black'],
          ]);
        case 'review':
          this.review = k === 'overlay' ? null : k;
          this.syncDock();
          this.stage.invalidate();
          return;
        case 'maskMore':
          return this.quick('Refine mask', [
            ...(this.doc.mask?.choices || []).map((asset, i) => [
              'maskVariant:' + i,
              asset === this.doc.mask.asset ? 'check' : 'mask',
              'Cutout ' + (i + 1),
            ]),
            ...(this.features?.picker === 'vision' && (this.doc.mask?.points.length || this.doc.mask?.box)
              ? [['detailed', 'segment', 'Try detailed edges']]
              : []),
            ['clearMask', 'reset', 'Start over', '', !this.doc.mask],
            ['invertMask', 'mask', 'Invert', '', !this.doc.mask],
            ...(this.tool === 'select'
              ? [['refineMask', 'segment', 'Fit edge to photo', '', !this.doc.mask]]
              : []),
            ['trimMask', 'shrink', 'Trim edge · 2 px', '', !this.doc.mask],
            ['growMask', 'plus', 'Grow edge · 2 px', '', !this.doc.mask],
            ['feather', 'color', 'Soften edges', '', !this.doc.mask],
            ['undo', 'undo', 'Undo last edit', '⌘Z', !ed.canUndo],
            ['sub:paint', 'brush', 'Brush in'],
            ['sub:remove', 'eraser', 'Brush out'],
            ['sub:lasso', 'lasso', 'Draw a lasso'],
            ['cancel', 'close', 'Cancel selection'],
          ]);
        case 'detailed':
          return this.perform(
            { op: 'segment', points: this.doc.mask.points, box: this.doc.mask.box, quality: 'accurate' },
            () => this.notify('Detailed mask · Undo to compare the earlier pick')
          );
        case 'clearMask':
          this.sub = 'plus';
          this.review = null;
          return this.perform({ op: 'clearMask' });
        case 'invertMask':
          return this.perform({ op: 'invertMask' });
        case 'refineMask':
          return this.perform({ op: 'refineMask' }, () => {
            this.sub = 'lift';
            this.notify('Fitted to nearby colors · Undo to compare');
          });
        case 'trimMask':
        case 'growMask':
          return this.perform({ op: 'offsetMask', pixels: id === 'trimMask' ? -2 : 2 }, () => {
            if (this.tool === 'select') this.sub = 'lift';
            this.notify((id === 'trimMask' ? 'Trimmed' : 'Grew') + ' mask by 2 px · Undo to compare');
          });
        case 'feather':
          return this.perform({ op: 'feather', radius: Math.max(1, Math.round(one().sw / 600)) });
        case 'copyPart':
        case 'cutPart':
        case 'moveHeal':
        case 'isolate':
        case 'erasePart': {
          const mode = { copyPart: 'copy', cutPart: 'cut', moveHeal: 'moveHeal', isolate: 'isolate' }[id];
          return this.perform(mode ? { op: 'lift', mode } : { op: 'erase' }, () => {
            this.leaveTool();
            if (mode) this.stage.glint();
            this.notify(
              mode === 'copy' || mode === 'cut' || mode === 'moveHeal'
                ? 'Drag your cutout to move it'
                : mode === 'isolate'
                  ? 'Subject isolated'
                  : 'Selection erased'
            );
          });
        }
        case 'commitPatch':
          return this.perform({ op: this.tool === 'seam' ? 'seam' : 'repair' }, () => {
            this.leaveTool();
            this.notify((ed.analysis.trace.at(-1)?.method || 'Patch') + ' · Added on a separate layer');
          });
        case 'ratio':
          return this.quick('Crop ratio', [
            ['ratioSet:1', 'rect', 'Square · 1:1'],
            ['ratioSet:1.77777778', 'frame', 'Wide · 16:9'],
            ['ratioSet:0.8', 'photo', 'Portrait · 4:5'],
            ['ratioSet:0.5625', 'frame', 'Story · 9:16'],
          ]);
        case 'ratioSet':
          return this.ratio(Number(k));
        case 'resetRegion': {
          if (this.tool === 'frame') {
            this.frameDraft = P.sceneBounds(this.doc);
            this.stage.invalidate();
            this.syncReadout();
            return;
          }
          if (l.crop.w < 1 || l.crop.h < 1)
            return this.perform({ op: 'restore', what: 'crop' }, () => this.leaveTool());
          this.cropDraft = copy(l.crop);
          this.stage.invalidate();
          this.syncReadout();
          return;
        }
        case 'strokeOptions': {
          this.openPanel(
            'brush',
            'Brush',
            P.slider('opacity', 'Opacity %', Math.round(this.inkOpacity * 100), 1, 100) +
              P.colorField('ink', 'Color', this.ink) +
              P.swatches('ink') +
              P.textBtn('clearStrokes', 'reset', 'Clear strokes') +
              P.textBtn('newInk', 'plus', 'Draw on a new layer'),
            {
              button: 'Done',
              accept: () => {
                const fields = this.readFields();
                this.inkOpacity = fields.opacity / 100;
                this.ink = fields.ink;
                this.closePanel();
              },
            }
          );
          return;
        }
        case 'newInk':
          return this.perform({ op: 'drawing' }, () => this.switchTool('draw'));
        case 'clearStrokes':
          return this.perform({ op: 'clearStrokes' });
        case 'context':
          return this.context();
        case 'align':
          return this.quick('Align to selection', [
            ['alignTo:left', 'back', 'Left'],
            ['alignTo:centerX', 'align', 'Horizontal centers'],
            ['alignTo:right', 'next', 'Right'],
            ['alignTo:top', 'up', 'Top'],
            ['alignTo:centerY', 'align', 'Vertical centers'],
            ['alignTo:bottom', 'down', 'Bottom'],
          ]);
        case 'alignTo':
          return this.perform({ op: 'align', ids, edge: k });
        case 'merge':
        case 'delete':
        case 'duplicate':
          return this.perform({ op: id, ids, dx: 22 / this.stage.z, dy: 22 / this.stage.z });
        case 'split':
        case 'restore':
          return this.perform({ op: id });
        case 'forward':
        case 'backward':
        case 'front':
        case 'back':
          return this.perform({ op: 'order', ids, to: id });
        case 'aspect':
        case 'flipX':
        case 'flipY':
          return this.perform({ op: 'transform', [id]: !one()[id] });
        default:
          throw new Error('Unknown action: ' + id);
      }
    }
    key(e) {
      const key = e.key.toLowerCase(),
        cmd = e.metaKey || e.ctrlKey;
      if (key === 'escape') {
        e.preventDefault();
        if (this.panel || this.pop) this.closePanel();
        else if (this.editor.busy) this.stopWork();
        else if (this.stage.drag) this.stage.cancel();
        else if (this.tool !== 'move') this.leaveTool();
        else {
          this.editor.select([]);
          this.multi = false;
          this.refresh();
        }
        return;
      }
      if (this.panel) {
        if (
          e.key === 'Enter' &&
          (cmd || (e.target.tagName === 'INPUT' && e.target.type !== 'search')) &&
          this.acceptPanel
        ) {
          e.preventDefault();
          this.guard(() => this.acceptPanel());
        }
        return;
      }
      if (isInput(e.target)) return;
      if (this.pop) {
        if (key !== 'tab' && key !== 'enter') this.closePanel();
        else return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        this.stage.space = true;
        this.stage.el.style.cursor = 'grab';
        return;
      }
      if (cmd && key === 'v' && !this.clipboard && !window.PeelNative) return; // use paste event, including clipboard image bytes
      const mod = {
        z: e.shiftKey ? 'redo' : 'undo',
        y: 'redo',
        a: 'selectAll',
        s: 'save',
        e: 'export',
        o: 'open',
        i: 'import',
        n: 'new',
        d: 'duplicate',
        x: 'cut',
        c: e.shiftKey ? 'copyImage' : 'copy',
        v: 'paste',
        0: 'fit',
        1: 'fitSelection',
        '=': 'zoomIn',
        '+': 'zoomIn',
        '-': 'zoomOut',
      };
      const simple = {
        ...P.shortcuts,
        0: 'fit',
        1: 'fitSelection',
        '?': 'help',
        enter: 'done',
        backspace: 'delete',
        delete: 'delete',
        '[': 'backward',
        ']': 'forward',
        '{': 'back',
        '}': 'front',
        j: 'merge',
        m: 'multi',
        '=': 'zoomIn',
        '+': 'zoomIn',
        '-': 'zoomOut',
      };
      const code = (cmd ? mod : simple)[key];
      if (code) {
        e.preventDefault();
        this.guard(() => this.action(code, e));
        return;
      }
      if (key.startsWith('arrow') && this.doc.selection.length && this.tool === 'move' && !this.editor.busy) {
        e.preventDefault();
        const draft = copy(this.doc),
          d = e.shiftKey ? 10 : 1;
        for (const a of chosen(draft)) {
          if (a.locked) continue;
          a.x += key === 'arrowright' ? d : key === 'arrowleft' ? -d : 0;
          a.y += key === 'arrowdown' ? d : key === 'arrowup' ? -d : 0;
        }
        this.editor.record(draft, 'Nudge');
      }
    }
    bind() {
      const root = this.root,
        signal = this.events.signal;
      const on = (el, type, fn, opt = {}) => el.addEventListener(type, fn, { ...opt, signal });
      const mine = () =>
        this.options.standalone || this.root.contains(document.activeElement) || this.root.matches(':hover');
      on(root, 'click', (e) => {
        if (this.suppressClick > performance.now()) return;
        const btn = e.target.closest('[data-action]');
        if (!btn || btn.disabled) return;
        this.trigger = btn;
        this.hideTip();
        this.guard(() => this.action(btn.dataset.action, e));
      });
      on(this.$('shade'), 'click', () => this.closePanel());
      on(root, 'input', (e) => {
        const t = e.target;
        if (this.panel) {
          this.panelInput(t);
          return;
        }
        if (!t.dataset.param) return;
        const k = t.dataset.param;
        this[k] = k === 'ink' ? t.value : t.valueAsNumber;
        const out = t.closest('label')?.querySelector('output');
        if (out) out.textContent = this[k] * (k === 'radius' ? 2 : 1);
        if (k === 'ink') this.$('dock').querySelector('.sizeDot').style.background = t.value;
        this.stage.invalidate();
      });
      on(root, 'pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const button = e.target.closest('[data-tip]');
        if (!button) return;
        this.hideTip();
        this.tipTimer = setTimeout(() => this.showTip(button), 440);
      });
      on(root, 'pointerout', (e) => {
        if (e.target.closest('[data-tip]')) this.hideTip();
      });
      let hold, heldAt, panelSwipe;
      const release = () => {
        clearTimeout(hold);
        heldAt = null;
        if (this.comparing) {
          this.comparing = false;
          this.stage.preview = null;
          this.stage.invalidate();
        }
      };
      on(root, 'pointerdown', (e) => {
        // Suppress only the synthesized click ending a hold, never the next tap.
        this.suppressClick = 0;
        const button = e.target.closest('[data-action]');
        this.hideTip();
        if (e.target.closest('.panelHead') && !button && this.compact)
          panelSwipe = { x: e.clientX, y: e.clientY };
        if (!button) return;
        if (button.dataset.action === 'compare') {
          this.comparing = true;
          this.stage.preview = this.editor.state;
          this.stage.invalidate();
          return;
        }
        const what = button.dataset.action;
        if (!P.knowledge[what] || button.disabled) return;
        heldAt = { x: e.clientX, y: e.clientY };
        hold = setTimeout(() => {
          this.suppressClick = performance.now() + 540;
          this.help(what);
        }, 650);
      });
      on(window, 'pointerup', (e) => {
        release();
        if (panelSwipe && e.clientY - panelSwipe.y > 73 && Math.abs(e.clientX - panelSwipe.x) < 120)
          this.closePanel();
        panelSwipe = null;
      });
      on(window, 'pointercancel', () => {
        release();
        panelSwipe = null;
      });
      on(window, 'pointermove', (e) => {
        if (heldAt && Math.hypot(e.clientX - heldAt.x, e.clientY - heldAt.y) > 9) release();
      });
      on(window, 'keydown', (e) => {
        if (mine()) this.key(e);
      });
      on(window, 'keyup', (e) => {
        if (e.code === 'Space') {
          this.stage.space = false;
          this.stage.el.style.cursor = '';
        }
      });
      on(window, 'paste', (e) => {
        if (!mine() || isInput(e.target) || this.panel) return;
        const items = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
        if (items.length) {
          e.preventDefault();
          this.guard(() => this.fromFiles(items));
        }
      });
      on(this.$('pieces'), 'change', (e) => this.guard(() => this.importPieces([...e.target.files])));
      for (const name of ['pictures', 'project'])
        on(this.$(name), 'change', (e) =>
          this.guard(() =>
            e.target.dataset.replace
              ? this.swap(e.target.dataset.replace, e.target.files)
              : this.fromFiles(e.target.files, e.target.dataset.fresh === '1')
          )
        );
      on(root, 'dragover', (e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
          this.$('drop').hidden = this.panel === 'shelf';
        }
      });
      on(root, 'dragleave', (e) => {
        if (!e.relatedTarget || !root.contains(e.relatedTarget)) this.$('drop').hidden = true;
      });
      on(root, 'drop', (e) => {
        e.preventDefault();
        this.$('drop').hidden = true;
        this.guard(() =>
          this.panel === 'shelf'
            ? this.importPieces([...e.dataTransfer.files])
            : this.fromFiles(e.dataTransfer.files)
        );
      });
      on(document, 'visibilitychange', () => {
        if (document.hidden) {
          if (this.pendingPick) this.stopWork();
          else this.editor.analysis.reset();
          this.persist().catch(() => {});
        }
      });
      on(window, 'pagehide', () => this.persist().catch(() => {}));
      on(window, 'resize', () => this.stage.size());
      if (window.visualViewport && this.options.standalone) {
        const updateKeyboard = () => {
          const v = window.visualViewport;
          if (!this.root.isConnected || v.scale > 1.03) return;
          const occluded = Math.max(0, this.root.getBoundingClientRect().bottom - v.height - v.offsetTop);
          this.root.style.setProperty('--keyboard', occluded + 'px');
          if (occluded > 80 && this.panel && isInput(document.activeElement)) {
            const field = document.activeElement;
            const area = field.closest('.panelBody');
            if (!area) return;
            const r = field.getBoundingClientRect(),
              b = area.getBoundingClientRect();
            if (r.bottom > b.bottom) area.scrollTop += r.bottom - b.bottom + 6;
            if (r.top < b.top) area.scrollTop -= b.top - r.top + 6;
          }
        };
        on(visualViewport, 'resize', updateKeyboard);
        on(visualViewport, 'scroll', updateKeyboard);
        on(root, 'focusin', updateKeyboard);
      }
      on(root, 'contextmenu', (e) => {
        if (!isInput(e.target)) e.preventDefault();
      });
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.pendingPick = this.pickRun = null;
      this.events.abort();
      this.observer.disconnect();
      this.stage.resizeObserver.disconnect();
      this.editor.changed = () => {};
      this.editor.analysis.hint = () => {};
      this.editor.cancel();
      this.editor.renderer.clear();
      clearTimeout(this.saveTimer);
      clearTimeout(this.toastTimer);
      this.hideTip();
      if (this.stage.frame) cancelAnimationFrame(this.stage.frame);
      this.root.replaceChildren();
      this.root.classList.remove('peel');
    }
  }
  Object.assign(Room.prototype, P.files, P.panels, P.toolbar);
  async function mount(root, options = {}) {
    const ui = new Room(root, options);
    await ui.boot();
    return Object.freeze({
      flush: async () => {
        ui.stage.drawNow();
        await ui.persist();
      },
      beforeClose: async () => {
        await ui.persist();
        check(!ui.draft, 'Finish or cancel the open edit first.');
        check(!ui.editor.busy, 'An edit is still in progress.');
      },
      run: P.run,
      menu: (id) => ui.guard(() => ui.action(id)),
      receive: (files) => ui.guard(() => ui.receive(files)),
      features: () => ui.editor.analysis.status().then(copy),
      project: (opts) => ui.editor.project(opts),
      selection: () => ui.selectedProject(),
      insert: (project, where) => ui.insertProject(project, where),
      inspect: () => ({
        revision: ui.editor.revision,
        layers: P.summary(ui.doc),
        selection: [...ui.doc.selection],
      }),
      open: async (project) => {
        const ed = new P.Editor();
        await ed.load(project);
        return ui.replace(ed);
      },
      edit: async (step, inputs) => {
        check(!ui.draft, 'Finish the open panel first.');
        const ed = ui.editor;
        check(!ed.busy && !ui.pickRun, 'An edit is still in progress.');
        const edit = P.validateStep(copy(step));
        try {
          const result = await ed.execute(edit, inputs);
          check(!ui.destroyed && ed === ui.editor, 'The active document changed.');
          if (!ui.doc.mask && ui.tool === 'select') ui.leaveTool(false);
          else if (ui.doc.mask && ui.tool === 'move') ui.switchTool('select', true);
          if (['segment', 'foreground'].includes(edit.op)) ui.maskLabel = ed.analysis.trace.at(-1)?.method;
          return result?.id || null;
        } finally {
          // Host calls bypass the toolbar's perform()/drainPicks() wrappers.
          if (!ui.destroyed && ed === ui.editor && !ed.busy && !ui.pickRun) {
            ui.$('busy').hidden = true;
            ui.refresh();
          }
        }
      },
      render: (opts) => ui.editor.renderer.output(ui.editor.state, opts),
      destroy: () => ui.destroy(),
    });
  }
  Object.assign(P, { Room, mount });
})();
