# Local analysis

The base editor has no runtime dependency or model download. Load
`providers/tools.js` as a classic deferred script. It also serves as its own
worker entry point. A worker-blocked host or a page opened directly via
`file:` can still use the built-ins, synchronously on the page thread.

| Operation | Built-in | Optional local model |
|---|---|---|
| Segment | Edge grow: competing signed point and perimeter seeds, with an optional hard box | SlimSAM-77: signed points, a prompt rectangle, or both. |
| Foreground | Border contrast: separate regions by the edges between them and the frame | The same SlimSAM pack: nine prompts, one image encoding, up to three different suggestions |
| Repair | Patch repair: borrow color and detail along short crossings of the painted hole | MI-GAN v2, for crops at least 32×32 with opaque surrounding pixels |
| Seam | Seam blend: fit color ramps across the join and preserve detail along it; fill gaps from adjacent banks | None |

The built-in selectors work best on graphics and distinct silhouettes, not
semantic photo segmentation. A subject touching the border can disappear.
Use signed points or paint corrections. Repairs are estimates, not restoration
of hidden pixels; a broad hole, misaligned join or repeating pattern may
require manual work. The tools fail on empty masks or missing donor pixels,
rather than erasing the selection. The original image and mask are read-only.

## Install either or both packs

From the editor root, with Python 3.11 or newer:

```sh
# Both packs. Only a fresh conversion of the segment pack needs Python ONNX.
uv run --no-project --python 3.12 --with onnx==1.23.2 models/install.py segment repair
# Or just the repair pack, with standard Python alone:
python3 models/install.py repair
```

A Python environment with `onnx==1.23.2` works in place of `uv run`.
Omit the unwanted pack name. Installer requests only public asset URLs,
never artwork. It verifies SHA-256s, rewrites the pinned SlimSAM encoder's
global attention in query groups, and extends its point-only decoder with
the two learned box-corner embeddings from the matching checkpoint. The
converter checks all four prompt rows (4 KiB range request) and verifies
the original positive and negative embeddings match byte for byte. It checks
both resulting graphs and hashes and publishes the versioned local manifest
last. Restage older packs to get format 2. **Do not use the stock encoder
under the sliced name.** It constructs substantially larger attention buffers.
Payloads: ~12.4 MB WASM runtime shared between the packs, ~13.9 MB segment,
~28.1 MB repair, plus notices. See [provenance](NOTICES.md) and the pinned
inputs and checksums in [install.py](install.py).

Serve the whole `web/` directory on a local origin or bundle it in a host
**after** installing. Keep the generated `web/providers/runtime/` (including
notices) and `web/providers/weights/` together. Both are ignored by Git.
For another offline install point the installer at these two directories:

```sh
python3 models/install.py segment repair --runtime /local/runtime \
  --notices /local/runtime --models /local/weights
```

No downloads or Python ONNX are needed for that copy. The runtime directory
can also be the upstream onnxruntime-web 1.24.3 `dist/` with notices supplied
separately. Move the two generated directories out of the site and reload to
return to built-ins. Projects don't embed models.

Serve JS and MJS as JavaScript, WASM as `application/wasm`, JSON as JSON, and
ONNX as binary. Allow same-origin scripts, workers and fetch, and
`'wasm-unsafe-eval'` in script-src for packs. No CDN, cross-origin isolation,
WebGPU, accounts or API keys at run time. The optional
`providers/weights/installed.json` may return 404 when no packs are installed.
Only the selected pack loads, on demand, single-threaded inside a worker.

## Integration notes

See [the interface](../docs/interface.md). `await PeelTools.status()` reports
the four operation booleans, `box`, `methods` (display names by operation),
`packs.segment`, `packs.foreground` (uses the same segment files) and `packs.repair` (installed and not failed in this session),
and `caps`. Discovery checks the installer manifest; model execution is lazy.
On load/inference failure the tool reports the switch through `onProgress`,
disables that pack until reset and tries its built-in. Set `opts.builtin = true`
to skip model work. `PeelTools.reset()` cancels queued and active jobs, frees
the worker and refreshes discovery on next use. Pass a stable, unique
`sourceId` per source pixel version to reuse the latest embedding. Omitting
the ID disables reuse. Pass all positive and negative points each time.

* Automatic foreground uses grid prompts and ranks the model's proposals by confidence, stability near the threshold, coverage and edge contact. It is a suggestion, not object recognition. Small or off-center subjects may be missed; give Pick a point instead. Pass `onAlternatives: canvases => …` to receive distinct additional masks without another model call. The editor keeps these as editable choices even on hosts without the pack.
* A SlimSAM box is a **hint**. It does not clip a subject at the rectangle.
  Include the box again with any follow-up points. Use `onAlternatives` as
  above for distinct proposals from the same prediction. The model orders
  the options; none of them is guaranteed to be the intended subject.
* 128 points maximum; masks returned at source size, analysis edge ≤1024.
  One cached source and one active method. Switching methods, cancelling an
  active operation, reset or 45 s idle terminates the worker.
* Repair and seam group nearby strokes on a 32-pixel grid. Each region gets
  at least 64 pixels of padding or half the longer span where available,
  then a 1024-pixel working-edge cap. Thin masks use max pooling. The final
  write respects **only** the original, unscaled red-channel coverage, even
  when the model changes neighboring pixels. The compositor uses 32-row
  strips, but the output canvas itself is full-size.
* WASM inference can still require hundreds of MiB beyond the source and
  output. For constrained devices use built-ins, or a host's native provider.
  This is not a guarantee of phone memory capacity.

For an optional offline smoke check, with Chrome installed and
`playwright-core` on Node's module path, run `node models/check.cjs`.
Add `--packs` after installing both packs to require real inference, including
one cached prompt update. The test uses a synthetic image, an isolated
headless profile and intercepted local routes; it starts no server.
