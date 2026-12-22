import WebKit
import UniformTypeIdentifiers
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// Retain the editor as long as its view is mounted. One editor per document.
/// Supply only the trusted static site; user files enter through receive(_:).
@MainActor
public final class PeelroomEditor: NSObject, WKNavigationDelegate, WKUIDelegate {
    public let view: WKWebView
    public let headless: Bool
    public private(set) var ready = false
    public private(set) var editingText = false
    public var onReady: (() -> Void)?
    public var onChange: ((Int) -> Void)?
    public var onError: ((Error) -> Void)?
    private let entry: URL
    private let analysis = SelectionEngine()
    private var pendingFiles: [URL] = []
    private var presenting = false
    #if os(iOS)
    public weak var presenter: UIViewController?
    let panels = PhonePanels()
    #endif

    /// Use a distinct storage name per independent workspace, or nil for an
    /// ephemeral component. Headless runs always use a non-persistent store.
    public init(webRoot: URL, headless: Bool = false, storage: String? = "local", example: Bool = true) {
        self.headless = headless
        if headless {
            entry = LocalSite.entry.appending(queryItems: [URLQueryItem(name: "headless", value: "1")])
        } else if storage == "local" && example {
            entry = LocalSite.entry
        } else {
            entry = LocalSite.entry.appending(queryItems: [
                URLQueryItem(name: "workspace", value: storage ?? ""),
                URLQueryItem(name: "example", value: example ? "1" : "0")
            ])
        }
        let bridge = Bridge()
        let config = WKWebViewConfiguration()
        if headless || storage?.isEmpty != false { config.websiteDataStore = .nonPersistent() }
        config.setURLSchemeHandler(LocalSite(root: webRoot), forURLScheme: LocalSite.scheme)
        config.userContentController.addUserScript(LocalSite.bootstrap)
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "peelroom")
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        view = WKWebView(frame: CGRect(x: 0, y: 0, width: 1280, height: 800), configuration: config)
        super.init()
        bridge.editor = self
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.allowsLinkPreview = false
        view.underPageBackgroundColor = .init(red: 22 / 255.0, green: 24 / 255.0, blue: 27 / 255.0, alpha: 1)
        #if os(iOS)
        view.isOpaque = false
        view.backgroundColor = view.underPageBackgroundColor
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.bounces = false
        NotificationCenter.default.addObserver(self, selector: #selector(discardAnalysis),
            name: UIApplication.didReceiveMemoryWarningNotification, object: nil)
        #endif
        view.load(URLRequest(url: entry))
    }

    @objc public func discardAnalysis() {
        Task { await analysis.reset() }
    }

    /// Can be called before ready, e.g. from an OS open-file event.
    public func receive(_ files: [URL]) {
        guard !headless, !files.isEmpty else { return }
        guard ready else { pendingFiles += files; return }
        Task {
            do {
                let attachments = try await Attachment.load(files)
                _ = try await view.callAsyncJavaScript("await window.peelroom.receive(files);",
                    arguments: ["files": attachments.map(\.json)], in: nil, contentWorld: .page)
            } catch { onError?(error) }
        }
    }

    public func menu(_ id: String) {
        guard ready, !headless else { return }
        Task {
            do {
                _ = try await view.callAsyncJavaScript("await window.peelroom.menu(id);",
                    arguments: ["id": id], in: nil, contentWorld: .page)
            } catch { onError?(error) }
        }
    }

    /// Uses the same in-memory JSON envelope as the one-shot Mac transport.
    public func run(_ request: [String: Any]) async throws -> [String: Any] {
        guard ready else { throw PeelError("Editor isn’t ready.") }
        let value = try await view.callAsyncJavaScript("return await window.peelroom.run(request);",
            arguments: ["request": request], in: nil, contentWorld: .page)
        guard let response = value as? [String: Any], response["ok"] is Bool else {
            throw PeelError("The editor didn’t return a recipe response.")
        }
        return response
    }

    private func message(_ method: String, _ args: [String: Any]) async throws -> Any {
        switch method {
        case "ready":
            if !ready {
                ready = true
                onReady?()
                receive(pendingFiles)
                pendingFiles = []
            }
            return true
        case "changed":
            if let revision = args["revision"] as? Int { onChange?(revision) }
            return true
        case "focus":
            editingText = args["editing"] as? Bool ?? false
            return true
        case "capabilities":
            return ["segment": SelectionEngine.preferred != "none", "foreground": true, "dialogs": !headless, "playground": hasPlayground,
                    "picker": SelectionEngine.preferred, "vision": SelectionEngine.supportsVision,
                    "pocket": SelectionEngine.supportsPocket] as [String: Any]
        case "reset":
            await analysis.reset(keepModels: args["keepModels"] as? Bool == true)
            return true
        case "analyze":
            var props = args
            let payload = props.removeValue(forKey: "image") as? String
            var input = try JSONDecoder().decode(Analysis.self, from: JSONSerialization.data(withJSONObject: props))
            input.image = payload
            let masks = try await analysis.analyze(input)
            if input.alternatives == true { return masks }
            return masks[0]
        default: break
        }
        guard ready, !headless, view.window != nil else { throw PeelError("An active editor window is required.") }
        guard !presenting else { throw PeelError("Finish the current dialog first.") }
        presenting = true
        defer { presenting = false }
        switch method {
        case "playground":
            return try await playground(args).map(\.json)
        case "open":
            return try await open(project: args["kind"] as? String == "project", single: args["single"] as? Bool == true).map(\.json)
        case "save":
            return try await save(Export(args), share: args["share"] as? Bool == true)
        case "copy":
            return try copyImage(Wire.decode(args["dataURL"] as? String).data)
        case "paste":
            return try await pasteImage().map(\.json)
        default: throw PeelError("Unknown editor command.")
        }
    }

    // WKUserContentController retains its handlers. Do not retain the editor.
    @MainActor private final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
        weak var editor: PeelroomEditor?

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                                   replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
            guard let editor, message.webView === editor.view, message.frameInfo.isMainFrame,
                  message.frameInfo.request.url == editor.entry,
                  let body = message.body as? [String: Any], let method = body["method"] as? String,
                  let args = body["params"] as? [String: Any] else {
                replyHandler(nil, "Untrusted or malformed request.")
                return
            }
            Task {
                do { replyHandler(try await editor.message(method, args), nil) }
                catch { replyHandler(nil, error.localizedDescription) }
            }
        }
    }

    public func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && action.request.url == entry && !ready ? .allow : .cancel)
    }

    public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        onError?(error)
    }

    public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        onError?(error)
    }

    public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        discardAnalysis()
        onError?(PeelError("WebKit stopped the editor. Reopening the local editor."))
        if !headless { view.load(URLRequest(url: entry)) }
    }

    #if os(macOS)
    public func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        guard ready, !headless, frame.isMainFrame, let window = webView.window else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.allowedContentTypes = [.image, Wire.project]
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }
    #endif
}
