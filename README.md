# Peelroom

**Take a piece of one picture and put it in another.** Add type, fix the join, save the layers and send a PNG. A local editor for stickers, photo jokes and quick composites. It runs as a web page, a Mac or iPhone app, a component in another app, or a command in a script. The tools share a document and an editing engine.

## Try it

With Node.js 20+ at the root of this tree:

```sh
node scripts/serve.cjs
```

Open [Peelroom](http://127.0.0.1:4789/). The editor listens only on this computer. No npm install, sign-in, paid API or model required. The first example has seven real layers. Try moving the cat or double-clicking the words. Adding a photo replaces the untouched example.

**[Try a lift](http://127.0.0.1:4789/lesson.html)**: drag the tinted sunglasses from the cat to the sun, then undo. The example uses a saved selection so you can try the gesture without installing a model. In the editor, click the project title → **Try a lift**. On Mac it’s also in Help.

For an offline copy, run `node scripts/standalone.cjs`. Open `dist/Peelroom.html` or `dist/Try a lift.html` directly. **`dist/Two projects.html`** shows two independent copies exchanging editable pieces. `dist/peelroom-element.js` embeds the editor in another page. These files include the built-ins, fonts, example and notices, not the optional neural packs. Save a project to disk: browser storage on a file URL is not portable.

| Other ways in | What to use |
|---|---|
| Mac or iPhone | [Build the Apple host](apple/README.md) with Xcode 27 and XcodeGen. macOS 15+ and iOS 18+. The generic iOS target is a build, not a provisioned install. |
| Point-based photo cutouts and repair in a browser | [Stage SlimSAM and MI-GAN](models/README.md), then serve `web/`. Models run locally on demand, never in the standalone HTML. |
| Offline point picker on older Apple systems | [Optional precompiled MobileSAM](offline/README.md). Apple Vision also offers automatic foreground, plus point and box selection on OS 27 when the system model is available. |
| Scripts and agents | [Command and examples](cli/README.md) · [Peelroom skill](skills/peelroom/SKILL.md) · [Interfaces](docs/interface.md). Use an installed Mac app or a local Chrome/Chromium. |

## Make a picture

1. Choose **Add photo** and select two images together. An empty workspace uses the first as the export frame; the other sits beside or below it. A later single addition goes on top. Paste or drop is fine too.
2. Select the donor. **Pick** (`S`) → tap the part to keep. Tap `+` to include more, `−` to reject a neighbor. Try a box, the color wand or a lasso. A box can suggest several cutouts; tap a thumbnail to compare. Paint the last few pixels in or out. Use the eye to check white, dark and mask-only views. If you see a staircase along the outline, try **… → Fit edge to photo**. Undo to compare. For a sliver of old background try **Trim edge**. Grow edge and Soften edges are there too.
3. With `+` or the selection pointer active, **drag inside the tint** onto the destination. That's a copy. Or press **Use selection** to cut a reversible hole, isolate in place, erase, or move the piece and heal behind it. **Cutout** (`B`) is a different job: suggest the main foreground without a point. If several thumbnails appear, choose one before refining.
4. Drag the handles to resize and turn. Use **Text** (`T`) for a caption. Lock the background before dragging an empty-space marquee. Two fingers navigate, even in Draw. Hold a tool for help; `?` shows the actual local methods. `0` fits all, `1` the selection. Navigation does not consume Undo.
5. **Save** keeps a layered `.peel` project. **Export** writes pixels: All, Frame or Selected; PNG with transparency or a background, or JPEG. The layer menu can set a new export frame or save just the selected layers as an editable piece.

**Erase** reveals the layer below. **Repair** estimates a fill only inside a painted region. **Seam** blends a narrow painted join between aligned pictures without flattening them. Both make patches; use the eye in Layers to compare and Undo to return to the mask. A changed source marks its patch for review. Predictions can miss, and a fill cannot recover hidden truth. Use the brush, Undo, or another picker. Choose **Canvas settings → Lightweight** to skip all models.

**Library** stores projects, reusable layouts, cutouts and stars on this device. Import a set of transparent PNGs, split disconnected stickers by transparency, or save several layers together. Replace a photo in a layout without rebuilding its placement. This is a local library, not an online search service.

## Use the editor in another app

Serve `web/` on the host page’s origin. This is the essence of the [live two-editor example](http://127.0.0.1:4789/reuse.html):

```html
<peel-room id="source" example style="display:block;height:640px"></peel-room>
<peel-room id="poster" style="display:block;height:640px"></peel-room>
<button id="copyPiece">Copy selected layers</button>
<script type="module">
  import './web/peelroom.js';
  const source = await document.querySelector('#source').ready;
  const poster = await document.querySelector('#poster').ready;
  document.querySelector('#copyPiece').onclick = async () => {
    if (source.inspect().selection.length) {
      await poster.insert(source.selection(), { x: 350, y: 300, width: 420 });
    }
  };
</script>
```

An element is temporary unless you set a distinct `storage` name. In Swift, retain a `PeelroomEditor` and present `PeelroomCanvas(editor)`. In a recipe use `kind: "project", area: "selection"` and `op: "insert"`. In each case the destination gets fresh IDs and its own undo history. Changes don't flow back.

## Local data and distribution

- A project **can contain originals, image metadata, hidden pixels and recent undo steps**. A layer with a reversible mask is not a redacted picture. Share a flat export for just the visible result. Keep a file as a backup; storage quotas or clearing browser data can remove autosaves.
- The base editor loads no remote code. Optional pack installers fetch pinned public files; Apple can download system model assets. On supported Apple hosts, Image Playground is an **explicit system sheet** for generating or remixing a layer. System and file-provider services have their own settings. Ordinary edits don't invoke them.
- For static hosting, [build a reviewed snapshot](docs/distribution.md) and deploy only the extracted **Peelroom-web.zip** to one trusted origin, preserving its notices and paths. Never deploy the working `web/` directory: it may contain privately staged models. Use HTTPS for clipboard and sharing. Keep scripts and workers same-origin. The packaging script doesn't publish.
- [MIT](LICENSE) for the editor. [Notices](NOTICES.md) cover fonts, generated demo artwork and separately licensed optional parts.

[Component, commands and file format](docs/interface.md) · [Build checks](checks/README.md)
