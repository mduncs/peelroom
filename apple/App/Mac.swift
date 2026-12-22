#if os(macOS)
import AppKit
import WebKit

@main
@MainActor
final class Mac: NSObject, NSApplicationDelegate, NSMenuItemValidation, NSWindowDelegate {
    #if PEELROOM_QA
    private let probeMode = CommandLine.arguments.contains("--peelroom-probe")
    #else
    private let probeMode = false
    #endif
    private var commandMode: Bool { probeMode || CommandLine.arguments.contains("--peelroom-stdio") }
    private var editor: PeelroomEditor!
    private var window: NSWindow?
    private var queued: [URL] = []
    private var finished = false
    private var commands: [NSMenuItem] = []

    static func main() {
        let delegate = Mac()
        let app = NSApplication.shared
        app.setActivationPolicy(delegate.commandMode ? .prohibited : .regular)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let root = Bundle.main.url(forResource: "web", withExtension: nil),
              FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) else {
            fail("Missing bundled web/index.html.")
            if !commandMode { NSApp.terminate(nil) }
            return
        }

        #if PEELROOM_QA
        if probeMode {
            let workload = ProcessInfo.processInfo.environment["PEELROOM_QA_LOAD"] == "1"
            editor = PeelroomEditor(webRoot: root, storage: workload ? "benchmark" : "local")
            editor.onError = { [weak self] in self?.fail($0.localizedDescription) }
            // This window is never ordered onto the screen or made key.
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1360, height: 860),
                                  styleMask: .borderless, backing: .buffered, defer: false)
            self.window = window
            window.contentView = editor.view
            editor.onReady = { [weak self] in
                Task { @MainActor in
                    guard let self else { return }
                    do {
                        if workload { self.finish(try await HostCheck.load(self.editor)) }
                        else { self.finish(try await HostCheck.run(self.editor)) }
                    }
                    catch { self.fail(error.localizedDescription) }
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 80) { [weak self] in self?.fail("Host probe timed out.") }
            return
        }
        #endif

        if commandMode {
            do {
                let data = try FileHandle.standardInput.readToEnd() ?? Data()
                guard let request = try JSONSerialization.jsonObject(with: data) as? [String: Any]
                else { fail("Expected a JSON object."); return }
                editor = PeelroomEditor(webRoot: root, headless: true)
                editor.onError = { [weak self] in self?.fail($0.localizedDescription) }
                editor.onReady = { [weak self] in
                    Task { @MainActor in
                        guard let self else { return }
                        do { self.finish(try await self.editor.run(request)) }
                        catch { self.fail(error.localizedDescription) }
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self] in self?.fail("Recipe timed out.") }
            } catch { fail("Expected one UTF-8 JSON recipe on stdin.") }
            return
        }

        editor = PeelroomEditor(webRoot: root)
        editor.onError = { [weak self] in self?.fail($0.localizedDescription) }
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1260, height: 810),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        self.window = window
        window.delegate = self
        window.minSize = NSSize(width: 390, height: 490)
        window.title = "Peelroom"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = editor.view.underPageBackgroundColor
        let host = NSViewController()
        host.view = editor.view
        window.contentViewController = host
        window.center()
        window.setFrameAutosaveName("Peelroom")
        window.isReleasedWhenClosed = false
        NSApp.mainMenu = mainMenu()
        // AppKit and WebKit can both recognize a key equivalent. Consume only
        // our editor shortcuts, before WK sees them. Text edits and system
        // commands continue through the normal responder chain.
        NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self, !self.editor.editingText,
                  let key = event.charactersIgnoringModifiers?.lowercased(), !key.isEmpty else { return event }
            let flags = event.modifierFlags.intersection([.command, .shift, .option, .control])
            guard let item = self.commands.first(where: {
                $0.keyEquivalent == key && $0.keyEquivalentModifierMask == flags
            }), self.validateMenuItem(item) else { return event }
            self.invoke(item)
            return nil
        }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(editor.view)
        NSApp.activate()
        editor.receive(queued)
        queued = []
    }

    func application(_ sender: NSApplication, open urls: [URL]) {
        guard !commandMode else { return }
        if let editor { editor.receive(urls) } else { queued += urls }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        // Keep the editor alive until the latest local write has completed.
        NSApp.terminate(nil)
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !commandMode, let editor, editor.ready else { return .terminateNow }
        Task { @MainActor [weak self] in
            do {
                try await editor.prepareToClose()
                sender.reply(toApplicationShouldTerminate: true)
            } catch {
                guard let window = self?.window, window.attachedSheet == nil else {
                    sender.reply(toApplicationShouldTerminate: false)
                    return
                }
                let alert = NSAlert()
                alert.messageText = "An edit may not be saved."
                alert.informativeText = error.localizedDescription
                alert.addButton(withTitle: "Keep Editing")
                alert.addButton(withTitle: "Quit Anyway")
                let result = await alert.beginSheetModal(for: window)
                sender.reply(toApplicationShouldTerminate: result == .alertSecondButtonReturn)
            }
        }
        return .terminateLater
    }

    private func finish(_ response: [String: Any]) {
        guard !finished else { return }
        finished = true
        let fallback = Data(#"{"ok":false,"error":"Invalid editor response."}"#.utf8)
        let data = (try? JSONSerialization.data(withJSONObject: response, options: [.withoutEscapingSlashes])) ?? fallback
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data([10]))
        exit(0)
    }

    private func fail(_ message: String) {
        if commandMode { finish(["ok": false, "error": message]); return }
        let alert = NSAlert()
        alert.messageText = "Peelroom"
        alert.informativeText = message
        if let window { alert.beginSheetModal(for: window) }
        else { alert.runModal() }
    }

    private let editingCommands = ["undo", "redo", "cut", "copy", "paste", "delete", "selectAll"]

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        guard let window, window.isKeyWindow, window.attachedSheet == nil, editor.ready else { return false }
        return true
    }

    @objc private func invoke(_ item: NSMenuItem) {
        guard let id = item.representedObject as? String, validateMenuItem(item) else { return }
        if editor.editingText && editingCommands.contains(id) {
            if id == "undo" { window?.firstResponder?.undoManager?.undo() }
            else if id == "redo" { window?.firstResponder?.undoManager?.redo() }
            else { NSApp.sendAction(NSSelectorFromString(id + ":"), to: nil, from: item) }
        } else { editor.menu(id) }
    }

    private func mainMenu() -> NSMenu {
        let bar = NSMenu()
        func group(_ title: String) -> NSMenu {
            let menu = NSMenu(title: title)
            bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = menu
            return menu
        }
        func command(_ menu: NSMenu, _ title: String, _ id: String, _ key: String = "",
                     _ modifiers: NSEvent.ModifierFlags = [.command]) {
            let item = menu.addItem(withTitle: title, action: #selector(invoke(_:)), keyEquivalent: key)
            item.target = self
            item.representedObject = id
            item.keyEquivalentModifierMask = modifiers
            commands.append(item)
        }

        let app = group("Peelroom")
        app.addItem(withTitle: "About Peelroom", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Hide Peelroom", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Peelroom", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = group("File")
        command(file, "New", "new", "n")
        command(file, "Open Project…", "open", "o")
        command(file, "Import Images…", "import", "i")
        file.addItem(.separator())
        command(file, "Save Project…", "save", "s")
        command(file, "Export…", "export", "e")
        command(file, "Copy Image", "copyImage", "c", [.command, .shift])
        file.addItem(.separator())
        file.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = group("Edit")
        command(edit, "Undo", "undo", "z")
        command(edit, "Redo", "redo", "z", [.command, .shift])
        edit.addItem(.separator())
        command(edit, "Cut", "cut", "x")
        command(edit, "Copy", "copy", "c")
        command(edit, "Paste", "paste", "v")
        command(edit, "Duplicate", "duplicate", "d")
        command(edit, "Delete", "delete")
        command(edit, "Select All", "selectAll", "a")
        let view = group("View")
        command(view, "Zoom In", "zoomIn", "=")
        command(view, "Zoom Out", "zoomOut", "-")
        command(view, "Fit All", "fit", "0")
        command(view, "Fit Selection", "fitSelection", "1")
        let window = group("Window")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        NSApp.windowsMenu = window
        let help = group("Help")
        command(help, "Peelroom Help", "help", "/", [.command, .shift])
        command(help, "Try a Lift", "practice")
        return bar
    }
}
#endif
