import Foundation
import ImageIO
import UniformTypeIdentifiers

struct PeelError: LocalizedError {
    var errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

struct Attachment: Sendable {
    let name: String
    let dataURL: String
    var json: [String: String] { ["name": name, "dataURL": dataURL] }

    static func load(_ urls: [URL]) async throws -> [Attachment] {
        try await Task.detached(priority: .userInitiated) {
            try urls.map { url in
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                guard url.isFileURL else { throw PeelError("Choose a local file.") }
                let info = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
                guard info.isRegularFile == true, let size = info.fileSize, size <= 256 << 20 else {
                    throw PeelError("Choose a file no larger than 256 MiB.")
                }
                let data = try Data(contentsOf: url, options: .mappedIfSafe)
                if url.pathExtension.lowercased() == "peel" {
                    return Attachment(name: url.lastPathComponent, dataURL: Wire.encode(data, "application/json"))
                }
                return try raster(data, named: url.lastPathComponent)
            }
        }.value
    }

    static func raster(_ data: Data, named name: String) throws -> Attachment {
        let (source, type) = try Wire.source(data)
        if [.png, .jpeg, .gif, .webP].contains(type), let mime = type.preferredMIMEType {
            return Attachment(name: name, dataURL: Wire.encode(data, mime))
        }
        // HEIC, TIFF and other supported rasters: bake EXIF orientation once.
        let image = try Wire.image(from: source, edge: 8192)
        let base = (name as NSString).deletingPathExtension
        return Attachment(name: base + ".png", dataURL: try Wire.png(image))
    }
}

enum Wire {
    static let project = UTType(exportedAs: "org.peelroom.project", conformingTo: .json)
    static func encode(_ data: Data, _ mime: String) -> String {
        "data:" + mime + ";base64," + data.base64EncodedString()
    }

    static func decode(_ payload: String?, project: Bool = false) throws -> (data: Data, type: UTType) {
        guard let payload, let comma = payload.firstIndex(of: ",") else { throw PeelError("Expected a data URL.") }
        let type: UTType
        switch payload[..<comma].lowercased() {
        case "data:image/png;base64": type = .png
        case "data:image/jpeg;base64": type = .jpeg
        case "data:application/json;base64", "data:application/json;charset=utf-8;base64":
            guard project else { throw PeelError("Expected an image, not a project.") }
            type = Self.project
        default: throw PeelError("Unsupported data URL. Use PNG, JPEG or a Peelroom project.")
        }
        guard let data = Data(base64Encoded: String(payload[payload.index(after: comma)...])), !data.isEmpty else {
            throw PeelError("Couldn’t decode the data URL.")
        }
        if type != Self.project {
            guard try source(data).1 == type else { throw PeelError("Image type mismatch.") }
        }
        return (data, type)
    }

    static func source(_ data: Data) throws -> (CGImageSource, UTType) {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let raw = CGImageSourceGetType(source), let type = UTType(raw as String),
              [.png, .jpeg, .gif, .webP, .tiff, .heic, .heif, .bmp].contains(type) else {
            throw PeelError("Choose a raster image such as PNG, JPEG or HEIC.")
        }
        return (source, type)
    }

    static func image(from source: CGImageSource, edge: Int) throws -> CGImage {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: edge,
            kCGImageSourceShouldCacheImmediately: true
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            throw PeelError("Couldn’t read the image pixels.")
        }
        return image
    }

    static func png(_ cg: CGImage) throws -> String {
        let data = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil)
        else { throw PeelError("Couldn’t create a PNG.") }
        CGImageDestinationAddImage(dst, cg, nil)
        guard CGImageDestinationFinalize(dst) else { throw PeelError("Couldn’t finish writing the PNG.") }
        return encode(data as Data, "image/png")
    }
}

struct Export {
    let data: Data
    let type: UTType
    let name: String

    init(_ params: [String: Any]) throws {
        (data, type) = try Wire.decode(params["dataURL"] as? String, project: true)
        let suffix = type == .png ? "png" : type == .jpeg ? "jpg" : "peel"
        let raw = params["name"] as? String ?? "Peelroom"
        let stem = ((raw as NSString).lastPathComponent as NSString).deletingPathExtension
            .replacingOccurrences(of: ":", with: "-").trimmingCharacters(in: .whitespacesAndNewlines)
        name = (stem.isEmpty || stem == "." || stem == ".." ? "Peelroom" : stem) + "." + suffix
    }
}
