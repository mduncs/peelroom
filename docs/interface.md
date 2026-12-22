# Peelroom interfaces · version 1

Use one editor per view. For a script editing files, see the [CLI](../cli/README.md). For AppKit, UIKit or SwiftUI see [PeelroomKit](../apple/README.md). No UI scripting is needed.

## Browser component

Serve `web/` on the same origin as the containing page. Import `./peelroom.js` as a module from there. For an offline, built-in-only copy, `node scripts/standalone.cjs` creates a **classic** script `dist/peelroom-element.js` instead. Load one or the other. Give each `<peel-room>` a nonzero width and height. The component creates an isolated frame, not a second set of globals or keyboard listeners on the host.

| Attribute at connection | Meaning |
|---|---|
| `label` | Accessible name of this editor frame. |
| `example` | Show the teaching document if there is no current project. Otherwise the default is blank. |
| `collapse` | Start with the layer list collapsed. |
| `storage="draft-a"` | Persist the document and its library to this local namespace. Use different names per workspace. Omit for in-memory only. |

```js
const view = document.querySelector('peel-room');
const desk = await view.ready;
view.addEventListener('peelroom:change', e => console.log(e.detail.revision));
const id = await desk.edit({op:'caption', text:'Pick me', fontSize:84});
await desk.edit({op:'transform', id, rotation:-8});
const file = desk.project();
const rgbaCanvas = desk.render({area:'selection'});
const piece = desk.selection();
// With a second, ready editor:
const ids = await anotherDesk.insert(piece, {x:400, y:320, width:280});
await anotherDesk.edit({op:'undo'});
await desk.beforeClose();
```

If the host sets a Content Security Policy, allow the editor in `frame-src` and include `blob:` there. WebKit also applies this directive to file downloads from a nested editor. The [two-project page](../web/reuse.html) shows a same-origin setup; [the offline builder](../scripts/standalone.cjs) adds `about:` for inline frames and hashes for the bundled scripts.

The element emits `peelroom:ready` and `peelroom:change`. Await `view.ready` again after disconnect/reconnect. A disconnected temporary workspace is lost. Use `beforeClose()` before removing a persistent editor; it waits for local writes and rejects if editing is unfinished. For an ephemeral editor, retain `project()` yourself. The same live API is available as `window.peelroom` inside the standalone page after the window event `peelroom:ready`.

| Live API | Result |
|---|---|
| `inspect()` | Copy of `revision`, ordered `layers` and `selection`. IDs survive reorder and reopen. |
| `features()` | Promise of active provider names, capabilities and pack status. See Help for the user-facing view. |
| `edit(step, inputs?)` | Apply one operation to the visible document. Resolves to a layer ID when available, otherwise null. Use actual IDs, not recipe refs. |
| `project({history:true})` / `selection()` | Editable object for the document / just selected layers. The latter omits active tools and history, not their underlying image data. |
| `open(project)` / `insert(project, {x,y,width}?)` | Replace the document (false if declined) / add independent, unlocked copies centered at the requested placement, returning all new IDs. Each insert is one undo step. |
| `render({area,scale,background,maxEdge,kind}?)` | New canvas, no handles. `kind:'preview'` tints the current mask. Read or encode it and release the canvas when finished. |
| `menu(id)` / `receive(files)` | UI actions including their dialogs or notifications, not programmatic error handling. For example, `menu('practice')` loads the interactive [sunglasses lesson](../web/lesson.js) with a saved mask. Files are `{name,dataURL}` records. Use `edit` for errors a host must catch. |
| `flush()` / `beforeClose()` | Wait for committed work to persist if storage exists / also check for open or busy edits. |
| `run(request)` | Run an **independent document** through the recipe engine. Does not change the displayed document. Use `open(result.outputs.edit)` to adopt its project explicitly. Serialize analysis within one view. |

**Project data.** `.peel` is a UTF-8 JSON object: `format:"peelroom"`, `version:1`, numeric `revision`, `scene`, `assets` keyed by local IDs, `undo`. The current scene owns its transformable layers, selection, export frame and active mask. Images, masks and cached pre-effect type/shape ink are embedded. Editing a caption replaces its cached ink. A model choice is an actual mask, not a prompt to rerun. Artist edits and masks are preserved independently of the provider. Recent Undo is bounded (up to 80 live edits; up to 20 saved within an extra-data budget). Redo is session-local. This is an editable file, **not redaction**. Metadata and invisible source content may survive. Export PNG or JPEG for a flat image.

## Local hosts and providers

The Apple app loads trusted bundled files over its internal scheme; a main-frame bridge supplies `PeelNative`. `capabilities()` reports picker, foreground and dialog availability. `analyze` accepts upright raster data, a source revision identifier, `kind`, normalized points and optional box. The bridge reuses the same pixels for later taps. A mask is opaque grayscale PNG, white meaning selected. `alternatives:true` allows an array, primary first. `reset()` drops the current request. Native file, Photos, system sheet, copy and save dialogs are interactive only.

The web [analysis provider](../models/README.md) has `status`, `reset`, `segment(image, points, box, opts)`, `foreground(image, opts)`, `repair(image, mask, opts)` and `seam(image, mask, opts)`. Inputs are read-only canvases. Reuse a `sourceId` only for identical pixels. The ML analysis copy is at most 1536 px long; actual model inputs may be smaller. Mask coverage is sampled back onto the original pixel grid for an edit or mask export. A model outage is not an instruction to replace a saved mask.

## Requests without a UI

`index.html?headless=1` starts with only `run` and no active document, recovery or dialogs. The Mac executable with `--peelroom-stdio` accepts one UTF-8 JSON request on stdin to EOF and returns one object. Use `ok`, not only the process exit status. Unlike the CLI file recipe, these **in-memory** requests take:
- `project`: omitted, null, or a parsed .peel object. Optional `expectedRevision` must match.
- `inputs`: alias → raster data URL, or alias → .peel object for `insert`.
- `picker`: `auto`, `basic` (no models), `vision` or `pocket`. The last two require that native picker. A picker preference is not a requirement to use the same model for every operation.
- `steps` and `outputs`: ordered arrays. In-memory outputs have `key` and `kind`, **not a path**. Project outputs are objects; PNG, JPEG, mask and preview outputs are data URLs.

```json
{
  "steps":[
    {"op":"frame","x":0,"y":0,"width":760,"height":400},
    {"op":"caption","ref":"headline","text":"ONE MORE","fontSize":110},
    {"op":"transform","id":"headline","rotation":-8}
  ],
  "outputs":[
    {"key":"edit","kind":"project"},
    {"key":"flat","kind":"png","area":"frame","background":"#426bed"}
  ]
}
```

A successful response has `ok:true`, `revision`, `layers`, `selection`, `frame`, `refs`, `methods` and `outputs`. A failure has `ok:false`, `error` and, for an edit, a zero-based `step`. `methods` records work actually performed, including built-in fallbacks. No entries are expected for just reopening an edit.

### Step vocabulary

Run `peelroom schema --json` for the accepted top-level fields of every operation. Unknown step fields are errors. Use `id`, or `ids` where supported. Many single-layer commands default to the active layer. `ref` names one resulting layer until the end of this recipe; `insert` returns its top layer and selects the whole inserted set. A title, selection or undo has no ID to name.

**Units:** layer `x,y` are **centers** in document pixels. Rotation is clockwise degrees. Frame is top-left `x,y,width,height`. Rectangle and brush **positions** are normalized in the upright original (0,0 top left) even after crop, flip and rotation. A source brush `radius` is in source pixels. Colors are hex or `transparent`. Layer order is back to front, indices start at zero.

| Job | Operations |
|---|---|
| Start | `title {title}`; `frame {x,y,width,height}`. The first photograph sets the initial frame when none was supplied. |
| Bring material | `addImage {input}`; `insert {input,x?,y?,width?}` for a layered piece; `replaceImage {id,input,fit}` where `fit` is cover, contain or stretch. Replacement retains placement and effects but not the previous picture's mask or strokes. |
| Text | `caption` creates; `text` updates. Use `text, font, fontSize, fill, outline, outlineWidth, align, italic, lineSpacing, wrap`. Fonts: Anton, Archivo Black, DM Sans, Caveat, Serif, Mono, Impact. The last three depend on the host. Width on a type edit sets line wrap. |
| Graphics | `shape` creates; `style` changes a shape. `shape`: rect, ellipse, line, arrow, star, polygon, burst, bubble, spark. `fill, stroke, strokeWidth, radius`. `drawing` adds a transparent painting layer. |
| Placement | `select {ids}`; `transform` sets x, y, width, height, rotation, flipX, flipY, opacity (0–1), aspect, locked, visible, name. One dimension alone scales proportionally. `duplicate` accepts dx/dy. `delete` removes unlocked items. |
| Stack | `order` with `to` front/back/forward/backward **or** index. `align {ids,edge}` left/centerX/right/top/centerY/bottom. `merge {ids}` flattens the set; `split {id,minimum}` separates connected alpha islands by minimum pixel area. |
| Source | `crop {id,rect:{x,y,w,h}}`; `effects {id,values}` for brightness, contrast, saturation, hue, blur, grayscale, sepia, grain. `restore` with `what` crop or alpha, or omit to also clear strokes and adjustments. |
| Ink | `stroke {id,points:[{x,y}],radius,color,opacity,erase}`; `clearStrokes`. |
| Automatic selection | `foreground {id}` requests an automatic mask. `alternatives:false` skips extra options. If `maskChoices` is reported, switch to a saved alternative with `chooseMask {id,index}`. No new inference. |
| Prompted selection | `segment {id,points:[{x,y,sign:1}],box?}` with the **full** signed list, +1 include / −1 exclude. Start positive unless using a normalized box. `quality:"accurate"` is an explicit Vision-only comparison. The SlimSAM pack supports boxes with or without corrective points. Without a pack Edge grow uses the box as a hard boundary. `alternatives` requests different masks when available (on by default for boxes); use `chooseMask` as above. |
| Manual masks | `mask` takes exactly one of `input` (grayscale raster), `rect` or `points` (polyline plus `radius`, or `closed:true` lasso), with `mode` replace/add/subtract. `wand` takes a normalized `point` and `tolerance` from 0 to 255. `invertMask`, `feather {radius}`, `offsetMask {pixels}` and `clearMask`. For a coarse edge on one photo try `refineMask {id, radius?}`. It estimates coverage from local foreground and background colors at source resolution (2–32 px search radius, adaptive by default). It is not an inference call. Don't apply it to an already precise alpha or assume it will preserve transparent hair. A signed integer offset of −32…−1 trims the mask and +1…+32 grows it. Units are pixels of the working mask (possibly smaller than the source). These are manual refinements: Undo restores earlier prompt choices. |
| Apply | `lift {mode}` copy / cut / isolate / moveHeal. A movable result accepts `dx,dy,front`. `erase` makes a reversible hole; `repair` writes a separate estimated fill. |
| Join | `seam {id,sources}` uses the painted mask. To span two pictures, first `mask` with `space:"stack"` and `sources:[id1,id2]`, including the owner `id`. Positions are relative to their visible union, not a single photo. Keep the same sources when extending the mask. |
| History | `undo` and `redo` operate on the document in this run. Request project output to carry the result forward. |
