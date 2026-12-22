#if os(iOS)
import UIKit
import PhotosUI
import UniformTypeIdentifiers

extension PeelroomEditor {
    private var presentingController: UIViewController {
        get throws {
            guard let controller = presenter ?? view.window?.rootViewController, controller.presentedViewController == nil
            else { throw PeelError("Close the current sheet first.") }
            return controller
        }
    }

    func open(project: Bool, single: Bool) async throws -> [Attachment] {
        let controller = try presentingController
        if !project {
            switch await panels.source(in: controller) {
            case .photos: return try await panels.photos(in: controller, single: single)
            case .files: break
            case nil: return []
            }
        }
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: project ? [Wire.project] : [.image])
        picker.allowsMultipleSelection = !project && !single
        let urls = await panels.choose(picker, in: controller)
        return try await Attachment.load(urls)
    }

    func save(_ file: Export, share: Bool) async throws -> Bool {
        let controller = try presentingController
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: folder) }
        let url = folder.appendingPathComponent(file.name)
        try file.data.write(to: url, options: .atomic)
        if share {
            return try await withCheckedThrowingContinuation { completion in
                let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                sheet.completionWithItemsHandler = { _, shared, _, error in
                    if let error { completion.resume(throwing: error) }
                    else { completion.resume(returning: shared) }
                }
                PhonePanels.anchor(sheet, in: controller)
                controller.present(sheet, animated: true)
            }
        }
        let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        return await !panels.choose(picker, in: controller).isEmpty
    }

    func copyImage(_ data: Data) throws -> Bool {
        guard let image = UIImage(data: data) else { throw PeelError("Couldn’t copy the image.") }
        UIPasteboard.general.image = image
        return true
    }

    func pasteImage() async throws -> [Attachment] {
        guard let data = UIPasteboard.general.image?.pngData() else { return [] }
        return [try Attachment.raster(data, named: "Clipboard.png")]
    }
}

@MainActor
final class PhonePanels: NSObject, UIDocumentPickerDelegate, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    enum Source { case photos, files }
    private var documentResult: CheckedContinuation<[URL], Never>?
    private var photoResult: CheckedContinuation<[PHPickerResult], Never>?

    static func anchor(_ sheet: UIViewController, in parent: UIViewController) {
        let popover = sheet.popoverPresentationController
        popover?.sourceView = parent.view
        popover?.sourceRect = CGRect(x: parent.view.bounds.midX, y: parent.view.bounds.midY, width: 1, height: 1)
    }

    func source(in parent: UIViewController) async -> Source? {
        await withCheckedContinuation { answer in
            let sheet = UIAlertController(title: "Import Images", message: nil, preferredStyle: .actionSheet)
            sheet.addAction(UIAlertAction(title: "Photo Library", style: .default) { _ in answer.resume(returning: .photos) })
            sheet.addAction(UIAlertAction(title: "Files", style: .default) { _ in answer.resume(returning: .files) })
            sheet.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in answer.resume(returning: nil) })
            Self.anchor(sheet, in: parent)
            parent.present(sheet, animated: true)
        }
    }

    func choose(_ picker: UIDocumentPickerViewController, in parent: UIViewController) async -> [URL] {
        await withCheckedContinuation { answer in
            documentResult = answer
            picker.delegate = self
            picker.presentationController?.delegate = self
            parent.present(picker, animated: true)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        documentResult?.resume(returning: urls)
        documentResult = nil
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        documentResult?.resume(returning: [])
        documentResult = nil
    }

    func photos(in parent: UIViewController, single: Bool) async throws -> [Attachment] {
        var options = PHPickerConfiguration()
        options.filter = .images
        options.selectionLimit = single ? 1 : 0
        options.selection = .ordered
        let chosen = await withCheckedContinuation { answer in
            photoResult = answer
            let picker = PHPickerViewController(configuration: options)
            picker.delegate = self
            picker.presentationController?.delegate = self
            parent.present(picker, animated: true)
        }
        var files: [Attachment] = []
        for photo in chosen {
            let provider = photo.itemProvider
            let data: Data = try await withCheckedThrowingContinuation { answer in
                provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, error in
                    if let data { answer.resume(returning: data) }
                    else { answer.resume(throwing: error ?? PeelError("Couldn’t load this photo.")) }
                }
            }
            let name = provider.suggestedName ?? "Photo"
            files.append(try await Task.detached(priority: .userInitiated) { try Attachment.raster(data, named: name) }.value)
        }
        return files
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        let answer = photoResult
        photoResult = nil
        picker.dismiss(animated: true) { answer?.resume(returning: results) }
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        documentResult?.resume(returning: [])
        documentResult = nil
        photoResult?.resume(returning: [])
        photoResult = nil
    }
}
#endif
