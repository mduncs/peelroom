(() => {
  'use strict';
  const P = window.Peel;
  const paths = {
    pointer: 'M4 3l16 10-7 1-3 7Z',
    hand: 'M8 13V6a1.5 1.5 0 013 0v5-7a1.5 1.5 0 013 0v7-6a1.5 1.5 0 013 0v7-4a1.5 1.5 0 013 0v7a6 6 0 01-6 6h-2c-3 0-4-2-5-3l-4-6c1-2 3-1 5 1Z',
    photo: 'M4 4h16v16H4zM4 16l5-5 4 4 2-2 5 5M16 8h.01',
    addPhoto: 'M12 4H5a2 2 0 00-2 2v12a2 2 0 002 2h14a2 2 0 002-2v-6M3 16l5-5 5 5 3-3 5 5M18 2v8m-4-4h8',
    plus: 'M5 12h14M12 5v14',
    minus: 'M5 12h14',
    close: 'M6 6l12 12M6 18L18 6',
    chevron: 'M6 9l6 6 6-6',
    check: 'M4 12l5 5L20 6',
    back: 'M14 5l-7 7 7 7',
    next: 'M9 5l7 7-7 7',
    undo: 'M9 5l-6 6 6 6M4 11h10a6 6 0 016 6v2',
    redo: 'M15 5l6 6-6 6m5-6H10a6 6 0 00-6 6v2',
    export: 'M12 15V3M7 8l5-5 5 5M4 13v6a2 2 0 002 2h12a2 2 0 002-2v-6',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3',
    save: 'M4 4h12l4 4v12H4ZM8 4v6h7V4m-7 16v-6h8v6',
    book: 'M5 4q3-2 7 1 4-3 7-1v16q-4-2-7 0-4-2-7 0ZM12 5v15',
    help: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0ZM9 9a3 3 0 116 0c0 2-3 2-3 4m0 3.4v.2',
    more: 'M4.8 12h.3m6.8 0h.3m6.8 0h.3',
    settings:
      'M3 6h8m4 0h6M3 12h3m4 0h11M3 18h11m4 0h3M13 4a2 2 0 100 4 2 2 0 000-4ZM8 10a2 2 0 100 4 2 2 0 000-4Zm8 6a2 2 0 100 4 2 2 0 000-4Z',
    library: 'M4 5v15m5-17v17m5-15 6 14',
    layers: 'M2 8l10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5',
    up: 'M12 20V4m-6 6 6-6 6 6',
    down: 'M12 4v16m-6-6 6 6 6-6',
    lock: 'M6 10h12v10H6zM8 10V7a4 4 0 018 0v3M12 14v2',
    unlock: 'M6 10h12v10H6zM8 10V7a4 4 0 018 0M12 14v2',
    eye: 'M2 12c5-9 15-9 20 0-5 9-15 9-20 0ZM15 12a3 3 0 11-6 0 3 3 0 116 0Z',
    eyeOff:
      'M3 3l18 18M9 5.6c5-1.4 10 1 13 6.4a20 20 0 01-3 4M6 7c-2 1-3 3-4 5 3 6 9 8 14 6M9 10a3 3 0 004 4',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    duplicate: 'M8 8h13v13H8zM4 16H3V3h13v1M11 14.5h7m-3.5-3.5v7',
    clipboard: 'M8 6H5v15h14V6h-3M8 3h8v5H8zM9 13h6m-6 4h4',
    trash: 'M3 6h18M9 6V3h6v3M6 7l1 14h10l1-14m-8 4v6m4-6v6',
    folder: 'M3 19V5h7l2 3h9v11ZM3 11h18',
    frame: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8v8H8Z',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    crop: 'M6 2v16h16M2 6h16v16M9 15l6-6',
    flipX: 'M12 3v2m0 4v2m0 4v2m0 3v1M9 5l-7 14h7ZM15 5l7 14h-7Z',
    flipY: 'M3 12h2m4 0h2m4 0h2m3 0h1M5 9l14-7v7ZM5 15l14 7v-7Z',
    rotate: 'M19 4v6h-6m6 0a8 8 0 10.2 5',
    fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
    shrink: 'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4',
    zoom: 'M17 10a7 7 0 11-14 0 7 7 0 1114 0Zm-2 5 6 6M7 10h6m-3-3v6',
    search: 'M18 10.5a7.5 7.5 0 11-15 0 7.5 7.5 0 1115 0ZM16 16l5 5',
    cut: 'M4 4l16 16M4 20l6-6m4-4 6-6M8 6a3 3 0 11-6 0 3 3 0 116 0ZM8 18a3 3 0 11-6 0 3 3 0 116 0Z',
    pick: 'M5 19l12-12m-2-2 4 4M3 18l3 3L21 6l-3-3ZM6 3v6M3 6h6m9 9v5m-2.5-2.5h5',
    segment:
      'M7 4a8 8 0 00-4 5m0 5a8 8 0 004 5m5 1a8 8 0 005-3M13 4l2 1M10 10l10 4-4 2-2 5ZM20 2v5m-2.5-2.5h5',
    foreground:
      'M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M6 18c0-3 2-5 6-5s6 2 6 5M15 8a3 3 0 11-6 0 3 3 0 116 0Z',
    brush: 'M9 14C12 9 19 2 21 3s-5 11-9 13M10 13c-6-3-4 5-8 6 4 2 11 2 10-3l-2-3Z',
    eraser: 'M3 14L14 3a2 2 0 013 0l4 4a2 2 0 010 3L10 21H8l-5-5a2 2 0 010-2ZM7 10l7 7m-4 4h11',
    repair:
      'M4 13L14 3a2 2 0 013 0l4 4a2 2 0 010 3L11 20a3 3 0 01-5 0l-3-3a3 3 0 011-4ZM12 6l6 6m-12-1 6 6M10 11h.1m3 2h.1m-1-4h.1m3 2h.1',
    seam: 'M12 3v18m-7-14h4m6 0h4M5 12h4m6 0h4M5 17h4m6 0h4',
    mask: 'M10 6a7 7 0 100 12M10 6v12M14 6l3 1m-3 4 5 1m-5 4 3 1',
    box: 'M4 8V4h4m3 0h2m3 0h4v4m0 3v2m0 3v4h-4m-3 0h-2m-3 0H4v-4m0-3v-2',
    lasso: 'M6 16a10 7 0 1114-7c0 6-7 9-11 8m0 0a2 2 0 11-4 0 2 2 0 114 0Zm-1 2q4 4 9 0',
    type: 'M5 8V4h14v4M12 4v16M8 20h8',
    shapes: 'M4 4h12v6M4 4v12h6m11-1a6 6 0 11-12 0 6 6 0 0112 0Z',
    rect: 'M4 4h16v16H4z',
    ellipse: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0Z',
    line: 'M4 20L20 4',
    arrow: 'M4 20L20 4M8 4h12v12',
    polygon: 'M7 4h10l5 8-5 8H7l-5-8Z',
    star: 'M12 3l3 6 6.5 1-4.7 4.6 1 6.4-5.8-3-5.8 3 1-6.4L2.5 10 9 9Z',
    spark: 'M12 2c1 7 3 9 10 10-7 1-9 3-10 10C11 15 9 13 2 12 9 11 11 9 12 2Z',
    burst: 'M12 2l2 4 5-2-1 5 4 3-4 3 1 5-5-2-2 4-2-4-5 2 1-5-4-3 4-3-1-5 5 2Z',
    bubble: 'M4 4h16v13H9l-5 4Z',
    send: 'M4 12h15m-5-5 5 5-5 5',
    split: 'M4 19l5-5V7H3v5m17 7-5-5V7h6v5M12 3v2m0 4v2m0 4v2m0 4h.1',
    merge: 'M4 4h6v6H4zM14 14h6v6h-6zM19 9V5h-5M5 14v5h5',
    selectAll: 'M5 5h14v14H5zM3 3h4v4H3zM17 3h4v4h-4zM17 17h4v4h-4zM3 17h4v4H3z',
    align: 'M3 4h18M5 8h5v8H5zm9 0h5v12h-5z',
    reset: 'M4 4v6h6m-6 0a8 8 0 11.3 6',
    magnet: 'M5 4v10a7 7 0 0014 0V4h-5v10a2 2 0 01-4 0V4ZM5 9h5m4 0h5',
    heart: 'M12 21L4 13C-2 7 5 0 12 7 19 0 26 7 20 13Z',
    pin: 'M9 3h6l1 7 4 5H4l4-5ZM12 15v6',
    pencil: 'M4 16L16 4l4 4L8 20H4ZM14 6l4 4',
    color: 'M19 14a7 7 0 11-14 0c0-4 7-12 7-12s7 8 7 12Z',
    info: 'M21 12a9 9 0 11-18 0 9 9 0 1118 0ZM12 11v6m0-10v.1',
  };
  function escape(s = '') {
    return String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  }
  function icon(k, n = 21) {
    const weight = k === 'more' ? 3.7 : 1.8;
    return (
      '<svg aria-hidden="true" width="' +
      n +
      '" height="' +
      n +
      '" viewBox="0 0 24 24" class="icon" fill="none" stroke="currentColor" stroke-width="' +
      weight +
      '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      (paths[k] || paths.more) +
      '"/></svg>'
    );
  }
  function button(id, glyph, label, opts = {}) {
    if (opts.key && !/Mac|iPhone|iPad/.test(navigator.platform))
      opts = { ...opts, key: opts.key.replaceAll('⇧', 'Shift+').replaceAll('⌘', 'Ctrl+') };
    return (
      '<button type="button" data-action="' +
      escape(id) +
      '" aria-label="' +
      escape(label) +
      '"' +
      (opts.active !== undefined ? ' aria-pressed="' + !!opts.active + '"' : '') +
      (opts.disabled ? ' disabled' : '') +
      (opts.tip === false ? '' : ' data-tip="' + escape(opts.tip || label) + '"') +
      (opts.key ? ' data-key="' + escape(opts.key) + '"' : '') +
      ' class="' +
      escape(opts.cls || '') +
      '">' +
      (glyph ? icon(glyph, opts.size) : '') +
      (opts.text ? '<span>' + escape(opts.text === true ? label : opts.text) + '</span>' : '') +
      (opts.after ? icon(opts.after, 16) : '') +
      (opts.key ? '<kbd>' + escape(opts.key) + '</kbd>' : '') +
      '</button>'
    );
  }
  Object.assign(P, { icon, escape, button });
})();
