#if PEELROOM_POCKET
import CoreGraphics
import CryptoKit
import Foundation

/// Owned by SelectionEngine. Calls are serialized; no image or prompt leaves the process.
final class PocketPicker {
    private var session: SamSession?
    private var encodedID: String?
    private weak var encodedImage: CGImage?

    init() {}

    static func available(in bundle: Bundle) -> Bool {
        model(in: bundle) != nil
    }

    private static func model(in bundle: Bundle) -> SamModelRef? {
        guard let root = bundle.resourceURL?.appendingPathComponent("Pocket") else { return nil }
        let encoder = root.appendingPathComponent("mobile_sam_encoder.mlmodelc")
        let decoder = root.appendingPathComponent("mobile_sam_decoder.mlmodelc")
        let weights = root.appendingPathComponent("mobile_sam_prompt_encoder_weights.json")
        // SamKit assumes a trusted JSON schema (forced casts). Reject mismatched exports.
        guard [encoder, decoder].allSatisfy({ url in
            ["coremldata.bin", "model.mil", "weights/weight.bin"].allSatisfy {
                FileManager.default.isReadableFile(atPath: url.appendingPathComponent($0).path)
            }
        }), let data = try? Data(contentsOf: weights),
           SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() ==
            "b1fe402293da64e7b94c34958d1288cff0857345e0b3f2f816f90b23c07834bb"
        else { return nil }
        return SamModelRef(encoderURL: encoder, decoderURL: decoder, modelType: .mobileSam,
                           promptEncoderWeightsURL: weights)
    }

    func predict(image: CGImage, sourceID: String, points: [(x: Double, y: Double, sign: Int)],
                 box: CGRect?) throws -> CGImage {
        guard box != nil || points.first?.sign == 1 else {
            throw Failure("Start with a positive point or a box.")
        }
        // SamKit otherwise silently drops old points, including the seed.
        let limit = PromptEncoder.maxPoints - (box == nil ? 0 : 2)
        guard points.count <= limit else {
            throw Failure("MobileSAM supports up to \(limit) points\(box == nil ? "" : " with a box"). Refine with the mask brush instead.")
        }
        let width = CGFloat(image.width), height = CGFloat(image.height)
        guard min(width, height) * 1024 >= max(width, height) else {
            throw Failure("This image is too narrow for MobileSAM. Use the mask brush instead.")
        }
        let hints = try points.map { point -> SamPoint in
            guard (0...1).contains(point.x), (0...1).contains(point.y),
                  point.sign == 1 || point.sign == -1 else {
                throw Failure("Supply normalized points with sign +1 or −1.")
            }
            return SamPoint(x: point.x * width, y: point.y * height,
                            label: point.sign == 1 ? .positive : .negative)
        }
        let bounds = try box.map { rect -> SamBox in
            guard rect.size.width > 0, rect.size.height > 0, rect.minX >= 0, rect.minY >= 0,
                  rect.minX < 1, rect.minY < 1, rect.maxX <= 1.0000001, rect.maxY <= 1.0000001 else {
                throw Failure("Draw a box inside the image.")
            }
            return SamBox(x0: Float(rect.minX * width), y0: Float(rect.minY * height),
                          x1: Float(min(1, rect.maxX) * width), y1: Float(min(1, rect.maxY) * height))
        }

        if session == nil {
            guard let model = Self.model(in: .main) else {
                throw Failure("The offline MobileSAM pack is missing or incomplete.")
            }
            session = try SamSession(model: model)
        }
        guard let session else { throw SamError.modelNotFound }
        if encodedID != sourceID || encodedImage !== image {
            encodedID = nil
            encodedImage = nil
            try session.setImage(image)
            encodedID = sourceID
            encodedImage = image
        }
        let result = try session.predict(points: hints, box: bounds, options: SamOptions(multimaskOutput: false))
        // SamKit's cgImage is a blue overlay. Its alpha bytes are the actual
        // upright coverage map, already cropped to the source aspect ratio.
        guard let mask = result.masks.first, mask.alpha.count == mask.width * mask.height,
              mask.alpha.contains(where: { $0 >= 128 }) else {
            throw Failure("Nothing selected. Try a different point or box.")
        }
        guard let provider = CGDataProvider(data: mask.alpha as CFData),
              let image = CGImage(width: mask.width, height: mask.height, bitsPerComponent: 8,
                                  bitsPerPixel: 8, bytesPerRow: mask.width, space: CGColorSpaceCreateDeviceGray(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        else { throw Failure("Couldn’t read the MobileSAM mask.") }
        return image
    }

    /// Clear the embedding even when retaining the compiled models between picks.
    @discardableResult
    func reset(keepModels: Bool = false) -> Bool {
        encodedID = nil
        encodedImage = nil
        session?.clear()
        if !keepModels { session = nil }
        return session != nil
    }

    private struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }
}
#endif
