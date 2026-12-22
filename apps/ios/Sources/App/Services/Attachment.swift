import Core
import Foundation
import UniformTypeIdentifiers

/// A file waiting to be sent, copied into this app's temporary folder so it outlives the picker or clipboard it came from.
nonisolated struct Attachment: Identifiable, Hashable, Sendable {
    let id = UUID()
    var name: String
    var type: String
    var size: Int
    var url: URL
    var ref: FileRef { FileRef(key: "", name: name, size: size, type: type) }

    init?(copying source: URL) {
        let scoped = source.startAccessingSecurityScopedResource()
        defer { if scoped { source.stopAccessingSecurityScopedResource() } }
        let type = UTType(filenameExtension: source.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        self.init(name: source.lastPathComponent, type: type) { try FileManager.default.copyItem(at: source, to: $0) }
    }
    init?(data: Data, name: String, type: String) {
        self.init(name: name, type: type) { try data.write(to: $0) }
    }
    private init?(name: String, type: String, write: (URL) throws -> Void) {
        let folder = URL.temporaryDirectory.appending(path: "outgoing-" + UUID().uuidString)
        url = folder.appending(path: name)
        self.name = name
        self.type = type
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try write(url)
            size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        } catch { return nil }
    }
    func remove() { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
}
