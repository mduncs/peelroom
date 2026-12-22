// Loaded only inside the dedicated classic worker, after a local pack is detected.
(() => {
  'use strict';
  importScripts('runtime/ort.wasm.min.js');
  const ort = self.ort;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = new URL('runtime/', self.location.href).href;
  const sessions = new Map();
  async function session(name) {
    if (!sessions.has(name)) {
      const response = await fetch('weights/' + name + '.onnx', { redirect: 'error' });
      if (!response.ok) throw new Error('Local model file missing');
      const model = await ort.InferenceSession.create(await response.arrayBuffer(), {
        executionProviders: ['wasm'],
        enableMemPattern: false,
        enableCpuMemArena: false,
      });
      sessions.set(name, model);
    }
    return sessions.get(name);
  }

  function dispose(outputs) {
    if (outputs) for (const tensor of Object.values(outputs)) tensor.dispose();
  }

  // Convert the long-edge resize to ImageNet CHW, padding bottom/right with
  // normalized zeros. Transparent areas are neutral, not black object hints.
  async function encode({ pixels, w, h }) {
    const encoder = await session('vision_encoder_sliced');
    const input = new Float32Array(3 * 1024 * 1024);
    const mean = [0.485, 0.456, 0.406],
      std = [0.229, 0.224, 0.225];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x);
        for (let c = 0; c < 3; c++) {
          input[(c * 1024 + y) * 1024 + x] =
            ((pixels[i + c] / 255 - mean[c]) * (pixels[i + 3] / 255)) / std[c];
        }
      }
    }
    return encoder.run({ pixel_values: new ort.Tensor('float32', input, [1, 3, 1024, 1024]) });
  }

  // Interpolate logits, not binary pixels. Only read the unpadded viewport.
  function matte(logits, offset, w, h) {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const fy = Math.max(0, (y + 0.5) / 4 - 0.5),
        top = Math.floor(fy);
      const dy = fy - top,
        bottom = Math.min(top + 1, 255);
      for (let x = 0; x < w; x++) {
        const fx = Math.max(0, (x + 0.5) / 4 - 0.5),
          left = Math.floor(fx);
        const dx = fx - left,
          right = Math.min(left + 1, 255);
        const a = offset + top * 256,
          b = offset + bottom * 256;
        const value =
          (1 - dy) * ((1 - dx) * logits[a + left] + dx * logits[a + right]) +
          dy * ((1 - dx) * logits[b + left] + dx * logits[b + right]);
        const i = 4 * (y * w + x);
        out[i] = out[i + 1] = out[i + 2] = 255 * (0.5 + value);
        out[i + 3] = 255;
      }
    }
    return out;
  }

  let embedding;
  async function decode({ w, h }, points) {
    const decoder = await session('prompt_box_decoder');
    const coords = new Float32Array(points.flatMap((p) => [p.x * w, p.y * h]));
    const labels = new BigInt64Array(
      points.map((p) => (p.corner ? BigInt(p.corner) : p.sign === 1 ? 1n : 0n))
    );
    const n = points.length;
    return decoder.run({
      ...embedding,
      input_points: new ort.Tensor('float32', coords, [1, 1, n, 2]),
      input_labels: new ort.Tensor('int64', labels, [1, 1, n]),
    });
  }

  // Explore nine prompts on a *single* embedding. Rank the actual proposals,
  // not rectangles or a hard-coded center click. An object touching the frame
  // can still win; filling all four borders is strong evidence of background.
  function score(logits, offset, w, h, confidence) {
    if (!Number.isFinite(confidence) || confidence < 0.48) return null;
    const cols = Math.max(1, Math.round(w / 4)),
      rows = Math.max(1, Math.round(h / 4));
    let inside = 0,
      firm = 0,
      possible = 0,
      edge = 0,
      touching = 0,
      middle = 0,
      covers = 0;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const a = (x + 0.5) / cols,
          b = (y + 0.5) / rows;
        const v = logits[offset + y * 256 + x];
        if (v > 1) firm++;
        if (v > -1) possible++;
        if (v > 0) inside++;
        if (Math.min(a, b, 1 - a, 1 - b) < 0.018) {
          edge++;
          if (v > 0) touching++;
        }
        if ((a - 0.5) ** 2 + (b - 0.5) ** 2 <= 0.18 ** 2) {
          middle++;
          if (v > 0) covers++;
        }
      }
    const size = inside / (rows * cols);
    if (size < 0.01 || size > 0.92) return null;
    return (
      0.55 * Math.min(1, confidence) +
      (0.25 * firm) / Math.max(1, possible) +
      (0.18 * covers) / Math.max(1, middle) +
      0.08 * Math.min(1, size / 0.18) -
      (0.65 * touching) / Math.max(1, edge)
    );
  }
  function nearDuplicate(a, b, w, h, threshold = 0.76) {
    let either = 0,
      both = 0;
    for (let y = 0; y < h / 4; y += 2)
      for (let x = 0; x < w / 4; x += 2) {
        const i = 256 * y + x;
        if (a[i] > 0 || b[i] > 0) either++;
        if (a[i] > 0 && b[i] > 0) both++;
      }
    return both >= threshold * either;
  }
  async function foreground(job, progress) {
    const { w, h } = job;
    const candidates = [];
    const grid = [
      [0.5, 0.5],
      [0.25, 0.5],
      [0.75, 0.5],
      [0.5, 0.25],
      [0.5, 0.75],
      [0.25, 0.25],
      [0.25, 0.75],
      [0.75, 0.25],
      [0.75, 0.75],
    ];
    for (const [i, [x, y]] of grid.entries()) {
      progress('Looking for subjects · ' + (i + 1) + '/' + grid.length);
      const out = await decode(job, [{ x, y, sign: 1 }]);
      try {
        const raw = out.pred_masks.data;
        for (const [k, confidence] of out.iou_scores.data.entries()) {
          const offset = k * 65536;
          const rank = score(raw, offset, w, h, confidence);
          if (rank !== null) candidates.push({ rank, logits: raw.slice(offset, offset + 65536) });
        }
      } finally {
        dispose(out);
      }
    }
    const choices = [];
    for (const entry of candidates.sort((a, b) => b.rank - a.rank)) {
      if (choices.some((other) => nearDuplicate(entry.logits, other, w, h))) continue;
      choices.push(entry.logits);
      if (!job.alternatives || choices.length === 3) break;
    }
    if (!choices.length) throw Error('No distinct subject found. Try picking a point inside it.');
    return choices.map((logits) => matte(logits, 0, w, h));
  }
  async function segment(job, progress) {
    const { w, h, points } = job;
    if (job.pixels) {
      progress('Encoding locally · SlimSAM');
      dispose(embedding);
      embedding = await encode(job);
    }
    if (job.kind === 'foreground') return foreground(job, progress);
    progress('Refining selection · SlimSAM');
    const hints = points.map(({ x, y, sign }) => ({ x, y, sign }));
    if (job.box) {
      const { x, y, w, h } = job.box;
      hints.push({ x, y, corner: 2 }, { x: x + w, y: y + h, corner: 3 });
    }
    const outputs = await decode(job, hints);
    try {
      const scores = outputs.iou_scores.data;
      const ordered = Array.from(scores.keys()).sort((a, b) => scores[b] - scores[a]);
      const choices = [];
      for (const k of ordered) {
        const logits = outputs.pred_masks.data.subarray(k * 65536, (k + 1) * 65536);
        if (choices.some((a) => nearDuplicate(a, logits, w, h, 0.9))) continue;
        choices.push(logits);
        if (!job.alternatives) break;
      }
      return choices.map((logits) => matte(logits, 0, w, h));
    } finally {
      dispose(outputs);
    }
  }

  async function repair({ w, h, pixels, mask }, progress) {
    progress('Filling locally · MI-GAN');
    const model = await session('migan_pipeline_v2');
    const n = w * h,
      rgb = new Uint8Array(n * 3),
      known = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      known[i] = mask[i] ? 0 : 255;
      for (let c = 0; c < 3; c++) rgb[c * n + i] = pixels[4 * i + c];
    }
    const outputs = await model.run({
      image: new ort.Tensor('uint8', rgb, [1, 3, h, w]),
      mask: new ort.Tensor('uint8', known, [1, 1, h, w]),
    });
    try {
      const out = outputs[model.outputNames[0]];
      if (out.type !== 'uint8' || out.dims.join() !== [1, 3, h, w].join())
        throw new Error('Unexpected MI-GAN output');
      const data = out.data;
      // The pipeline also touches pixels outside the hole. Never use them.
      for (let i = 0; i < n; i++)
        if (mask[i]) {
          for (let c = 0; c < 3; c++) pixels[4 * i + c] = data[c * n + i];
          pixels[4 * i + 3] = 255;
        }
      return pixels;
    } finally {
      dispose(outputs);
    }
  }

  self.predict = (job, progress) => (job.kind === 'repair' ? repair(job, progress) : segment(job, progress));
})();
