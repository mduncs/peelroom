import Vision
import CoreImage
import Foundation

struct Analysis: Decodable, Sendable {
    struct Point: Decodable, Equatable {
        let x, y: Double
        let sign: Int
        var normalized: NormalizedPoint { NormalizedPoint(x: x, y: 1 - y) }
        var valid: Bool { (0...1).contains(x) && (0...1).contains(y) && (sign == 1 || sign == -1) }
    }
    struct Box: Decodable, Equatable {
        let x, y, w, h: Double
        var normalized: NormalizedRect {
            NormalizedRect(x: x, y: max(0, 1 - y - h), width: min(w, 1 - x), height: min(h, 1 - y))
        }
        var valid: Bool {
            x >= 0 && y >= 0 && x < 1 && y < 1 && w > 0 && h > 0 && x + w <= 1.0000001 && y + h <= 1.0000001
        }
    }
    let sourceId: String
    let kind: String
    let picker: String?
    let quality: String?
    let alternatives: Bool?
    let points: [Point]?
    let box: Box?
    var image: String?
}

// Vision keeps the image embedding on the *request*. One live embedding, one
// handler, never mutate a request while perform() is suspended. A reset during
// inference invalidates its result rather than resurrecting the old cache.
actor SelectionEngine {
    private final class Frame {
        let id: String
        let image: CGImage
        let handler: ImageRequestHandler
        init(id: String, payload: String) throws {
            self.id = id
            let data = try Wire.decode(payload).data
            let (source, _) = try Wire.source(data)
            image = try Wire.image(from: source, edge: 2048)
            handler = ImageRequestHandler(image, orientation: .up)
        }
    }

    @available(macOS 27, iOS 27, *)
    private final class Prompt {
        let request: GenerateIterativeSegmentationRequest
        let box: Analysis.Box?
        var points: [Analysis.Point] = []

        init(_ input: Analysis) throws {
            box = input.box
            if let box {
                request = GenerateIterativeSegmentationRequest(seedBox: box.normalized)
            } else {
                guard let seed = input.points?.first, seed.sign == 1 else {
                    throw PeelError("Start with a positive point or a box.")
                }
                request = GenerateIterativeSegmentationRequest(seedPoint: seed.normalized)
                points = [seed]
            }
            request.qualityLevel = .fast
        }

        func append(_ point: Analysis.Point) throws {
            if point.sign == 1 { try request.addIncludedPoint(point.normalized) }
            else { try request.addExcludedPoint(point.normalized) }
            points.append(point)
        }
    }

    static var supportsVision: Bool {
        if #available(macOS 27, iOS 27, *) { return true }
        return false
    }
    #if PEELROOM_POCKET
    static let supportsPocket = PocketPicker.available(in: .main)
    private let pocket = PocketPicker()
    private var expiry: Task<Void, Never>?

    private func unloadIfIdle() {
        guard !Task.isCancelled else { return }
        pocket.reset()
        expiry = nil
    }
    #else
    static let supportsPocket = false
    #endif
    static var preferred: String {
        if supportsPocket, !supportsVision || ProcessInfo.processInfo.environment["PEELROOM_PICKER"] == "pocket" {
            return "pocket"
        }
        return supportsVision ? "vision" : "none"
    }

    private var frame: Frame?
    private var prompt: AnyObject? // Prompt requires OS 27.
    private var busy = false
    private var waiting: CheckedContinuation<Void, Error>?
    private var generation = 0

    func reset(keepModels: Bool = false) {
        generation &+= 1
        waiting?.resume(throwing: PeelError("Selection cancelled."))
        waiting = nil
        frame = nil
        prompt = nil
        #if PEELROOM_POCKET
        expiry?.cancel()
        expiry = nil
        if pocket.reset(keepModels: keepModels) {
            // Briefly reuse only the loaded models when the next pick follows a
            // lift. Backgrounding, pressure and explicit cancellation unload now.
            expiry = Task { [weak self] in
                do { try await Task.sleep(for: .seconds(6)) } catch { return }
                await self?.unloadIfIdle()
            }
        }
        #endif
    }

    func analyze(_ input: Analysis) async throws -> [String] {
        // Each call carries the full prompt. If the user taps faster than
        // inference, retain only the newest waiting preview, never a backlog.
        let token = generation
        if busy {
            try await withCheckedThrowingContinuation { continuation in
                waiting?.resume(throwing: PeelError("A newer selection replaced this preview."))
                waiting = continuation
            }
        }
        busy = true
        defer {
            if let next = waiting { waiting = nil; next.resume() }
            else { busy = false }
        }
        guard token == generation else { throw PeelError("Selection cancelled.") }
        if let payload = input.image {
            prompt = nil
            frame = nil
            frame = try Frame(id: input.sourceId, payload: payload)
        }
        guard let frame, frame.id == input.sourceId else { throw PeelError("Source image needed.") }
        let mask: CGImage
        switch input.kind {
        case "foreground":
            prompt = nil
            let candidates = try await foreground(frame, alternatives: input.alternatives == true)
            guard token == generation else { throw PeelError("Selection cancelled.") }
            return candidates
        case "segment":
            switch input.picker ?? Self.preferred {
            #if PEELROOM_POCKET
            case "pocket":
                expiry?.cancel()
                expiry = nil
                prompt = nil
                let points = (input.points ?? []).map { (x: $0.x, y: $0.y, sign: $0.sign) }
                let region = input.box.map { CGRect(x: $0.x, y: $0.y, width: $0.w, height: $0.h) }
                mask = try pocket.predict(image: frame.image, sourceID: frame.id, points: points, box: region)
            #endif
            case "vision":
                guard #available(macOS 27, iOS 27, *) else {
                    throw PeelError("Interactive Vision selection requires iOS or macOS 27.")
                }
                #if PEELROOM_POCKET
                pocket.reset()
                #endif
                mask = try await segment(frame, input)
            default:
                throw PeelError("This local picker isn't available. Use a brush or the color wand.")
            }
        default: throw PeelError("Unknown selection mode.")
        }
        guard token == generation else { throw PeelError("Selection cancelled.") }
        return [try grayscale(mask, for: frame.image)]
    }

    @available(macOS 27, iOS 27, *)
    private func segment(_ frame: Frame, _ input: Analysis) async throws -> CGImage {
        let points = input.points ?? []
        guard points.allSatisfy(\.valid), input.box?.valid != false else {
            throw PeelError("Supply normalized points with sign +1 or −1 and a box inside the image.")
        }
        let active: Prompt
        let fresh: Bool
        if let old = prompt as? Prompt, old.box == input.box, points.starts(with: old.points) {
            active = old
            fresh = false
        } else {
            prompt = nil
            active = try Prompt(input)
            fresh = true
        }
        prompt = active
        do {
            switch await active.request.assetStatus {
            case .ready: break
            case .notReady, .downloading:
                do { try await active.request.downloadAssets() }
                catch { throw PeelError("Vision couldn’t prepare its on-device model. Check your connection and storage, then retry.") }
            case .error(let error):
                throw PeelError("Vision model unavailable: " + error.localizedDescription)
            @unknown default: throw PeelError("The Vision model isn’t available on this device.")
            }
            guard active === prompt else { throw PeelError("Selection cancelled.") }
            // A cold batch is not equivalent to adding all hints up front:
            // Vision needs the seed mask before its first refinement. Replay
            // each missing step so recipes and undo follow the live tap path.
            var result: PixelBufferObservation?
            let remaining = points.dropFirst(active.points.count)
            if fresh || remaining.isEmpty {
                result = try await frame.handler.perform(active.request)
            }
            for point in remaining {
                guard active === prompt else { throw PeelError("Selection cancelled.") }
                try active.append(point)
                result = try await frame.handler.perform(active.request)
            }
            if input.quality == "accurate" {
                guard active === prompt else { throw PeelError("Selection cancelled.") }
                active.request.qualityLevel = .accurate
                defer { active.request.qualityLevel = .fast }
                result = try await frame.handler.perform(active.request)
            }
            guard let result else { throw PeelError("No selection found. Try a different point or box.") }
            return try result.cgImage
        } catch {
            prompt = nil
            throw error
        }
    }

    private func foreground(_ frame: Frame, alternatives: Bool) async throws -> [String] {
        guard let result = try await frame.handler.perform(GenerateForegroundInstanceMaskRequest()),
              !result.allInstances.isEmpty else { throw PeelError("No foreground subjects found.") }
        let context = CIContext()
        func make(_ indices: IndexSet) throws -> String {
            let buffer = try result.generateScaledMask(for: indices, scaledToImageFrom: frame.handler)
            let ci = CIImage(cvPixelBuffer: buffer)
            guard let cg = context.createCGImage(ci, from: ci.extent, format: .L8,
                                                colorSpace: CGColorSpaceCreateDeviceGray()) else {
                throw PeelError("Couldn’t read the foreground mask.")
            }
            return try grayscale(cg, for: frame.image)
        }
        // The complete group remains the default on Apple. Keep a few
        // separate objects for a no-recompute choice, not a frame per person.
        var masks = [try make(result.allInstances)]
        if alternatives, result.allInstances.count > 1 {
            for id in result.allInstances.prefix(3) {
                if let part = try? make(IndexSet(integer: id)) { masks.append(part) }
            }
        }
        return masks
    }

    // Fast masks are square, even for panoramas. Resample once, without a
    // vertical flip or letterbox, to opaque coverage in upright source space.
    private func grayscale(_ mask: CGImage, for image: CGImage) throws -> String {
        let w = image.width, h = image.height
        guard let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w,
                                      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue),
              let bytes = context.data?.assumingMemoryBound(to: UInt8.self) else {
            throw PeelError("Insufficient space for the selection mask.")
        }
        context.interpolationQuality = .high
        context.draw(mask, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard UnsafeBufferPointer(start: bytes, count: w * h).contains(where: { $0 > 0 }),
              let output = context.makeImage() else { throw PeelError("Nothing selected.") }
        return try Wire.png(output)
    }
}
