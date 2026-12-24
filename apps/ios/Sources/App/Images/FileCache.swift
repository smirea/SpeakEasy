import CryptoKit
import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Files a workspace serves. Each address names its content, so a copy here never goes stale; iOS may clear them.
nonisolated enum FileCache {
    private static let folder = URL.cachesDirectory.appending(path: "files", directoryHint: .isDirectory)
    private nonisolated(unsafe) static let images: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.totalCostLimit = 160 * 1024 * 1024
        return cache
    }()

    /// Each workspace has its own, so its files go when the person leaves it.
    static func folder(of space: String) -> URL { folder.appending(path: space, directoryHint: .isDirectory) }
    static func name(_ path: String) -> String { SHA256.hash(data: Data(path.utf8)).map { String(format: "%02x", $0) }.joined() }
    /// Every path starts with `w/<workspace>/`.
    private static func location(_ path: String) -> URL {
        folder(of: String(path.split(separator: "/").dropFirst().first ?? "")).appending(path: name(path))
    }
    static func write(_ data: Data, to location: URL) throws {
        try FileManager.default.createDirectory(at: location.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: location, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// The local copy of `path`, downloaded once.
    @concurrent static func file(_ path: String, api: API) async throws -> URL {
        let location = location(path)
        if FileManager.default.fileExists(atPath: location.path) { return location }
        let (data, _) = try await api.load(api.request(path))
        try write(data, to: location)
        return location
    }
    /// A copy under its own name, for sharing, previews and players that go by the extension.
    @concurrent static func named(_ name: String, path: String, api: API) async throws -> URL {
        let source = try await file(path, api: api)
        let folder = URL.temporaryDirectory.appending(path: "shared-" + source.lastPathComponent)
        let target = folder.appending(path: name.replacing("/", with: "-"))
        if !FileManager.default.fileExists(atPath: target.path) {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: source, to: target)
        }
        return target
    }

    /// The same for a picture, whose address doesn't say what kind it is.
    @concurrent static func photo(_ name: String, path: String, api: API) async throws -> URL {
        let source = try await file(path, api: api)
        let type = CGImageSourceCreateWithURL(source as CFURL, nil).flatMap(CGImageSourceGetType).flatMap { UTType($0 as String)?.preferredFilenameExtension }
        return try await named("\(name).\(type ?? "jpeg")", path: path, api: api)
    }

    static func ready(_ path: String, pixels: Int) -> UIImage? { images.object(forKey: "\(pixels) \(path)" as NSString) }
    /// Decodes at the size it is shown, off the main thread, so a phone photo never costs its full resolution.
    @concurrent static func image(_ path: String, pixels: Int, api: API) async throws -> UIImage {
        if let image = ready(path, pixels: pixels) { return image }
        let location = try await file(path, api: api)
        guard let image = await decoded(location, pixels: pixels) else { throw URLError(.cannotDecodeContentData) }
        images.setObject(image, forKey: "\(pixels) \(path)" as NSString, cost: Int(image.size.width * image.size.height * image.scale * image.scale * 4))
        return image
    }
    /// A few pictures at a time, on threads of their own. iOS decodes AVIF in software where the chip can't, and waits for more
    /// threads while it does. A page of photos decoded on Swift's shared threads took all of them, and nothing loaded again.
    private static let decoder: OperationQueue = {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 3
        queue.qualityOfService = .userInitiated
        return queue
    }()
    private static func decoded(_ location: URL, pixels: Int) async -> UIImage? {
        await withCheckedContinuation { done in decoder.addOperation { done.resume(returning: thumbnail(location, pixels: pixels)) } }
    }
    static func thumbnail(_ location: URL, pixels: Int) -> UIImage? {
        guard let source = CGImageSourceCreateWithURL(location as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                  kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                  kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: pixels,
              ] as CFDictionary) else { return nil }
        return UIImage(cgImage: image)
    }
    static func erase(space: String? = nil) {
        images.removeAllObjects()
        try? FileManager.default.removeItem(at: space.map(folder(of:)) ?? folder)
    }
}

/// How tall things turned out, so a message keeps its height while it loads again.
enum Sizes {
    private static var ratios: [String: Double] = Store.read("sizes") ?? [:]
    static func ratio(_ key: String) -> Double? { ratios[key] }
    static func remember(_ ratio: Double, for key: String) {
        guard ratio.isFinite, ratios[key] != ratio else { return }
        if ratios.count > 800 { ratios.removeAll() }
        ratios[key] = ratio
        Store.write("sizes", ratios)
    }
}
