import Core
import Foundation

/// The HTML of pages and messages, kept to open without a connection. Its setup has to match the scripts it loads, so all of them
/// are saved again when the server has a new version.
nonisolated enum SavedPages {
    struct Page: Hashable, Sendable {
        var key: String
        /// Part of a page an agent published, or else of a message. Each is served from its own origin.
        var isArtifact: Bool
        var origin: URL { isArtifact ? AppEnvironment.artifactURL : AppEnvironment.cardURL }
        fileprivate var name: String { FileCache.name("\(isArtifact) \(key)") }
    }
    /// Stands in for one that isn't.
    static let missing = "This isn’t saved here. It opens once you’re back online."
    private static let assets = ["theme.js", "theme.css", "blocks.js"]
    private static let version = "version"
    private static func folder(of space: String) -> URL { FileCache.folder(of: space).appending(path: "pages", directoryHint: .isDirectory) }

    /// Keeps these ready, and drops the ones nobody needs any more.
    @concurrent static func save(_ pages: [Page], space: String, api: API) async throws {
        let folder = folder(of: space), files = FileManager.default
        // The web app's build names the version of everything the server ships.
        let current = try await api.publicFile(AppEnvironment.apiURL.appending(path: "_app/version.json"))
        if (try? Data(contentsOf: folder.appending(path: version))) != current {
            try? files.removeItem(at: folder)
            try FileCache.write(current, to: folder.appending(path: version))
        }
        func keep(_ name: String, _ address: String, on origin: URL) async throws {
            let location = folder.appending(path: name)
            guard !files.fileExists(atPath: location.path), let url = URL(string: origin.absoluteString + address) else { return }
            do { try FileCache.write(try await api.publicFile(url), to: location) } catch is Failure { /* It is gone. The others may not be. */ }
        }
        for name in assets { try await keep(name, "/" + name, on: AppEnvironment.artifactURL) }
        for page in pages { try await keep(page.name, "/api/page/\(escaped(page.key))?copy", on: page.origin) }
        let wanted = Set(pages.map(\.name) + assets + [version])
        for name in (try? files.contentsOfDirectory(atPath: folder.path)) ?? [] where !wanted.contains(name) { try? files.removeItem(at: folder.appending(path: name)) }
    }

    /// The whole page as one document, if this phone has it.
    @concurrent static func open(_ page: Page, space: String, script: SharedScript) async -> String? {
        let read = { (name: String) in try? String(contentsOf: folder(of: space).appending(path: name), encoding: .utf8) }
        guard let copy = read(page.name), let theme = read(assets[0]), let style = read(assets[1]), let blocks = read(assets[2]) else { return nil }
        return script.standalone(copy, with: .init(script: theme, style: style, blocks: blocks))
    }
}
