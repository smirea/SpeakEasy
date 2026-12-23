import Foundation

// Rules about messages that run for every row or every sync, so they live here instead of behind the script bridge.

extension Message {
    public var excerpt: Quote {
        let source = deleted ? "" : [text, card?.title, files.first?.name].compactMap(\.self).first { !$0.isEmpty } ?? ""
        return Quote(seq: seq, author: author, text: String(source.prefix(160)), deleted: deleted)
    }

    public func canDelete(as member: Member, isAdmin: Bool) -> Bool {
        if deleted { return false }
        if author == member.id { return true }
        guard !member.isAgent else { return false }
        return isAdmin || (origin == .agent && quote?.author == member.id)
    }

    /// Whether this message continues the one above it, so it shows neither an avatar nor a name.
    public func continues(_ previous: Message?, calendar: Calendar = .current) -> Bool {
        guard let previous, !previous.deleted, !deleted, edited == nil, origin != .email else { return false }
        return previous.author == author && previous.origin == origin && at - previous.at < 180_000
            && (previous.threadSummary?.count ?? 0) == 0 && quote == nil && calendar.isDate(date, inSameDayAs: previous.date)
    }
}

/// Adds changed messages to the loaded ones and refreshes every quote of them. A change at or before `since` that isn't
/// loaded only refreshes quotes: adding it would move the history cursor across a gap.
public func merge(_ previous: [Message], _ changes: [Message], since: Int = 0) -> [Message] {
    guard !changes.isEmpty else { return previous }
    var items = Dictionary(previous.map { ($0.seq, $0) }, uniquingKeysWith: { $1 })
    var older: [Int: Message] = [:]
    for message in changes {
        if message.seq <= since && items[message.seq] == nil { older[message.seq] = message } else { items[message.seq] = message }
    }
    return items.values.sorted { $0.seq < $1.seq }.map { message in
        guard let quote = message.quote, let parent = items[quote.seq] ?? older[quote.seq], parent.excerpt != quote else { return message }
        var next = message
        next.quote = parent.excerpt
        return next
    }
}

/// The agents to show under a message: those answering it, and the most telling one per agent from its closed thread.
public func footerProgress(direct: [AgentProgress], nested: [AgentProgress]) -> [AgentProgress] {
    func rank(_ progress: AgentProgress) -> (Int, Double, Int) {
        let state = !progress.text.isEmpty ? 3 : progress.startedAt != nil ? 2 : progress.phase == "retrying" ? 1 : 0
        return (state, progress.updatedAt ?? 0, progress.reply)
    }
    let shown = Set(direct.map(\.agent))
    let best = Dictionary(grouping: nested.filter { !shown.contains($0.agent) }, by: \.agent)
        .compactMap { $0.value.max { rank($0) < rank($1) } }
    return direct + best.sorted { $0.agent < $1.agent }
}

public func listNames(_ names: [String]) -> String {
    switch names.count {
    case 0: ""
    case 1: names[0]
    case 2: "\(names[0]) and \(names[1])"
    case 3: "\(names[0]), \(names[1]) and \(names[2])"
    default: "\(names[0]), \(names[1]) and \(names.count - 2) others"
    }
}

extension Channel {
    public var isDirect: Bool { dm != nil }

    public func title(_ members: [Member]) -> String {
        guard let dm else { return name }
        return dm.map { id in members.first { $0.id == id }?.name ?? "Agent" }.joined(separator: " & ")
    }

    public func path(slug: String, members: [Member]) -> String {
        let segments = dm.map { ["dm"] + $0.map { id in members.first { $0.id == id }?.handle ?? id }.sorted() } ?? [name]
        return "/" + ([slug] + segments).map(encodeSegment).joined(separator: "/")
    }
}

func encodeSegment(_ text: String) -> String {
    var allowed = CharacterSet.alphanumerics
    allowed.insert(charactersIn: "-_.!~*'()")
    return text.addingPercentEncoding(withAllowedCharacters: allowed) ?? text
}

/// A link into a workspace: a channel, a message, a page, the lists, or the itinerary.
public struct RoomLink: Hashable, Sendable {
    public var slug: String
    public var channelPath = ""
    public var message: Int?
    public var thread: Int?
    public var page: String?
    public var isLists = false
    public var isItinerary = false
    /// The list or item to open at.
    public var listTarget: String?

    public init?(_ url: URL, origin: URL) {
        guard url.scheme == origin.scheme, url.host() == origin.host(), url.port == origin.port else { return nil }
        let segments = url.pathComponents.filter { $0 != "/" }
        guard let slug = segments.first, slug != "api" else { return nil }
        self.slug = slug.precomposedStringWithCompatibilityMapping.lowercased()
        let query = URLComponents(url: url, resolvingAgainstBaseURL: true)?.queryItems ?? []
        func id(_ name: String) -> String? { query.first { $0.name == name }?.value.flatMap { Self.isID($0) ? $0 : nil } }
        func number(_ name: String) -> Int? { query.first { $0.name == name }?.value.flatMap(Int.init).flatMap { $0 > 0 ? $0 : nil } }
        if let target = id("item") ?? id("list") {
            isLists = true
            listTarget = target
        } else if query.contains(where: { $0.name == "itinerary" }) {
            isItinerary = true
        } else if segments.dropFirst().first == "-" {
            guard segments.count >= 3, ["lists", "itinerary"].contains(segments[2]) else { return nil }
            isLists = segments[2] == "lists"
            isItinerary = !isLists
            listTarget = segments.count > 3 && Self.isID(segments[3]) ? segments[3] : nil
        } else {
            channelPath = segments.dropFirst().joined(separator: "/")
            message = number("m")
            thread = number("thread")
            page = id("page")
        }
    }
    public static func isID(_ text: String) -> Bool {
        text.count == 16 && text.allSatisfy { $0.isASCII && $0.isHexDigit && !$0.isUppercase }
    }

    public func channel(in channels: [Channel], members: [Member]) -> Channel? {
        let name = channelPath.precomposedStringWithCanonicalMapping.lowercased()
        let parts = name.split(separator: "/").map(String.init)
        guard parts.count == 3, parts[0] == "dm" else {
            return channels.first { $0.dm == nil && $0.name == name } ?? channels.first { $0.aliases?.contains(name) == true }
        }
        let pair = parts.dropFirst().compactMap { handle in
            members.first { $0.handle == handle || $0.aliases?.contains(handle) == true }?.id
        }
        guard pair.count == 2, pair[0] != pair[1] else { return nil }
        return channels.first { $0.dm.map { dm in pair.allSatisfy(dm.contains) } ?? false }
    }
}
