// Local persistence is optional. A storage failure never masquerades as a successful save.
(() => {
  'use strict';
  const P = window.Peel,
    { uid, copy, check, asURL, outputURL } = P;
  const filename = (s) =>
    s
      .replace(/[\x00-\x1f/\\:*?"<>|]/g, '-')
      .trim()
      .slice(0, 110) || 'Untitled';
  const stem = (s) => s.replace(/\.[^.]+$/, '').slice(0, 160);
  const stamp = () => Date.now();
  class Shelf {
    constructor(namespace) {
      this.serial = Promise.resolve();
      this.ready = new Promise((ok, fail) => {
        try {
          const r = indexedDB.open('peelroom-' + namespace, 1);
          r.onupgradeneeded = () => {
            for (const key of ['files', 'index', 'settings']) r.result.createObjectStore(key);
          };
          r.onerror = r.onblocked = () => fail(new Error('Local storage is unavailable.'));
          r.onsuccess = () => ok(r.result);
        } catch (e) {
          fail(e);
        }
      });
      this.ready.catch(() => {});
    }
    async read(table, key) {
      const db = await this.ready;
      return new Promise((ok, fail) => {
        const tableStore = db.transaction(table).objectStore(table);
        const req = key === undefined ? tableStore.getAll() : tableStore.get(key);
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      });
    }
    async list() {
      return (await this.read('index')).sort((a, b) => b.stamp - a.stamp);
    }
    async current() {
      const id = await this.read('settings', 'active');
      if (!id) return null;
      const project = await this.read('files', id);
      return project ? { id, project } : null;
    }
    write(id, project, thumb, isPiece = false, template = false) {
      return this.putAll([{ id, project, thumb, piece: isPiece, template }]);
    }
    putAll(entries) {
      const run = async () => {
        const db = await this.ready;
        return new Promise((ok, fail) => {
          const t = db.transaction(['files', 'index', 'settings'], 'readwrite');
          t.oncomplete = ok;
          t.onerror = t.onabort = () => fail(t.error || new Error('Could not save on this device.'));
          const index = t.objectStore('index'),
            now = stamp();
          try {
            for (const [i, { id, project, thumb, piece, template }] of entries.entries()) {
              t.objectStore('files').put(project, id);
              // Read-modify-write in the same transaction so autosave cannot
              // accidentally lose a star that was just toggled in the shelf.
              const prior = index.get(id);
              prior.onsuccess = () =>
                index.put(
                  {
                    id,
                    title: project.scene.title,
                    thumb,
                    stamp: now + i,
                    favorite: prior.result?.favorite || false,
                    piece,
                    template,
                    layers: project.scene.layers.length,
                  },
                  id
                );
              if (!piece && !template) t.objectStore('settings').put(id, 'active');
            }
          } catch (error) {
            t.abort();
            fail(error);
          }
        });
      };
      this.serial = this.serial.catch(() => {}).then(run);
      return this.serial;
    }
    async favorite(id) {
      const db = await this.ready;
      return new Promise((ok, fail) => {
        const t = db.transaction('index', 'readwrite'),
          index = t.objectStore('index');
        const req = index.get(id);
        let updated;
        req.onsuccess = () => {
          if (!req.result) {
            t.abort();
            return;
          }
          updated = { ...req.result, favorite: !req.result.favorite };
          index.put(updated, id);
        };
        t.oncomplete = () => ok(updated);
        t.onerror = t.onabort = () => fail(t.error || new Error('Library item unavailable.'));
      });
    }
    async remove(id) {
      await this.serial.catch(() => {});
      const db = await this.ready;
      return new Promise((ok, fail) => {
        const t = db.transaction(['files', 'index'], 'readwrite');
        t.oncomplete = ok;
        t.onerror = () => fail(t.error);
        t.objectStore('files').delete(id);
        t.objectStore('index').delete(id);
      });
    }
  }
  async function send(blob, name, share = false) {
    if (window.PeelNative)
      return window.PeelNative.save({ dataURL: await asURL(blob), name, mime: blob.type, share });
    if (share && navigator.share) {
      const file = new File([blob], name, { type: blob.type });
      check(
        navigator.canShare?.({ files: [file] }),
        'File sharing is not available here. Download the image instead.'
      );
      await navigator.share({ files: [file] });
      return true;
    }
    const a = document.createElement('a');
    a.download = name;
    const url = URL.createObjectURL(blob);
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return true;
  }
  async function copyPixels(c) {
    const dataURL = outputURL(c);
    if (window.PeelNative) return window.PeelNative.copy({ dataURL });
    check(
      navigator.clipboard?.write && window.ClipboardItem,
      'Clipboard access is unavailable. Use Download instead.'
    );
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': P.dataToBlob(dataURL) })]);
    return true;
  }
  async function bundled(path, ext = 'webp') {
    if (window.PeelExample?.[path]) return window.PeelExample[path];
    const res = await fetch('assets/' + path + '.' + ext);
    check(res.ok, 'Example photo unavailable.');
    return asURL(await res.blob());
  }
  async function example() {
    const e = new P.Editor();
    const [scene, cat] = await Promise.all([bundled('valley'), bundled('cat')]);
    await e.batch(
      [
        { op: 'frame', x: 0, y: 0, width: 1080, height: 1080 },
        { op: 'addImage', input: 'scene', name: 'The Alps', width: 1080, height: 1080, locked: true },
        {
          op: 'caption',
          name: 'Out of office',
          text: 'OUT OF\nOFFICE',
          x: 475,
          y: 276,
          font: 'Anton',
          fontSize: 192,
          rotation: -5,
          fill: '#fff7db',
          align: 'center',
          outline: '#1e2b4a',
          outlineWidth: 6,
          lineSpacing: 1.03,
          italic: true,
        },
        { op: 'addImage', input: 'cat', name: 'Vacation mode', x: 494, y: 708, width: 744, height: 744 },
        {
          op: 'shape',
          name: 'Sunburst',
          shape: 'burst',
          width: 216,
          height: 216,
          x: 863,
          y: 386,
          rotation: 9,
          fill: '#fce541',
        },
        {
          op: 'caption',
          name: 'BRB!',
          text: 'BRB!',
          x: 864,
          y: 383,
          font: 'Caveat',
          fontSize: 71,
          rotation: 10,
          fill: '#191c1f',
          outlineWidth: 1,
          outline: '#191c1f',
        },
        {
          op: 'shape',
          shape: 'spark',
          name: 'Spark',
          width: 73,
          height: 97,
          x: 132,
          y: 493,
          fill: '#fff7db',
          rotation: 8,
        },
        {
          op: 'shape',
          shape: 'spark',
          name: 'Twinkle',
          width: 35,
          height: 48,
          x: 181,
          y: 440,
          fill: '#fff7db',
          rotation: 8,
        },
        { op: 'title', title: 'Out of office' },
      ],
      { scene, cat },
      'Example'
    );
    e.state.selection = [];
    e.revision = 0;
    e.undoStack = [];
    return e;
  }
  // A genuine, already-selected detail from the same photograph as the
  // starter. A saved mask lets even the lightweight editor teach dragging,
  // including offline, without pretending it just ran a model.
  async function practice() {
    const e = new P.Editor();
    const [scene, cat, glasses] = await Promise.all([
      bundled('valley'),
      bundled('cat'),
      bundled('glasses', 'png'),
    ]);
    const smile = Array.from({ length: 41 }, (_, i) => {
      const t = i / 20 - 1;
      return { x: (567 + 67 * t) / 1080, y: (439 - 33 * t * t - 10 * t) / 1080 };
    });
    await e.batch(
      [
        { op: 'title', title: 'Give the sun some shades' },
        { op: 'frame', x: 0, y: 0, width: 1080, height: 1080 },
        {
          op: 'addImage',
          input: 'scene',
          name: 'Alps',
          x: 540,
          y: 540,
          width: 1080,
          height: 1080,
          locked: true,
        },
        {
          op: 'shape',
          shape: 'burst',
          name: 'Sunshine',
          x: 538,
          y: 333,
          width: 590,
          height: 590,
          fill: '#ffde3e',
          rotation: 4,
        },
        { op: 'drawing', name: 'Smile' },
        { op: 'stroke', points: smile, color: '#371e21', radius: 11 },
        {
          op: 'shape',
          shape: 'spark',
          name: 'Twinkle',
          fill: '#fff9df',
          x: 202,
          y: 219,
          width: 79,
          height: 118,
          rotation: -8,
        },
        {
          op: 'shape',
          shape: 'spark',
          name: 'Shine',
          fill: '#fff9df',
          x: 907,
          y: 387,
          width: 66,
          height: 87,
          rotation: 10,
        },
        {
          op: 'shape',
          shape: 'spark',
          name: 'Glint',
          fill: '#fff9df',
          x: 957,
          y: 329,
          width: 34,
          height: 46,
          rotation: 10,
        },
        {
          op: 'caption',
          name: 'Punchline',
          text: 'OFF DUTY',
          font: 'Anton',
          x: 520,
          y: 794,
          fontSize: 240,
          italic: true,
          fill: '#fff7dc',
          outlineWidth: 18,
          outline: '#142039',
          rotation: -6,
        },
        { op: 'addImage', input: 'cat', name: 'Borrow my shades', x: 1570, y: 540, width: 806, height: 806 },
        { op: 'mask', input: 'glasses' },
      ],
      { scene, cat, glasses },
      'Lift lesson'
    );
    e.revision = 0;
    e.undoStack = [];
    return e;
  }
  const files = {
    async boot() {
      await P.loadFonts();
      let editor,
        id,
        demo = false;
      try {
        if (this.options.project) {
          editor = new P.Editor();
          await editor.load(this.options.project);
        } else if (this.shelf) {
          const saved = await this.shelf.current();
          if (saved) {
            const e = new P.Editor();
            await e.load(saved.project);
            editor = e;
            id = saved.id;
          }
        }
      } catch (error) {
        this.error(error);
      }
      if (!editor && this.options.example !== false) {
        try {
          editor = await example();
          demo = true;
        } catch (err) {
          this.notify('Open a photo to start. The example needs a local web server.');
        }
      }
      this.adopt(editor || new P.Editor(), { id, demo });
    },
    adopt(ed, { id, demo = false } = {}) {
      clearTimeout(this.saveTimer);
      this.pendingPick = this.pickRun = null;
      this.$('busy').hidden = true;
      this.editor?.cancel();
      this.editor = ed;
      this.id = id || uid();
      this.exportArea = null;
      this.demo = demo;
      this.modified = false;
      this.draft = null;
      this.panel = null;
      this.pop = null;
      this.tool = 'move';
      this.sub = 'plus';
      this.multi = false;
      this.features = null;
      this.review = null;
      this.closePanel(false);
      this.status(demo ? 'Example' : id ? 'Saved locally' : 'Local project');
      this.bindEditor(ed);
      this.stage?.cancel();
      this.refresh();
      this.stage?.fit();
      if (ed.state.mask && ed.active?.visible && !ed.active.locked) this.switchTool('select', true);
      // A hidden WKWebView pauses requestAnimationFrame until it becomes visible.
      // Paint the opened document once now as well, including for native snapshots.
      this.stage?.drawNow();
      ed.analysis.picker = this.picker || 'auto';
      ed.analysis
        .status()
        .then((x) => {
          if (!this.destroyed && this.editor === ed) {
            this.features = x;
            this.syncDock();
          }
        })
        .catch(() => {});
    },
    bindEditor(ed) {
      ed.analysis.hint = (msg) => {
        if (this.editor === ed) this.busyMessage(msg);
      };
      ed.changed = (kind) => {
        if (this.destroyed || ed !== this.editor) return;
        if (kind === 'edit') {
          this.modified = true;
          this.demo = false;
          this.scheduleSave();
          this.options.onChange?.({ revision: ed.revision, summary: P.summary(ed.state) });
          this.root.dispatchEvent(new CustomEvent('peelroom:change', { detail: { revision: ed.revision } }));
        }
        if (!ed.active && !['hand', 'frame'].includes(this.tool)) this.tool = 'move';
        this.refresh();
      };
    },
    scheduleSave() {
      if (!this.shelf) {
        this.status('In memory');
        return;
      }
      this.status('Saving…');
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.persist().catch(() => {}), 450);
    },
    async persist() {
      if (!this.shelf || this.demo || !this.modified) return;
      clearTimeout(this.saveTimer);
      const ed = this.editor,
        rev = ed.revision,
        id = this.id;
      try {
        const shot = ed.renderer.output(ed.state, { maxEdge: 210 });
        const thumb = outputURL(shot);
        P.release(shot);
        await this.shelf.write(id, ed.project(), thumb);
        if (ed === this.editor && rev === ed.revision) {
          this.modified = false;
          this.status('Saved locally');
        }
      } catch (e) {
        if (ed === this.editor) this.status('Save to file', true);
        if (!this.warned) {
          this.warned = true;
          this.notify('No local autosave. Save a .peel file to keep your layers.');
        }
        throw e;
      }
    },
    async replace(ed, options = {}) {
      if (this.modified && this.shelf) {
        try {
          await this.persist();
        } catch (e) {
          if (
            !(await this.ask(
              'Keep working here?',
              'Autosave failed. Switching projects will discard unsaved edits.',
              'Switch anyway'
            ))
          )
            return false;
        }
      }
      if (this.modified && !this.shelf && !this.options.onChange) {
        if (
          !(await this.ask(
            'Switch projects?',
            'Unsaved changes will not be available in this view.',
            'Switch'
          ))
        )
          return false;
      }
      this.adopt(ed, options);
      return true;
    },
    async tryLift() {
      const ed = await practice();
      if ((await this.replace(ed, { demo: true })) && !this.options.embedded)
        this.notify('Drag the tinted glasses from the cat to the sun.', 5400);
    },
    async startFresh(demo = false, frame = null) {
      const ed = demo ? await example() : new P.Editor();
      if (frame) {
        ed.state.frame = frame;
        ed.state.framed = true;
      }
      if ((await this.replace(ed, { demo })) && !demo) {
        this.modified = true;
        this.scheduleSave();
      }
    },
    async chooseFiles(kind, startNew = false) {
      if (window.PeelNative) {
        const files = await window.PeelNative.open({ kind });
        if (files.length) await this.receive(files, startNew);
        return;
      }
      const input = this.$(kind === 'image' ? 'pictures' : 'project');
      input.value = '';
      input.multiple = kind === 'image';
      delete input.dataset.replace;
      input.dataset.fresh = startNew ? '1' : '0';
      input.click();
    },
    async replaceContents() {
      const l = this.active;
      check(
        l && ['image', 'shape'].includes(l.type) && !l.locked,
        'Select an unlocked image or placeholder.'
      );
      if (window.PeelNative) {
        const files = await window.PeelNative.open({ kind: 'image', single: true });
        if (files.length) await this.swap(l.id, files);
        return;
      }
      const input = this.$('pictures');
      input.value = '';
      input.multiple = false;
      input.dataset.replace = l.id;
      input.click();
    },
    async swap(id, files) {
      check(files.length === 1, 'Choose just one replacement photo.');
      const file = files[0],
        src = file.dataURL || (await asURL(file));
      return this.perform(
        { op: 'replaceImage', input: 'new', id, name: stem(file.name), fit: 'cover' },
        () => {
          this.leaveTool();
          this.notify('Replaced · Undo restores the old layer');
        },
        { new: src }
      );
    },
    async fromFiles(items, startNew = false) {
      const files = await Promise.all(
        [...items].map(async (file) => ({ name: file.name, dataURL: await asURL(file) }))
      );
      if (files.length) await this.receive(files, startNew);
    },
    async receive(items, startNew = false) {
      if (!items?.length) return;
      check(!this.editor.busy, 'Finish the current tool first.');
      this.closePanel();
      const project = items.find(
        (i) => /\.peel$/i.test(i.name) || i.dataURL.startsWith('data:application/json;')
      );
      if (project) {
        check(items.length === 1, 'Open one .peel file at a time.');
        const ed = new P.Editor();
        await ed.load(JSON.parse(P.bytesTextURL(project.dataURL)));
        if (await this.replace(ed)) {
          this.modified = true;
          this.scheduleSave();
          this.notify('Opened ' + ed.state.title);
        }
        return;
      }
      const fresh = this.demo || startNew;
      const ed = fresh ? new P.Editor() : this.editor;
      const first = !ed.state.layers.length && !ed.state.framed;
      const steps = [],
        inputs = {};
      // All files decode before a single atomic change. Never replace a good project on failure.
      let frame = ed.state.frame;
      // A batch from an empty desk is a destination plus materials. Arrange
      // them across a wide view and down a phone view, without modifying
      // source pixels. A single later addition still lands on the canvas.
      const layout = items.length > 1,
        space = this.stage.available();
      const across = space.width >= space.height;
      const existing = ed.state.layers.some((l) => l.visible) ? P.sceneBounds(ed.state) : frame;
      for (let i = 0; i < items.length; i++) {
        const { dataURL, name } = items[i],
          key = 'photo' + i;
        inputs[key] = dataURL;
        const a = await P.decode(dataURL);
        const step = { op: 'addImage', input: key, name: stem(name) || 'Photo' };
        if (first && i === 0) {
          frame = { x: 0, y: 0, width: a.width, height: a.height };
        } else if (layout) {
          const previous = first ? frame : existing;
          const start = i - (first ? 1 : 0);
          const count = items.length - (first ? 1 : 0);
          const rows = Math.ceil(Math.sqrt(count));
          const cellW = frame.width / rows,
            cellH = frame.height / rows;
          const gap = Math.min(cellW, cellH) * (across ? 0.09 : 0.16);
          const out = Math.floor(start / rows),
            side = start % rows;
          const fit = Math.min(1, cellW / a.width, cellH / a.height);
          const x = across
            ? Math.max(previous.x + previous.width, frame.x + frame.width) + gap + out * (cellW + gap)
            : frame.x + side * (cellW + gap);
          const y = across
            ? frame.y + side * (cellH + gap)
            : Math.max(previous.y + previous.height, frame.y + frame.height) + gap + out * (cellH + gap);
          Object.assign(step, { width: a.width * fit, x: x + cellW / 2, y: y + cellH / 2 });
        } else {
          const ratio = Math.min(1, (frame.width * 0.7) / a.width, (frame.height * 0.7) / a.height);
          const offset = (i % 5) * Math.min(frame.width, frame.height) * 0.034;
          Object.assign(step, {
            width: a.width * ratio,
            x: frame.x + frame.width / 2 + offset,
            y: frame.y + frame.height / 2 + offset,
          });
        }
        steps.push(step);
      }
      if (first) steps.unshift({ op: 'title', title: stem(items[0].name) || 'Untitled' });
      if (layout && first) steps.push({ op: 'frame', ...frame });
      await ed.batch(steps, inputs, 'Import');
      if (fresh) {
        if (!(await this.replace(ed))) return;
        this.modified = true;
        this.scheduleSave();
      }
      if (!fresh) this.leaveTool(false);
      if (first || fresh || layout) this.stage.fit();
      if (first && layout) {
        this.exportArea = null;
        this.notify('First photo = export frame · Pick a piece from another', 4200);
      } else this.notify('Added ' + items.length + (items.length === 1 ? ' image' : ' images'));
    },
    async saveProject(selected = false) {
      const project = selected ? this.editor.selectedProject() : this.editor.project();
      const file = filename(this.doc.title) + (selected ? ' - piece' : '') + '.peel';
      if (await send(new Blob([JSON.stringify(project)], { type: 'application/json' }), file)) {
        this.notify('Project saved · ' + project.scene.layers.length + ' editable layers');
        if (!this.shelf && !selected) this.modified = false;
      }
    },
    async sendImage(opts, to = 'download') {
      const c = this.editor.renderer.output(this.editor.state, opts);
      try {
        const jpg = opts.kind === 'jpeg';
        const name =
          filename(this.doc.title) +
          (opts.area === 'selection' ? ' - selection' : '') +
          (jpg ? '.jpg' : '.png');
        const done =
          to === 'copy'
            ? await copyPixels(c)
            : await send(P.dataToBlob(outputURL(c, jpg ? 'jpeg' : 'png')), name, to === 'share');
        if (done) {
          this.notify(
            (to === 'copy' ? 'Copied ' : to === 'share' ? 'Shared ' : 'Exported ') +
              c.width +
              ' × ' +
              c.height
          );
          this.closePanel();
        }
      } finally {
        P.release(c);
      }
    },
    async saveTemplate() {
      check(this.shelf, 'Enable local storage to save a reusable layout.');
      const e = this.editor;
      check(e.state.layers.length, 'Create a layout first.');
      const project = e.project({ history: false });
      project.scene.mask = null;
      project.scene.selection = [];
      const keep = P.refs(project.scene);
      for (const id in project.assets) if (!keep.has(id)) delete project.assets[id];
      const frame = e.renderer.output(project.scene, { maxEdge: 240 }),
        thumb = outputURL(frame);
      P.release(frame);
      await this.shelf.write(uid(), project, thumb, false, true);
      this.notify('Saved a reusable copy · Library → Layouts');
    },
    async choosePieces() {
      check(this.shelf, 'Use a persistent workspace to keep cutouts.');
      if (window.PeelNative) {
        const items = await window.PeelNative.open({ kind: 'image' });
        if (items.length) await this.importPieces(items);
        return;
      }
      const input = this.$('pieces');
      input.value = '';
      input.click();
    },
    async importPieces(files) {
      check(this.shelf, 'Use a persistent workspace to keep cutouts.');
      if (!files.length) return;
      const batch = [];
      const panel = this.$('shelfGrid');
      for (const file of files) {
        // Keep one decoded source at a time. A bad file or quota failure
        // must not leave a half-installed set or change the current scene.
        const ed = new P.Editor();
        const name = stem(file.name) || 'Cutout';
        const img = file.dataURL || (await asURL(file));
        await ed.execute({ op: 'addImage', name, input: 'piece' }, { piece: img });
        ed.state.title = name;
        const small = ed.renderer.output(ed.state, { maxEdge: 220 });
        const thumb = outputURL(small);
        P.release(small);
        batch.push({
          id: uid(),
          piece: true,
          template: false,
          thumb,
          project: ed.project({ history: false }),
        });
        ed.renderer.clear();
      }
      await this.shelf.putAll(batch);
      if (this.destroyed) return;
      if (panel && this.$('shelfGrid') === panel) await this.library('cutouts');
      this.notify('Added ' + batch.length + (batch.length === 1 ? ' cutout' : ' cutouts') + ' to Library');
    },
    async savePiece() {
      check(this.shelf, 'Local storage is disabled here.');
      const ed = this.editor,
        ls = ed.selected;
      check(ls.length, 'Choose something to save.');
      const piece = new P.Editor();
      const d = copy(ed.state);
      d.layers = d.layers.filter((l) => d.selection.includes(l.id));
      d.mask = null;
      d.frame = P.bounds(d.layers);
      d.framed = true;
      d.title = ls.length === 1 ? ls[0].name : ed.state.title + ' · ' + ls.length + ' layers';
      piece.state = d;
      piece.assets = ed.assets;
      piece.renderer = ed.renderer;
      const small = piece.renderer.output(d, { maxEdge: 220 });
      const thumb = outputURL(small);
      P.release(small);
      await this.shelf.write(uid(), piece.project(), thumb, true);
      this.notify('Added to your cutouts');
    },
    async fromShelf(id, type) {
      const project = await this.shelf.read('files', id);
      check(project, 'This item is no longer available.');
      if (type !== 'piece') {
        const old = new P.Editor();
        await old.load(project);
        if (await this.replace(old, type === 'template' ? {} : { id })) {
          this.modified = true;
          this.scheduleSave();
        }
        return;
      }
      await this.insertProject(project);
      this.notify('Inserted ' + project.scene.title);
    },
    async insertProject(project, where = {}) {
      const ed = this.editor;
      check(!ed.busy && !this.draft, 'Finish the current edit first.');
      const placement = {};
      for (const k of ['x', 'y', 'width']) if (where[k] !== undefined) placement[k] = where[k];
      await ed.execute({ op: 'insert', input: 'piece', ...placement }, { piece: project });
      check(ed === this.editor, 'The project changed.');
      this.closePanel();
      this.leaveTool(false);
      this.stage.fit();
      return [...ed.state.selection];
    },
    selectedProject() {
      return this.editor.selectedProject();
    },
    copyLayers(cut = false) {
      const ed = this.editor;
      this.clipboard = this.selectedProject();
      if (cut) return this.perform({ op: 'delete', ids: ed.state.selection });
      this.notify('Layers copied inside Peelroom');
    },
    async pasteLayers() {
      if (this.clipboard) {
        const ed = this.editor,
          ls = copy(this.clipboard.scene.layers);
        for (const l of ls)
          for (const prop of ['asset', 'alpha', 'art'])
            if (l[prop]) l[prop] = await ed.assets.add(this.clipboard.assets[l[prop]]);
        await ed.execute({ op: 'insertLayers', layers: ls, dx: 20 / this.stage.z, dy: 20 / this.stage.z });
        return;
      }
      if (window.PeelNative?.paste) {
        const files = await window.PeelNative.paste();
        check(files.length, 'No image on the clipboard.');
        return this.receive(files);
      }
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read(),
          files = [];
        for (const i of items) {
          const type = i.types.find((t) => t.startsWith('image/'));
          if (type) files.push({ name: 'Pasted image', dataURL: await asURL(await i.getType(type)) });
        }
        check(files.length, 'No image on the clipboard.');
        return this.receive(files);
      }
      throw new Error('Paste a photo with ⌘V or Ctrl+V.');
    },
  };
  Object.assign(P, { Shelf, files, filename, send, copyPixels, example });
})();
