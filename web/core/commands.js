// Small machine-readable vocabulary shared by the skill and the two renderers.
// No shell strings, URLs or paths go through this protocol.
(() => {
  'use strict';
  const transform = 'x y width height rotation flipX flipY opacity aspect locked visible name';
  const type = 'text font fontSize fill outline outlineWidth italic align wrap lineSpacing';
  const style = 'shape fill stroke strokeWidth radius';
  const spec = {
    title: 'title',
    frame: 'x y width height',
    addImage: 'input ' + transform,
    insert: 'input x y width',
    replaceImage: 'id input name fit',
    caption: type + ' ' + transform,
    shape: style + ' ' + transform,
    drawing: transform,
    select: 'ids',
    transform: 'id ids ' + transform,
    text: 'id ' + type + ' ' + transform,
    style: 'id ' + style,
    duplicate: 'id ids dx dy',
    delete: 'id ids',
    order: 'id ids to index',
    align: 'ids edge',
    merge: 'ids name',
    split: 'id minimum',
    crop: 'id rect',
    effects: 'id values reset',
    restore: 'id what',
    stroke: 'id points color radius opacity erase',
    clearStrokes: 'id',
    wand: 'id point tolerance mode',
    foreground: 'id alternatives',
    chooseMask: 'id index',
    segment: 'id points box quality alternatives',
    mask: 'id input rect points radius closed mode sources space',
    clearMask: '',
    invertMask: 'id',
    feather: 'id radius',
    offsetMask: 'id pixels',
    refineMask: 'id radius',
    lift: 'id mode name dx dy front',
    erase: 'id',
    repair: 'id',
    seam: 'id sources',
    undo: '',
    redo: '',
  };
  const fields = Object.freeze(
    Object.fromEntries(Object.entries(spec).map(([key, s]) => [key, Object.freeze(s ? s.split(' ') : [])]))
  );
  function validateStep(step) {
    const op = step?.op;
    if (typeof op !== 'string' || !Object.hasOwn(fields, op)) throw Error('Unknown editing operation: ' + op);
    for (const k of Object.keys(step)) {
      if (!['op', 'ref'].includes(k) && !fields[op].includes(k))
        throw Error('Unknown ' + op + ' field: ' + k);
    }
    if (step.id !== undefined && step.ids !== undefined) throw Error('Pass either id or ids, not both.');
    for (const k of ['id', 'input', 'ref'])
      if (step[k] !== undefined && (typeof step[k] !== 'string' || !step[k]))
        throw Error('Missing ' + k + '.');
    for (const k of ['ids', 'sources'])
      if (
        step[k] !== undefined &&
        (!Array.isArray(step[k]) || !step[k].every((v) => typeof v === 'string' && v))
      )
        throw Error('Expected an array of layer IDs.');
    if (op === 'mask' && step.space !== undefined && !['source', 'stack'].includes(step.space))
      throw Error('Mask space is source or stack.');
    if (op === 'mask' && ['input', 'rect', 'points'].filter((k) => step[k] !== undefined).length !== 1)
      throw Error('Choose one mask input, rectangle or path.');
    if (op === 'restore' && step.what !== undefined && !['crop', 'alpha'].includes(step.what))
      throw Error('Restore crop or alpha, or omit what for both and all adjustments.');
    if (
      op === 'order' &&
      step.index !== undefined &&
      (!Number.isInteger(step.index) || step.to !== undefined)
    )
      throw Error('Use a zero-based stack index or a relative position.');
    if (
      op === 'split' &&
      step.minimum !== undefined &&
      (!Number.isSafeInteger(step.minimum) || step.minimum < 1)
    )
      throw Error('Minimum area is a positive pixel count.');
    if (
      op === 'wand' &&
      ![step.point?.x, step.point?.y].every((v) => typeof v === 'number' && v >= 0 && v <= 1)
    )
      throw Error('Specify a normalized color sample.');
    for (const k of ['closed', 'erase', 'reset', 'front', 'alternatives'])
      if (step[k] !== undefined && typeof step[k] !== 'boolean') throw Error(k + ' must be true or false.');
    return step;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { fields, validateStep };
  else Object.assign(window.Peel, { commands: fields, validateStep });
})();
