import Core
import Foundation
import Observation

/// What the pages linked in messages are about. The server fetches them, so a link never contacts its site from this phone.
@Observable final class Previews {
    static let shared = Previews()
    private nonisolated struct Entry: Codable, Sendable { var preview: LinkPreview? }
    private var entries: [String: Entry] = Store.read("previews") ?? [:]
    @ObservationIgnored private var loading: Set<String> = []

    private func key(_ href: String) -> String { String(href.prefix { $0 != "#" }) }
    func preview(_ href: String) -> LinkPreview? {
        entries[key(href)]?.preview ?? entries[key(href) + "/"]?.preview
    }
    func erase() { entries = [:] }
    func load(_ href: String, room: Room) async {
        let key = key(href)
        guard entries[key] == nil, loading.insert(key).inserted else { return }
        defer { loading.remove(key) }
        let preview: LinkPreview?
        do { preview = try await room.call("preview?url=\(escaped(key))") } catch { return }
        if entries.count > 300 { entries = [:] }
        entries[key] = Entry(preview: preview)
        Store.write("previews", entries)
    }
}
