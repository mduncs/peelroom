import ImagePlayground
import Foundation
#if os(macOS)
import AppKit
#else
import UIKit
#endif

// A system picker, never a silent request. Only the flattened selection the
// person chooses as a reference is handed to the picker, never a project.
extension PeelroomEditor {
    var hasPlayground: Bool {
        if #available(iOS 18.1, macOS 15.1, *) {
            return !headless && ImagePlaygroundViewController.isAvailable
        }
        return false
    }

    func playground(_ args: [String: Any]) async throws -> [Attachment] {
        guard #available(iOS 18.1, macOS 15.1, *), hasPlayground else {
            throw PeelError("Image Playground isn't available on this device.")
        }
        let picker = ImagePlaygroundViewController()
        if #available(iOS 18.4, macOS 15.4, *) {
            picker.allowedGenerationStyles = [.animation, .illustration, .sketch]
        }
        if let text = args["description"] as? String, !text.isEmpty {
            picker.concepts = [.text(String(text.prefix(500)))]
        }
        if let payload = args["reference"] as? String {
            let data = try Wire.decode(payload).data
            #if os(macOS)
            guard let image = NSImage(data: data) else { throw PeelError("Invalid reference.") }
            #else
            guard let image = UIImage(data: data) else { throw PeelError("Invalid reference.") }
            #endif
            picker.sourceImage = image
        }
        #if os(macOS)
        guard let host = view.window?.contentViewController, view.window?.attachedSheet == nil
        else { throw PeelError("A presenting view controller is required.") }
        #else
        guard let host = presenter ?? view.window?.rootViewController, host.presentedViewController == nil
        else { throw PeelError("Close the open sheet first.") }
        picker.isModalInPresentation = true
        #endif
        let session = PlaygroundResult()
        picker.delegate = session
        defer { withExtendedLifetime(session) {} }
        return try await withCheckedThrowingContinuation { result in
            session.completion = result
            #if os(macOS)
            host.presentAsSheet(picker)
            #else
            host.present(picker, animated: true)
            #endif
        }
    }
}

@available(iOS 18.1, macOS 15.1, *)
@MainActor
private final class PlaygroundResult: NSObject, ImagePlaygroundViewController.Delegate {
    var completion: CheckedContinuation<[Attachment], Error>?
    private func finish(_ picker: ImagePlaygroundViewController, _ result: Result<[Attachment], Error>) {
        guard let completion else { return }
        self.completion = nil
        #if os(macOS)
        picker.dismiss(nil)
        #else
        picker.dismiss(animated: true)
        #endif
        completion.resume(with: result)
    }

    func imagePlaygroundViewControllerDidCancel(_ picker: ImagePlaygroundViewController) {
        finish(picker, .success([]))
    }

    func imagePlaygroundViewController(_ picker: ImagePlaygroundViewController, didCreateImageAt url: URL) {
        do {
            let image = try Attachment.raster(Data(contentsOf: url), named: "Playground.png")
            finish(picker, .success([image]))
        } catch { finish(picker, .failure(error)) }
    }
}
