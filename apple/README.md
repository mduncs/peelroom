# Peelroom for Mac and iPhone

The native hosts use the local editor in [../web](../web) without a server. They add project and image file associations, system file pickers, pasteboard, Photos and sharing on iPhone, Mac menus and automation, and on-device Vision masks. The host is also a Swift library, independent of the example apps.

## Build

Use Xcode 27 or newer, with its command-line tools selected, and [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`). The minimum systems are macOS 15 and iOS 18. **Interactive** Vision needs macOS/iOS 27 and available system assets; automatic foreground doesn't depend on the new API.

From this directory, with `PEELROOM_SIGN_IDENTITY` set to the SHA-1 fingerprint of your Apple Development signing certificate:

```sh
./build.sh mac
open DerivedData/Build/Products/Debug/Peelroom.app
./build.sh ios
```

The script generates the project, builds Debug unless overridden and verifies the signature when a signing identity is supplied. The iPhone build targets a **generic device**, not a simulator; the resulting `Debug-iphoneos/Peelroom.app` is a build check, not a provisioned install. The iOS check also works without a signing identity. To run on a phone, use `xcodegen generate`, open `Peelroom.xcodeproj`, select **PeelroomPhone**, choose your team and a unique bundle identifier in Signing & Capabilities, then run on your device. The Mac scheme is **PeelroomMac**. The generated project isn't source; make durable changes in `project.yml`.

Optional script environment:

- `PEELROOM_CONFIGURATION=Release` builds the Release configuration.
- `PEELROOM_POCKET=1` enables the optional [Core ML picker](../offline/README.md) after running `python3 offline/stage.py` from the repository root. It is preferred if interactive Vision isn't supported. The Canvas settings picker can also choose it explicitly.
- `PEELROOM_MODELS=1` also copies [locally staged](../models/README.md) `web/providers/runtime` and `web/providers/weights`. Only include models you are entitled to distribute. The browser provider itself is always included. When changing the pack or web root, start with clean build products so old resources aren't carried forward.
- `PEELROOM_WEB_ROOT` is an absolute path to a **trusted** alternative editor site. The default is `../web`.
- `PEELROOM_BUNDLE_ID` overrides the example application's identifier, e.g. for a separate test app.

On iPhone, **Files → On My iPhone → Peelroom** can hold your local projects and exports. The standalone app shares its Documents folder with Files and Finder. Its automatic recovery database is separate; use **Save .peel file** to keep a portable copy. A project can include originals and Undo history. Send a flat PNG or JPEG to share only the result.

## Embed the editor

Add this directory as a local Swift package and link **PeelroomKit**. Copy the trusted site into your app bundle as a **folder** named `web`, preserving subdirectories, not as flattened files. The example targets compile the same library sources directly. Keep the editor alive for the lifetime of its view.

```swift
import PeelroomKit
import WebKit

@MainActor
final class EditorSession {
    let editor: PeelroomEditor

    init(webRoot: URL) {
        let editor = PeelroomEditor(webRoot: webRoot)
        self.editor = editor
        editor.onError = { error in print(error.localizedDescription) }
        editor.onReady = { [weak editor] in editor?.menu("fit") }
    }
}
```

Pass `Bundle.main.url(forResource: "web", withExtension: nil)` after checking it exists. Mount `session.editor.view` in your window or view controller. On iOS, set `editor.presenter` to that controller for native sheets. The sample uses a full-screen web view so the site's CSS can consume safe-area insets. For project pickers and Open With, copy the exported type and document declarations from [App/Info.plist](App/Info.plist); include a Photos add-usage description if offering Save Image. Forward system-open URLs to `editor.receive(urls)`, which also queues launch events. On Mac, only route menus to the active editor and leave text-editing commands with its first responder while `editingText` is true. [App/Mac.swift](App/Mac.swift) is a complete example.

For SwiftUI retain one instance per canvas. Set a unique storage name per persistent workspace. Pass `storage: nil` for a blank, ephemeral host with no automatic recovery. Use `example: false` to skip the tutorial.

```swift
import SwiftUI
import PeelroomKit

@MainActor
struct PictureDesk: View {
    let source: PeelroomEditor     // retained by the parent
    let poster: PeelroomEditor
    var body: some View {
        HStack {
            PeelroomCanvas(source)
            PeelroomCanvas(poster)
        }
    }
    // Call when both editors are ready and a layer is selected.
    func transfer() async throws -> Data {
        let piece = try await source.selectedProject()
        try await poster.insert(piece, at: CGPoint(x: 300, y: 400), width: 420)
        return try await poster.png(area: .selection)
    }
}
```

Create each as `PeelroomEditor(webRoot: url, storage: "poster", example: false)` with its own name. `onChange` reports a committed revision. The async API in [Canvas.swift](Sources/PeelroomKit/Canvas.swift) exposes `edit`, `project(includingHistory:)`, `openProject`, `selectedProject`, `insert`, `png` and `flush`. Call `prepareToClose()` before tearing down a persistent view. It waits on local storage and rejects unconfirmed or in-flight edits. For temporary views, keep a project yourself.

After `onReady`, use `editor.menu("export")` or `try await editor.run(request)` with the [JSON contract](../docs/interface.md). Command mode uses a detached web view, ephemeral data store and `?headless=1`. No panels, pasteboard, user project load or focus changes are allowed. To exercise it directly:

```sh
printf '%s' '{"steps":[],"outputs":[]}' | \
  DerivedData/Build/Products/Debug/Peelroom.app/Contents/MacOS/Peelroom --peelroom-stdio
```

The executable reads a single UTF-8 JSON object to EOF and returns one JSON object; check `ok`, not just the exit code. Images here are data URLs, not paths. The [CLI](../cli) handles filesystem recipes.

## What stays local

- WebKit uses a private URL scheme with a fixed origin, a root-checked GET-only resource handler, a content security policy and no remote navigation. Only the main editor document can use the native bridge. Never host untrusted scripts or user documents as site resources.
- Native image intake supports raster files, including HEIC; formats that need conversion become upright PNG (up to 8192 px on the long edge). The native file picker accepts files up to 256 MiB each. User-selected file providers can themselves use cloud storage.
- Vision receives upright analysis pixels from a 1536 px maximum analysis copy (the bridge separately caps input at 2048 px), not the editable original. Signed points and boxes use normalized **top-left** coordinates. The native engine flips the y-axis for Vision, stretches Fast masks to the analysis aspect, and returns an opaque grayscale PNG. A box can seed a selection on its own; otherwise the first point must be positive. Foreground defaults to the union of all instances. When multiple objects are found, the app can retain up to three additional individual masks for offline selection.
- The first interactive selection may ask the OS to prepare/download its model. Failures are reported to the editor, not replaced with a different model. The host makes no remote model requests. On supported systems the optional Image Playground item presents Apple's own sheet for a prompt or a selected reference image. A returned raster is a new layer. This feature is deliberately unavailable to headless recipes. One image/request pair is cached; changing a source, undoing a prompt, changing a box or mode, or resetting invalidates the iterative request. A single newer preview can wait during inference. The iPhone host drops native analysis on memory pressure and backgrounding.
