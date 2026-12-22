# Pocket · optional native offline picker

MobileSAM runs on-device through Core ML without a server, a model download
on first use or a browser runtime. It can supply interactive selection on
macOS 15+ and iOS 18+ without Vision's OS 27 API. It is separate from the
[web packs](../models/README.md).

From the Peelroom directory, before generating the Apple project:

```sh
python3 offline/stage.py
```

This explicit staging step uses curl and Xcode's selected `coremlcompiler`.
It verifies the SHA-256 pins in [stage.py](stage.py) before compiling or
using the sources. The archive is 20.14 MB; bundled resources are about
23 MiB. For an offline build, pass `--cache DIRECTORY` containing the same
inputs as `offline/.scratch.noindex/inputs/` (the archive and `samkit/`
files listed in `PINS`). Neither generated files nor inputs belong in Git.

See the [Apple build instructions](../apple/README.md). In a custom target,
compile `PocketPicker.swift` and `generated/Sources/*.swift` alongside
PeelroomKit with `PEELROOM_POCKET` defined. Copy `generated/Pocket` as a folder
to the app's resource root, including [notices](NOTICES.md) and LICENSE.txt.
No model compilation or executable code loading is needed at runtime.

Pass the full normalized top-left prompt each time. Start with a positive
point or a box. MobileSAM accepts nine signed points, or seven with a box;
longer prompts fail rather than losing hints. One image embedding is reused;
undo and refinement re-decode the complete prompt, not a previous mask.
The opaque grayscale mask has the source aspect at model resolution.
Resample to source dimensions without flipping. Call `reset()` to release
the models and cached embedding. The Apple host may keep only the loaded
models for six seconds between tool visits. It always clears the embedding
when leaving the tool and drops the models on cancellation, a memory
warning or backgrounding. The active document can reuse one encoded preview
of the same layer until its source pixels change or the workspace is hidden.
