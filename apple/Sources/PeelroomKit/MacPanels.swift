#if os(macOS)
import AppKit
import UniformTypeIdentifiers

extension PeelroomEditor {
    func open(project: Bool, single: Bool) async throws -> [Attachment] {
        guard let window = view.window else { throw PeelError("No active window.") }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = project ? [Wire.project] : [.image]
        panel.allowsMultipleSelection = !project && !single
        panel.prompt = project ? "Open" : "Import"
        guard await panel.beginSheetModal(for: window) == .OK else { return [] }
        return try await Attachment.load(panel.urls)
    }

    func save(_ file: Export, share: Bool) async throws -> Bool {
        guard let window = view.window else { throw PeelError("No active window.") }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [file.type]
        panel.nameFieldStringValue = file.name
        guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url else { return false }
        try await Task.detached(priority: .userInitiated) { try file.data.write(to: url, options: .atomic) }.value
        return true
    }

    func copyImage(_ data: Data) throws -> Bool {
        guard let image = NSImage(data: data) else { throw PeelError("Couldn’t copy the image.") }
        let board = NSPasteboard.general
        board.clearContents()
        if data.first == 0x89 { return board.setData(data, forType: .png) }
        return board.writeObjects([image])
    }

    func pasteImage() async throws -> [Attachment] {
        let board = NSPasteboard.general
        if let urls = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL],
           !urls.isEmpty { return try await Attachment.load(urls) }
        for type in [NSPasteboard.PasteboardType.png, .tiff, .init(UTType.jpeg.identifier)] {
            if let data = board.data(forType: type) {
                return [try Attachment.raster(data, named: "Clipboard." + (type == .png ? "png" : "jpg"))]
            }
        }
        return []
    }
}
#endif
