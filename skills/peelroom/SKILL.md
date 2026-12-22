---
name: peelroom
description: Edit local photos and memes with Peelroom recipes, refine cutouts, arrange layers and captions, or inspect and export .peel projects. Use for Peelroom edits and editable .peel deliverables, not image generation.
---

Use the installed `peelroom` command. Use `peelroom schema --json` to see supported operations and exact field names. It edits through the same engine as the app, without driving the UI. Run `peelroom schema` for the recipe format and step vocabulary. Use `peelroom inspect file.peel` for the current revision and layer IDs. A file recipe resolves paths relative to itself; stdin uses the working directory. Use fresh output names.

**Look beyond the frame before changing a project.** Inspect gives IDs, not the contents of a photo. When the brief depends on what is pictured, render a small whole-board preview and look at it. A useful donor may be parked outside the final frame. This read-only recipe writes only the preview:

```sh
peelroom run - <<'JSON'
{"project":"file.peel","outputs":[{"key":"board","kind":"preview","area":"all","maxEdge":900,"path":"board.png"}]}
JSON
```

**Export the right area.** For the finished postcard use `{"key":"image","kind":"png","area":"frame","path":"postcard.png"}`. The frame leaves out donor photos parked next to it. Use `area:"all"` for the entire board, or `area:"selection"` for just the selected layers. Pair it with `{"key":"edit","kind":"project","path":"postcard.peel"}` for a separate editable file.

For a caption change, inspect the existing project. Supply `project` and its `expectedRevision`, then send a step like `{"op":"text","id":"<caption ID>","text":"ON BREAK","fontSize":224}` using the actual ID and a fitting size. This keeps its styling and the other layers. Review the full frame for clipping. It doesn't require another pick.

**Select a subject.** Inspect the upright original first. Use normalized **source** points (top left 0,0; bottom right 1,1), not positions in the composition. Replace these sample points with a positive click inside the subject and negatives on unwanted neighbors:

```sh
peelroom run - <<'JSON'
{
  "inputs": {"photo":"photo.jpg"},
  "steps": [
    {"op":"addImage","input":"photo","ref":"subject"},
    {"op":"segment","id":"subject","points":[{"x":0.5,"y":0.4,"sign":1},{"x":0.1,"y":0.3,"sign":-1}]}
  ],
  "outputs": [
    {"key":"edit","kind":"project","path":"draft.peel"},
    {"key":"look","kind":"preview","maxEdge":1000,"path":"draft.png"},
    {"key":"coverage","kind":"mask","id":"subject","path":"mask.png"}
  ]
}
JSON
```

Inspect the tinted preview and white-on-black mask. The draft keeps the active mask. For a correction, load the draft as `project`, set `expectedRevision` from stdout, and use the **actual ID** from `refs.subject` (aliases last one run). Resubmit the **full** signed point list for `segment`, or use `mask` in `add`/`subtract` mode with a source-pixel brush radius for local fixes. Save a fresh draft and preview to check the result. Check `methods` for the picker actually used. Apple Vision, MobileSAM and a browser with SlimSAM process signed points and boxes. For clutter, try `segment` with `box:{x,y,w,h}` tight around the object, then keep the box when adding points. A model box guides, not clips. Edge grow uses a hard box. `picker:"basic"` skips every model. `quality:"accurate"` on a Vision segment is another edit to compare, not a guaranteed improvement. For `foreground` or `segment` with `maskChoices`, `chooseMask` accepts a zero-based `index` and uses the stored coverage. `wand` is useful for flat color.

For a coarse outline against a contrasting background, compare a copy after `refineMask` at the original pixel scale. It uses local color, not another model. Skip this for already clean edges. For a narrow halo, inspect a copy after `offsetMask` with `pixels:-2` (use a positive integer to expand). It acts on the working mask, not the photo. Compare on a contrasting background; trimming can lose wisps. If point segmentation is unavailable, use `foreground` for the whole subject if suitable, or a manual mask; don't substitute a guessed cutout.

Once satisfied, continue from the last verified draft. Replace the illustrative revision and layer ID below:

```json
{
  "project":"draft.peel", "expectedRevision":2,
  "steps":[{"op":"lift","id":"actual-layer-id","mode":"isolate"}],
  "outputs":[
    {"key":"edit","kind":"project","path":"cutout.peel"},
    {"key":"image","kind":"png","path":"cutout.png"}
  ]
}
```

Use `lift` mode `copy` for a movable duplicate or `cut` for a reversible hole. Pass `dx`, `dy`, and `front:true` to place a lifted piece immediately. `moveHeal` additionally covers the donor region with a separate estimated patch; only do this when a fill is intended. For a painted seam between adjacent layers, set `space:"stack"` and `sources` on the mask, with positions normalized to their union, then `seam`. Layer positions are **centers** in world pixels; frame coordinates are top left. For a transparent sticker without the original backdrop, isolate the subject or export only the selected cutout. Inspect the final image for clipped type, unintended background or edge defects. Return the requested export and editable project paths. If a recipe fails, `step` is zero-based; on a revision mismatch inspect again before applying changes.

**Reuse rather than flatten.** For a layout, load its project and `replaceImage` with `fit:"cover"` or `"contain"`; `text` changes only the caption. For a reusable piece, `select` just its IDs and request a `project` output with `area:"selection"`. In another recipe, pass that .peel as `inputs.badge` and use `{"op":"insert","input":"badge","x":400,"y":300,"width":260}`. Read the returned selection: IDs are new and edits there cannot change the donor. Treat a project as source material, **not** redaction. Hidden or original pixels and history may remain. For a visible-only result, use PNG or JPEG.
