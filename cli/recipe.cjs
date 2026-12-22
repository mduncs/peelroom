'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function check(ok, message) {
  if (!ok) throw Error(message);
}

function object(value, name, allowed) {
  check(value && typeof value === 'object' && !Array.isArray(value), name + ' must be an object');
  if (allowed) {
    for (const key of Object.keys(value)) check(allowed.includes(key), 'Unknown ' + name + ' field: ' + key);
  }
  return value;
}

function label(value, name) {
  check(
    typeof value === 'string' &&
      value.trim() &&
      !Object.hasOwn(Object.prototype, value) &&
      value !== 'prototype',
    'Invalid ' + name
  );
  return value;
}

function local(base, value, name) {
  check(
    typeof value === 'string' &&
      value.trim() &&
      !value.includes('\0') &&
      !/^(?:[a-z][a-z0-9+.-]*:\/\/|data:|file:|\\\\|\/\/)/i.test(value),
    name + ' must be a local path'
  );
  return path.resolve(base, value);
}

function read(file) {
  if (file !== 0) check(fs.statSync(file).isFile(), 'Expected a regular file: ' + file);
  return fs.readFileSync(file);
}

function json(file, name) {
  const source = read(file)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw Error('Invalid JSON in ' + name);
  }
  return object(parsed, name);
}

// Never give the editor arbitrary image/* content based on the filename.
function format(data) {
  const header = data.toString('latin1', 0, 16);
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (header.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (/^GIF8[79]a/.test(header)) return 'gif';
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'webp';
  if (header.startsWith('BM')) return 'bmp';
  if (header.slice(4, 8) === 'ftyp') {
    const brand = header.slice(8, 12);
    if (['avif', 'avis'].includes(brand)) return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return 'heic';
    if (['mif1', 'msf1'].includes(brand)) return 'heif';
  }
}

function prepare(action, file) {
  const stdin = action === 'run' && file === '-';
  const source = stdin ? 0 : local(process.cwd(), file, action);
  const base = stdin ? process.cwd() : path.dirname(source);
  const recipe = action === 'inspect' ? { project: source } : json(source, 'recipe');
  object(recipe, 'recipe', ['project', 'expectedRevision', 'inputs', 'steps', 'outputs', 'picker']);
  const { project = null, expectedRevision, inputs = {}, steps = [], outputs = [] } = recipe;
  check(
    expectedRevision === undefined || (Number.isSafeInteger(expectedRevision) && expectedRevision >= 0),
    'expectedRevision must be a nonnegative integer'
  );
  object(inputs, 'inputs');
  check(Array.isArray(steps) && Array.isArray(outputs), 'steps and outputs must be arrays');
  for (const [step, item] of steps.entries()) {
    try {
      label(object(item, 'step').op, 'step op');
    } catch (error) {
      throw Object.assign(error, { step });
    }
  }

  const targets = new Map();
  const destinations = new Set();
  const specs = outputs.map((output) => {
    object(output, 'output', ['key', 'kind', 'path', 'id', 'area', 'scale', 'background', 'maxEdge']);
    const { key, kind, path: filename, ...options } = output;
    label(key, 'output key');
    check(!targets.has(key), 'Duplicate output key: ' + key);
    check(['project', 'png', 'jpeg', 'preview', 'mask'].includes(kind), 'Unknown output kind for ' + key);
    if (kind === 'mask') label(options.id, 'mask id');
    if (options.area !== undefined)
      check(['all', 'frame', 'selection'].includes(options.area), 'Invalid area for ' + key);
    for (const size of ['scale', 'maxEdge']) {
      if (options[size] !== undefined)
        check(Number.isFinite(options[size]) && options[size] > 0, 'Invalid ' + size + ' for ' + key);
    }
    const target = local(base, filename, 'Output ' + key);
    const dest = path.join(fs.realpathSync(path.dirname(target)), path.basename(target));
    check(!destinations.has(dest), 'Duplicate output path: ' + dest);
    check(!fs.lstatSync(dest, { throwIfNoEntry: false }), 'Output already exists: ' + dest);
    destinations.add(dest);
    targets.set(key, { kind, dest });
    return { key, kind, ...options };
  });

  const images = Object.fromEntries(
    Object.entries(inputs).map(([key, filename]) => {
      label(key, 'input alias');
      const src = local(base, filename, 'Input ' + key);
      if (path.extname(src).toLowerCase() === '.peel') {
        const piece = json(src, 'input ' + key);
        check(piece.format === 'peelroom' && piece.version === 1, 'Expected a .peel project for ' + key);
        return [key, piece];
      }
      const data = read(src);
      const type = format(data);
      check(type, 'Expected a raster image for input ' + key);
      return [key, 'data:image/' + type + ';base64,' + data.toString('base64')];
    })
  );
  const loaded = project === null ? null : json(local(base, project, 'Project'), 'project');
  const request = { project: loaded, inputs: images, steps, outputs: specs };
  if (recipe.picker !== undefined) {
    check(['auto', 'basic', 'vision', 'pocket'].includes(recipe.picker), 'Unsupported picker');
    request.picker = recipe.picker;
  }
  if (expectedRevision !== undefined) request.expectedRevision = expectedRevision;
  return { request, targets };
}

function decode(kind, value, key) {
  if (kind === 'project') return JSON.stringify(object(value, 'project output ' + key));
  const type = kind === 'jpeg' ? 'jpeg' : 'png';
  const prefix = 'data:image/' + type + ';base64,';
  check(typeof value === 'string' && value.startsWith(prefix), 'Expected ' + type + ' output: ' + key);
  const data = Buffer.from(value.slice(prefix.length), 'base64');
  check(format(data) === type, 'Bad image output: ' + key);
  return data;
}

// Stage alongside each destination. Hard links publish complete files with
// exclusive names even if another process created a destination meanwhile.
function save(targets, outputs) {
  const staged = [];
  const published = [];
  try {
    for (const [key, { dest, kind }] of targets) {
      const bytes = decode(kind, outputs[key], key);
      const temp = path.join(path.dirname(dest), '.peelroom-' + randomUUID());
      const fd = fs.openSync(temp, 'wx', 0o600);
      staged.push({ temp, dest });
      try {
        fs.writeFileSync(fd, bytes);
      } finally {
        fs.closeSync(fd);
      }
    }
    for (const item of staged) {
      fs.linkSync(item.temp, item.dest);
      published.push(item);
    }
  } catch (error) {
    for (const { temp, dest } of published) {
      const current = fs.lstatSync(dest, { throwIfNoEntry: false });
      if (current?.ino === fs.statSync(temp).ino) fs.unlinkSync(dest);
    }
    throw error;
  } finally {
    for (const { temp } of staged) fs.unlinkSync(temp);
  }
  return Object.fromEntries([...targets].map(([key, { dest }]) => [key, dest]));
}

module.exports = { prepare, save };
