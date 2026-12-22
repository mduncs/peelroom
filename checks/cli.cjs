'use strict';
// Exercise the executable, not its internals. Keep results in an isolated
// temp folder for inspection, never alongside a source picture.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const cli = process.env.PEELROOM_CLI || path.resolve(__dirname, '../cli/peelroom');
const base = process.env.PEELROOM_QA_TMP || os.tmpdir();
const cwd = fs.mkdtempSync(path.join(base, 'peelroom-cli-'));
const backend = process.argv[2] || 'chromium';
function call(args, recipe, ok = true) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    input: recipe ? JSON.stringify(recipe) : undefined,
  });
  if (result.error) throw result.error;
  const r = JSON.parse(result.stdout);
  if (args[0] !== 'schema') {
    assert.equal(r.ok, ok, r.error);
    assert.equal(result.status, ok ? 0 : 1);
    if (ok && backend !== 'auto') assert.equal(r.backend, backend);
  }
  return r;
}
const run = (recipe, ok) => call(['run', '-', '--backend', backend], recipe, ok);
const schema = call(['schema', '--json']);
assert.ok(
  schema.steps.segment.includes('points') &&
    schema.steps.mask.includes('space') &&
    schema.pickers.includes('basic')
);
const card = require('../cli/examples/card.json');
const start = run(card);
const art = fs.readFileSync(start.outputs.image);
assert.deepEqual([art.readUInt32BE(16), art.readUInt32BE(20)], [960, 540]);
assert.equal(start.layers.length, 3);
const read = call(['inspect', 'card.peel', '--backend', backend]);
assert.deepEqual(read.layers, start.layers);
assert.equal(read.revision, start.revision);
const out = { kind: 'png', area: 'frame', key: 'art', path: 'v2.png' };
const blocked = run({ outputs: [out, card.outputs[0]] }, false);
assert.match(blocked.error, /exists/);
assert.ok(!fs.existsSync(path.join(cwd, 'v2.png')));
const req = { project: 'card.peel', expectedRevision: start.revision, outputs: [out] };
const stale = run({ ...req, expectedRevision: 0 }, false);
assert.match(stale.error, /revision/i);
assert.ok(!fs.existsSync(path.join(cwd, 'v2.png')));
const bad = run(
  {
    ...req,
    steps: [
      { op: 'title', title: 'Invalid' },
      { op: 'text', id: read.layers[2].id, fonnt: 'Anton' },
    ],
  },
  false
);
assert.equal(bad.step, 1);
assert.ok(!fs.existsSync(path.join(cwd, 'v2.png')));
const edit = run({ ...req, steps: [{ op: 'text', id: read.layers[2].id, text: 'CHANGED' }, { op: 'undo' }] });
assert.deepEqual(fs.readFileSync(edit.outputs.art), art);
const tiny = run({
  picker: 'basic',
  inputs: { card: 'card.png' },
  steps: [
    { op: 'addImage', input: 'card', ref: 'base' },
    {
      op: 'segment',
      id: 'base',
      points: [
        { x: 0.5, y: 0.34, sign: 1 },
        { x: 0.1, y: 0.2, sign: -1 },
      ],
    },
    { op: 'lift', id: 'base', mode: 'copy', dx: 30, dy: 20, front: true, ref: 'star' },
  ],
  outputs: [{ kind: 'png', area: 'selection', key: 'object', path: 'piece.png' }],
});
assert.equal(tiny.methods[0].method, 'Edge grow');
assert.ok(tiny.layers.at(-1).width < 280 && tiny.layers.at(-1).width > 80);
assert.equal(tiny.selection[0], tiny.refs.star);
assert.deepEqual(fs.readFileSync(start.outputs.image), art);
const piece = run(require('../cli/examples/piece.json'));
const file = JSON.parse(fs.readFileSync(piece.outputs.piece));
assert.equal(file.scene.layers.length, 2);
assert.equal(file.undo.length, 0);
assert.equal(Object.keys(file.assets).length, 2);
const used = run(require('../cli/examples/reuse.json'));
assert.equal(used.layers.length, 4);
assert.equal(used.layers.at(-1).text, 'OK!');
assert.equal(used.refs.words, used.layers.at(-1).id);
assert(!piece.selection.includes(used.refs.words));
const rolled = run({ project: 'poster.peel', steps: [{ op: 'undo' }, { op: 'undo' }] });
assert.equal(rolled.layers.length, 2);
assert.equal(JSON.parse(fs.readFileSync(piece.outputs.piece)).scene.layers[1].text, 'BRB!');
console.log(
  '  ' +
    start.backend +
    ' CLI: ' +
    Object.keys(schema.steps).length +
    ' operations in schema, 960×540 round trip; guarded stale/typo/exists, lightweight pick and lift, editable piece transfer'
);
