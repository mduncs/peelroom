import Foundation
import WebKit

// WK gets a stable origin for local storage and workers, not file: access to
// the containing application. Only resources below this trusted root exist.
@MainActor
final class LocalSite: NSObject, WKURLSchemeHandler {
    static let scheme = "peelroom"
    static let entry = URL(string: "peelroom://app/index.html")!
    private let root: URL
    private var jobs: [ObjectIdentifier: Task<Void, Never>] = [:]

    init(root: URL) { self.root = root.standardizedFileURL.resolvingSymlinksInPath() }

    private static let policy = """
    default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; \
    connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; \
    img-src 'self' data: blob:; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'
    """
    private static let types = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8",
        "mjs": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "json": "application/json", "wasm": "application/wasm", "onnx": "application/octet-stream",
        "woff2": "font/woff2", "woff": "font/woff", "otf": "font/otf", "ttf": "font/ttf",
        "png": "image/png", "jpeg": "image/jpeg", "jpg": "image/jpeg", "webp": "image/webp",
        "ico": "image/x-icon", "svg": "image/svg+xml", "webmanifest": "application/manifest+json"
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.scheme == Self.scheme, url.host == "app", task.request.httpMethod == "GET",
              let mime = Self.types[url.pathExtension.lowercased()] else {
            task.didFailWithError(URLError(.unsupportedURL))
            return
        }
        let file = root.appendingPathComponent(url.path).standardizedFileURL.resolvingSymlinksInPath()
        guard file.path.hasPrefix(root.path + "/") else {
            task.didFailWithError(URLError(.noPermissionsToReadFile))
            return
        }
        let key = ObjectIdentifier(task)
        jobs[key] = Task {
            let data = await Task.detached(priority: .userInitiated) { try? Data(contentsOf: file, options: .mappedIfSafe) }.value
            guard !Task.isCancelled else { return }
            jobs[key] = nil
            let headers = [
                "Content-Type": mime, "Content-Length": String(data?.count ?? 0),
                "Cache-Control": "no-store", "Content-Security-Policy": Self.policy,
                "X-Content-Type-Options": "nosniff"
            ]
            guard let response = HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200,
                                                 httpVersion: "HTTP/1.1", headerFields: headers) else {
                task.didFailWithError(URLError(.badServerResponse))
                return
            }
            task.didReceive(response)
            if let data { task.didReceive(data) }
            task.didFinish()
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        jobs.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }

    static var bootstrap: WKUserScript {
        #if os(macOS)
        let platform = "mac"
        #else
        let platform = "ios"
        #endif
        let script = #"""
        (() => {
          'use strict';
          if (location.protocol !== 'peelroom:' || location.host !== 'app' || location.pathname !== '/index.html') return;
          const handler = window.webkit.messageHandlers.peelroom;
          const call = (method, params = {}) => handler.postMessage({method, params});
          const editing = () => {
            const node = document.activeElement;
            return !!node && (node.isContentEditable || node.matches('input, textarea, select'));
          };
          const focus = () => call('focus', {editing:editing()});
          window.addEventListener('focusin', focus, true);
          window.addEventListener('focusout', () => queueMicrotask(focus), true);
          window.addEventListener('peelroom:ready', () => call('ready'), {once:true});
          document.addEventListener('peelroom:change', event => call('changed', {revision:event.detail.revision}), true);
          // Avoid serializing a multi-megabyte frame over IPC for each tap.
          // A new source, altered pixels, or reset always sends the pixels.
          let last, epoch = 0;
          const reset = (keepModels = false) => { ++epoch; last = null; return call('reset', {keepModels}); };
          async function analyze(input) {
            const {sourceId, image} = input;
            const reuse = last && last.sourceId === sourceId && (!image || last.image === image);
            const payload = {...input};
            if (reuse) delete payload.image;
            const token = epoch;
            try {
              let result;
              try { result = await call('analyze', payload); }
              catch (err) {
                if (!reuse || !String(err).includes('Source image needed.') || !last?.image) throw err;
                result = await call('analyze', {...payload, image:last.image});
              }
              if (!reuse && token === epoch) last = {sourceId, image};
              return result;
            } catch (err) {
              if (token === epoch && !reuse) last = null;
              throw err;
            }
          }
          Object.defineProperty(window, 'PeelNative', {value:Object.freeze({
            platform:'\#(platform)', capabilities:()=>call('capabilities'), analyze, reset,
            playground:p=>call('playground',p), save:p=>call('save',p), copy:p=>call('copy',p), open:p=>call('open',p), paste:()=>call('paste')
          })});
        })();
        """#
        return WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    }
}
