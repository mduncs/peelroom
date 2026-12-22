# Local recipes

Run the actual Peelroom editor without a window. Requires Node.js 20+ and **one** backend. Keep the checkout intact. From `peelroom/`:

- **Mac:** install `Peelroom.app` in `/Applications` or `~/Applications`, or set `PEELROOM_APP` to an absolute bundle or executable path. No npm install needed. The app runs its bundled version of the editor.
- **Chromium:** install Chrome or Chromium, then run `npm ci --prefix cli` once (Playwright Core only, no browser download). If not detected, set `PEELROOM_CHROME` to its executable. Each run uses a fresh headless profile, serving only bundled `web/` assets via offline request interception. No listening port, account or remote rendering. Optional local models are installed separately.

`auto` prefers the Mac app; pass `--backend native` or `--backend chromium` to select one explicitly. A failed edit never silently retries on another backend.

Use `./cli/peelroom` directly, or link the command and optional Codex skill on macOS/Linux. Use vacant link names, put `~/.local/bin` on PATH and start a new Codex session after linking:

```sh
mkdir -p "$HOME/.local/bin" "${CODEX_HOME:-$HOME/.codex}/skills"
ln -s "$PWD/cli/peelroom" "$HOME/.local/bin/peelroom"
ln -s "$PWD/skills/peelroom" "${CODEX_HOME:-$HOME/.codex}/skills/peelroom"
```

Use `peelroom web` to start the browser editor from anywhere, including any staged web packs. It prints a loopback URL and stops with Ctrl-C. Pass an optional port (use 0 to select one available port).

Try a card made entirely of editable layers, no images or models:

```sh
peelroom run - < cli/examples/card.json
peelroom inspect card.peel
peelroom schema
```

On Windows use `node cli/peelroom run recipe.json` with `PEELROOM_CHROME` set. For a cutout, copy [mask.json](examples/mask.json) beside a local `portrait.jpg`. Adjust the points, then run `peelroom run path/to/mask.json`. See [the skill](../skills/peelroom/SKILL.md) for the refinement loop.

Try moving only editable pieces between documents. In a fresh output directory, pass the examples on stdin with their actual paths:

```sh
peelroom run - < cli/examples/piece.json
peelroom inspect badge.peel
peelroom run - < cli/examples/reuse.json
```

The first job writes a starburst and caption to `badge.peel`, leaving out the purple background and document history. The second inserts those two layers, retitles the copy and exports `poster.png` and `poster.peel`. The badge stays unchanged. Run the examples from the repository root or adjust the paths after `<` for another working directory.

## Recipe format

`peelroom run recipe.json` resolves all paths beside the recipe. `peelroom run -` reads JSON on stdin, resolving paths from the working directory. Run trusted recipes: *their paths choose local files to read and create*. Use new output names in existing directories on filesystems supporting hard links. All outputs are staged before publication; an existing file (even a dangling symlink) is never replaced.

- `project`: optional path to a saved .peel file; omit or use null to start fresh. `expectedRevision`: optional integer to reject stale edits.
- `inputs`: aliases mapped to local raster paths or a .peel file for `insert`. Prefer PNG or JPEG; other formats depend on decoder support. No URLs or SVG.
- `picker`: optional `auto`, `basic` (skip all models), `vision` or `pocket`. The last two require a native picker. Read the `methods` result for the actual provider used per operation.
- `steps`: ordered editor operations. Use a `ref` to name a new layer within a recipe; in later runs use its returned ID instead.
- `outputs`: list of objects with unique `key`, `path` and `kind`. Use `project` for the editable document (add `area: "selection"` for only selected layers without history); `preview` for a PNG with active mask tint (optional `maxEdge`); `mask` with `id` for a white-on-black selection; or `png` / `jpeg` for the finished art (optional `area`: `all`, `selection` or `frame`; `scale`; `background` hex). No implicit saves.

Example, using an existing image:

```json
{
  "inputs": { "picture": "photo.png" },
  "steps": [
    { "op": "addImage", "input": "picture", "ref": "base" },
    { "op": "mask", "id": "base", "rect": { "x": 0.2, "y": 0.1, "w": 0.6, "h": 0.8 }, "mode": "replace" },
    { "op": "lift", "id": "base", "mode": "isolate" }
  ],
  "outputs": [
    { "key": "edit", "kind": "project", "path": "crop.peel" },
    { "key": "art", "kind": "png", "path": "crop.png" }
  ]
}
```

`run` and `inspect` print a single JSON object to stdout. Success includes `ok:true`, backend, revision, layers, selection, refs and output key → absolute path. Failure exits nonzero with `ok:false`, `error` and, for a step error, a zero-based `step`. Use `peelroom schema` for the step vocabulary or `peelroom schema --json` for field names. All editable projects can contain original images, even when cropped, partly erased, or masked. Share the flat export to omit those sources.
