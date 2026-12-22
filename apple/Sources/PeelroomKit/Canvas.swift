import SwiftUI
import WebKit

/// Embed a retained editor in SwiftUI. Give each mounted canvas its own editor.
/// Pass a stable instance; change documents with openProject instead of
/// creating a fresh editor in body on every redraw.
@MainActor
public struct PeelroomCanvas {
    public let editor: PeelroomEditor
    public init(_ editor: PeelroomEditor) { self.editor = editor }
}

#if os(macOS)
extension PeelroomCanvas: NSViewRepresentable {
    public func makeNSView(context: Context) -> WKWebView { editor.view }
    public func updateNSView(_ nsView: WKWebView, context: Context) {}
}
#else
extension PeelroomCanvas: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> UIViewController {
        let controller = UIViewController()
        controller.view = editor.view
        editor.presenter = controller
        return controller
    }
    public func updateUIViewController(_ controller: UIViewController, context: Context) {}
}
#endif

public enum PeelroomArea: String, Sendable {
    case all, selection, frame
}

@MainActor
public extension PeelroomEditor {
    private func live(_ source: String, _ arguments: [String: Any] = [:]) async throws -> Any? {
        guard ready, !headless else { throw PeelError("A mounted editor is required.") }
        return try await view.callAsyncJavaScript(source, arguments: arguments, in: nil, contentWorld: .page)
    }

    /// Wait for the current committed document, not any unconfirmed panel, to save locally.
    func flush() async throws {
        _ = try await live("await window.peelroom.flush()")
    }

    func prepareToClose() async throws {
        _ = try await live("await window.peelroom.beforeClose()")
    }

    /// Full, editable project. Use selectedProject() for a minimal transferable piece.
    func project(includingHistory: Bool = true) async throws -> [String: Any] {
        guard let file = try await live("return window.peelroom.project({history})",
                                        ["history": includingHistory]) as? [String: Any]
        else { throw PeelError("No project returned.") }
        return file
    }

    func selectedProject() async throws -> [String: Any] {
        guard let file = try await live("return window.peelroom.selection()") as? [String: Any]
        else { throw PeelError("Choose an object first.") }
        return file
    }

    /// Returns false when the user chose to keep working in the current document.
    @discardableResult
    func openProject(_ project: [String: Any]) async throws -> Bool {
        try await live("return await window.peelroom.open(file)", ["file": project]) as? Bool == true
    }

    /// Insert independent layers from another project. Coordinates are the
    /// group's center in document pixels. IDs are remapped, including patches.
    @discardableResult
    func insert(_ project: [String: Any], at center: CGPoint? = nil, width: CGFloat? = nil) async throws -> [String] {
        var placement = [String: Double]()
        if let center { placement["x"] = Double(center.x); placement["y"] = Double(center.y) }
        if let width { placement["width"] = Double(width) }
        guard let ids = try await live("return await window.peelroom.insert(file, placement)",
                                       ["file": project, "placement": placement]) as? [String]
        else { throw PeelError("Could not insert layers.") }
        return ids
    }

    /// Change the visible document through the same operation as in a recipe.
    /// Use the actual ID, not a ref from another recipe.
    @discardableResult
    func edit(_ step: [String: Any], inputs: [String: String] = [:]) async throws -> String? {
        try await live("return await window.peelroom.edit(step, inputs)",
                       ["step": step, "inputs": inputs]) as? String
    }

    /// Render the current committed composition with no tool overlays.
    func png(area: PeelroomArea = .all, scale: Double = 1) async throws -> Data {
        let url = try await live("""
        const canvas=window.peelroom.render({area,scale});
        try{return canvas.toDataURL('image/png')}
        finally{canvas.width=canvas.height=1}
        """, ["area": area.rawValue, "scale": scale])
        return try Wire.decode(url as? String).data
    }
}
