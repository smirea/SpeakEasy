import Foundation

// The contracts in `packages/shared/src/index.ts` and `trip.ts`. An installed app can be older than the server, so
// values that grow over time are open sets of strings: one unknown vote must never reject a whole sync.

public protocol OpenValue: RawRepresentable, Codable, Hashable, Sendable, ExpressibleByStringLiteral where RawValue == String {
    init(rawValue: String)
}
extension OpenValue {
    public init(stringLiteral value: String) { self.init(rawValue: value) }
}

public struct Origin: OpenValue {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let human: Self = "human", agent: Self = "agent", email: Self = "email", webhook: Self = "webhook"
    /// Mail and webhooks post through a member but were not typed by them.
    public var isExternal: Bool { self == .email || self == .webhook }
}

public struct VoteLevel: OpenValue {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let all: [Self] = ["no", "willing", "interested", "want", "must"]
    public var label: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

public struct ItemState: OpenValue {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let idea: Self = "idea", pick: Self = "pick", backup: Self = "backup"
    public var label: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

public struct Identity: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var email: String
}

public struct Space: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var slug: String
    /// Former URL slugs, so old links still open it until another workspace takes them.
    public var aliases: [String]?
    /// The file key of its picture, served by the workspace itself.
    public var icon: String?
    /// Who made it, and so runs it.
    public var admin: String?
    public init(id: String, name: String, slug: String, aliases: [String]? = nil) {
        self.id = id
        self.name = name
        self.slug = slug
        self.aliases = aliases
    }
    public func hasSlug(_ value: String) -> Bool {
        let target = value.precomposedStringWithCompatibilityMapping.lowercased()
        return slug == target || aliases?.contains(target) == true
    }
}

public extension Collection where Element == Space {
    func space(forSlug value: String) -> Space? {
        let target = value.precomposedStringWithCompatibilityMapping.lowercased()
        return first { $0.slug == target } ?? first { $0.aliases?.contains(target) == true }
    }
}

public struct Session: Codable, Sendable {
    public struct Local: Codable, Sendable {
        /// Who a fresh start signs in as.
        public var person: String
    }
    public var user: Identity?
    public var role: String?
    public var spaces: [Space]
    public var setup: Bool
    public var editUrl: String?
    public var local: Local?
    public var invite: Space?
    public var opened: String?
    /// The owner of this installation, who is an admin of every workspace and can delete them.
    public var isOwner: Bool { role == "stefan" }
}

public struct Member: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var handle: String
    public var aliases: [String]?
    public var kind: String
    public var avatar: String?
    /// No longer in the workspace. Still listed, because their messages stay.
    public var removed: Bool?
    public var isAgent: Bool { kind == "agent" }

    public init(id: String, name: String, handle: String, kind: String = "human", avatar: String? = nil) {
        self.id = id
        self.name = name
        self.handle = handle
        self.kind = kind
        self.avatar = avatar
    }
}

public struct Channel: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    /// What it was called before, so old links still open it.
    public var aliases: [String]?
    public var description: String
    public var dm: [String]?
    public var last: Int
    public var read: Int
    public var unread: Int
    public var stopped: Bool
}

public struct FileRef: Codable, Hashable, Sendable {
    public var key: String
    public var name: String
    public var size: Int
    public var type: String
    public init(key: String, name: String, size: Int, type: String) {
        self.key = key
        self.name = name
        self.size = size
        self.type = type
    }
    public var mime: String { type.split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces).lowercased() } ?? "" }
    public var isImage: Bool { ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"].contains(mime) }
    public var isAudio: Bool { ["audio/mp4", "audio/webm", "audio/mpeg", "audio/ogg", "audio/wav"].contains(mime) }
}

public struct LinkPreview: Codable, Hashable, Sendable {
    public var title: String
    public var site: String
    public var description: String
    public var image: String?
}

public struct Quote: Codable, Hashable, Sendable {
    public var seq: Int
    public var author: String
    public var text: String
    public var deleted: Bool
}

public struct ThreadSummary: Codable, Hashable, Sendable {
    public var count: Int
    public var lastAt: Double
    public var lastSeq: Int
    public var authors: [String]
}

public struct Step: Codable, Hashable, Sendable {
    public var at: Double
    public var text: String
}

public struct Message: Codable, Hashable, Identifiable, Sendable {
    public struct Progress: Codable, Hashable, Sendable {
        public var startedAt: Double
        public var timeline: [Step]
    }
    public var seq: Int
    public var clientId: String
    public var channel: String
    public var author: String
    public var origin: Origin
    public var text: String
    public var at: Double
    public var edited: Double?
    /// The agent that last edited it for its author.
    public var editor: String?
    public var deleted: Bool
    public var quote: Quote?
    public var thread: Int?
    public var threadSummary: ThreadSummary?
    public var reactions: Reactions
    public var files: [FileRef]
    public var sender: String?
    public var html: String?
    public var progress: Progress?

    public var id: Int { seq }
    public var date: Date { Date(timeIntervalSince1970: at / 1000) }

    public init(seq: Int, clientId: String, channel: String, author: String, text: String, at: Double, quote: Quote? = nil,
                thread: Int? = nil, files: [FileRef] = [], origin: Origin = .human) {
        self.seq = seq
        self.clientId = clientId
        self.channel = channel
        self.author = author
        self.origin = origin
        self.text = text
        self.at = at
        deleted = false
        self.quote = quote
        self.thread = thread
        reactions = Reactions()
        self.files = files
    }
}

/// Reactions keep the order people added them in, which a Swift dictionary would lose.
public struct Reactions: Codable, Hashable, Sendable {
    public struct Entry: Hashable, Sendable {
        public var emoji: String
        public var members: [String]
    }
    public var entries: [Entry] = []
    public init() {}

    private struct Key: CodingKey {
        var stringValue: String
        var intValue: Int? { nil }
        init(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: Key.self)
        entries = try container.allKeys.map { Entry(emoji: $0.stringValue, members: try container.decode([String].self, forKey: $0)) }
            // JSON objects reach Swift unordered, so the most used comes first and ties keep one stable order.
            .sorted { ($1.members.count, $0.emoji) < ($0.members.count, $1.emoji) }
    }
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: Key.self)
        for entry in entries { try container.encode(entry.members, forKey: Key(stringValue: entry.emoji)) }
    }
}

public struct Emoji: Codable, Hashable, Sendable {
    public var name: String
    public var key: String
}

public struct Artifact: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var channel: String
    public var title: String
    public var version: Int
    public var author: String
    /// Who made the first version. Their owner can delete the page.
    public var creator: String?
    public var at: Double
    public var key: String
    public var date: Date { Date(timeIntervalSince1970: at / 1000) }
}

public struct WakeSource: OpenValue {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
}
/// What people pick per channel: whose messages, and of what kind. The same as `WakeFilter` in `packages/shared`.
public struct WakeFilter: Hashable, Sendable {
    public var isMine: Bool
    public var isEmails: Bool
    public init(isMine: Bool = false, isEmails: Bool = false) {
        self.isMine = isMine
        self.isEmails = isEmails
    }
    /// Nothing for a mix that only an agent could have set up.
    public init?(_ sources: [WakeSource]) {
        let all = [Self(), Self(isMine: true), Self(isEmails: true), Self(isMine: true, isEmails: true)]
        guard let match = all.first(where: { Set($0.sources) == Set(sources) }) else { return nil }
        self = match
    }
    public var sources: [WakeSource] {
        if isEmails { return [isMine ? "owner-email" : "email"] }
        return isMine ? ["owner"] : ["human", "agent", "email", "webhook"]
    }
}

public struct Integration: Codable, Hashable, Sendable {
    public var direct: Bool
    /// What wakes the agent in each channel without a mention.
    public var channels: [String: [WakeSource]]
    public var budget: Int
    public var agent: String
    public var owner: String
    public var paused: Bool
    public var used: Int
    public var waiting: [String]
    public var needsToken: Bool
    public var connected: Bool
    public var endpoint: String?
    public var lastError: String?
}

/// Which messages from people notify. "never" silences agents too.
public struct NotifyLevel: OpenValue {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let everything: Self = "all", mentions: Self = "mentions", never: Self = "never"
    public static let all: [Self] = [.everything, .mentions, .never]
    public var label: String { self == .everything ? "All messages" : rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}
public struct AgentNotify: OpenValue {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let mine: Self = "mine", never: Self = "never"
    public static let all: [Self] = [.mine, .never]
    public var label: String { self == .mine ? "For me" : "Never" }
}
/// What a channel does differently from the workspace. Nothing set follows it.
public struct NotifyRule: Codable, Hashable, Sendable {
    public var level: NotifyLevel?
    public var agents: AgentNotify?
    public init(level: NotifyLevel? = nil, agents: AgentNotify? = nil) {
        self.level = level
        self.agents = agents
    }
}

public struct Preferences: Codable, Hashable, Sendable {
    public struct Notify: Codable, Hashable, Sendable {
        public var level = NotifyLevel.everything
        public var agents = AgentNotify.mine
        public var sound = true
    }
    public var channelOrder: [String]?
    public var currency: String?
    public var distance: String?
    public var temperature: String?
    public var timeFormat: String?
    public var notify = Notify()
    public var channelNotify: [String: NotifyRule] = [:]
    public init() {}
}

public struct AgentProgress: Codable, Hashable, Sendable {
    public var agent: String
    public var channel: String
    public var reply: Int
    public var thread: Int?
    public var revision: Int
    public var phase: String
    public var timeline: [Step]
    public var startedAt: Double?
    public var updatedAt: Double?
    public var text: String
}

/// What an item's type asks about. A kind this app doesn't know yet still travels on to the shared rules untouched.
public enum DetailValue: Codable, Hashable, Sendable {
    case number(Double), text(String), choices([String])
    public init(from decoder: any Decoder) throws {
        let value = try decoder.singleValueContainer()
        if let number = try? value.decode(Double.self) { self = .number(number) }
        else if let text = try? value.decode(String.self) { self = .text(text) }
        else { self = .choices(try value.decode([String].self)) }
    }
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .number(let value): try container.encode(value)
        case .text(let value): try container.encode(value)
        case .choices(let value): try container.encode(value)
        }
    }
}

/// One time an item is on the itinerary. Dates and times are written as they are at the place itself.
public struct Plan: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var date: String
    public var end: String?
    public var time: String?
    public var endTime: String?
    public var confirmed: Bool?
    public var ref: String?
    /// What to know then, in Markdown.
    public var info: String?
    /// The time zones it starts and ends in, where someone said so. The place decides otherwise.
    public var zone: String?
    public var endZone: String?
    /// Warnings people are fine with, for as long as it stays where it is.
    public var ok: [String]?
    public var by: String
    public var at: Double
}
/// Something people need at hand for an item: a message, a file, a page or a link.
public struct ItemRef: Codable, Hashable, Sendable {
    public var message: Int?
    public var file: FileRef?
    public var page: String?
    public var href: String?
    public var label: String?
}
public struct PlanTimes: Codable, Hashable, Sendable {
    /// Only what changes. The shared rules work out the rest, such as when a moved stay ends.
    public struct Patch: Encodable, Hashable, Sendable {
        public var date: String
        public init(date: String) { self.date = date }
    }
    public var date: String
    public var end: String?
    public var time: String?
    public var endTime: String?
    public init(date: String, end: String? = nil, time: String? = nil, endTime: String? = nil) {
        self.date = date
        self.end = end
        self.time = time
        self.endTime = endTime
    }
}
extension Plan {
    public var times: PlanTimes {
        get { PlanTimes(date: date, end: end, time: time, endTime: endTime) }
        set { (date, end, time, endTime) = (newValue.date, newValue.end, newValue.time, newValue.endTime) }
    }
    /// One that was just made here, until the server answers with its own.
    public init(new times: PlanTimes, by: String) {
        self.init(id: "new", date: times.date, end: times.end, time: times.time, endTime: times.endTime, by: by, at: 0)
    }
}
public struct TripDates: Codable, Hashable, Sendable {
    public var start: String
    public var end: String
    public var startTime: String?
    public var endTime: String?
}
/// Who changed what. The itinerary and the lists each keep theirs, and the shared rules word both.
public struct TripChange: Codable, Hashable, Sendable {
    public var n: Int
    public var at: Double
    public var by: String
    public var action: String
    public var name: String?
    public var item: String?
    public var list: String?
    public var member: String?
    public var confirmed: Bool?
    public var before: String?
    public var after: String?
}

public struct ListItem: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    /// Workspace revision when the item was added. Orders items and drives the unread count.
    public var n: Int
    public var key: String
    public var name: String
    public var type: String?
    public var state: ItemState
    public var done: Bool?
    public var author: String
    public var at: Double
    public var source: String?
    public var manualFields: [String]?
    public var votes: [String: VoteLevel]
    public var href: String?
    public var photo: String?
    public var rating: Double?
    public var reviews: Int?
    public var price: Double?
    public var pricePerPerson: Double?
    public var currency: String?
    public var place: String?
    public var mapsUrl: String?
    public var lat: Double?
    public var lng: Double?
    public var details: [String: DetailValue]?
    public var extras: [[String]]?
    public var note: String?
    public var plans: [Plan]?
    /// Found by an agent and only mentioned so far. A vote, a plan or keeping it makes it a real item.
    public var suggested: Bool?
    /// Moved to the dumpster at the bottom of its list.
    public var trashed: Bool?
    public var photos: [String]?
    public var compactDescription: String?
    public var summary: String?
    public var quotes: [Quoted]?
    public var priceLevel: Int?
    public var open: [String: String]?
    public var priceFor: PriceFor?
    public var refs: [ItemRef]?
    /// The time zone of where it is.
    public var zone: String?
    public var origin: String?
    public var checked: Double?
    /// What the listing asked for before its price changed.
    public var was: Was?
    /// Where the group's votes balance, from "No" at 0 to "Must" at 1. `voteMean` says the same on the web, but a tap can't wait for it.
    public var wanted: Double? {
        let places = votes.values.compactMap(VoteLevel.all.firstIndex)
        return places.isEmpty ? nil : Double(places.reduce(0, +)) / Double(places.count * (VoteLevel.all.count - 1))
    }

    public struct Was: Codable, Hashable, Sendable {
        public var price: Double
        public var currency: String?
        public var at: Double
    }
    public struct Quoted: Codable, Hashable, Sendable {
        public var text: String
        public var by: String?
    }
    public struct PriceFor: Codable, Hashable, Sendable {
        public var from: String
        public var to: String
        public var guests: Int
    }
}

public struct TripList: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var kind: String
    public var trackDone: Bool?
    public var type: String?
    public var layout: String?
    public var items: [ListItem]
    public var picksOne: Bool { kind == "one" }
}

/// A change to the itinerary that someone suggests. Without a plan it adds the item, and without times it takes the plan off.
public struct Proposal: Codable, Hashable, Identifiable, Sendable {
    public struct Times: Codable, Hashable, Sendable {
        public var date: String
        public var end: String?
        public var time: String?
        public var endTime: String?
        public var ref: String?
        public var info: String?
        public var zone: String?
        public var endZone: String?
        public var times: PlanTimes { PlanTimes(date: date, end: end, time: time, endTime: endTime) }
    }
    public var id: String
    public var item: String
    public var plan: String?
    public var times: Times?
    public var note: String?
    public var option: String?
    public var by: String
    public var at: Double
}

public struct Trip: Codable, Hashable, Sendable {
    public var lists: [TripList]
    public var proposals: [Proposal]?
    public var seen: Int
    public var unlisted: [ListItem]?
    public var dates: TripDates?
    public var log: [TripChange]?
    public var listLog: [TripChange]?
    public var zone: String?
    /// The messages things on the trip point at, as they are now.
    public var messages: [Message]?

    public func item(_ id: String) -> (item: ListItem, list: TripList?)? {
        for list in lists { if let item = list.items.first(where: { $0.id == id }) { return (item, list) } }
        return unlisted?.first { $0.id == id }.map { ($0, nil) }
    }
}

public struct Rates: Codable, Hashable, Sendable {
    public var base: String
    public var rates: [String: Double]
    public var at: Double
}

public struct RoomState: Codable, Hashable, Sendable {
    public var me = ""
    public var seq = 0
    public var channels: [Channel] = []
    public var members: [Member] = []
    public var integrations: [Integration] = []
    public var progress: [AgentProgress] = []
    public var emoji: [Emoji] = []
    public var artifacts: [Artifact] = []
    public var preferences = Preferences()
    public var trip: Trip?
    /// Who chose what, by poll and then by the words of the choice. Missing from what older versions kept.
    public var polls: Polls?
    public init() {}
}
public typealias Polls = [String: [String: [String]]]
/// A choice someone tapped, on or off, that the server may not have yet.
public struct PollTap: Encodable, Identifiable, Sendable {
    public let id = UUID()
    public var poll: String
    public var choice: String
    public var on: Bool
    public var several: Bool
    public init(poll: String, choice: String, on: Bool, several: Bool) { (self.poll, self.choice, self.on, self.several) = (poll, choice, on, several) }
}

public struct Typing: Codable, Hashable, Sendable {
    public var member: String
    public var channel: String
    public var thread: Int?
    public var reply: Int?
}

public struct Participant: Codable, Hashable, Identifiable, Sendable {
    public var member: String
    public var peer: String
    public var muted: Bool
    public var id: String { peer }
}

public struct Huddle: Codable, Hashable, Sendable {
    public var id: String
    public var participants: [Participant]
    public var saving: Bool
    public var recorder: String?
    public var stoppedBy: String?
}

public struct Presence: Codable, Hashable, Sendable {
    public var now: Double?
    public var progress: [AgentProgress]?
    public var online: [String] = []
    public var huddles: [String: Huddle] = [:]
    public var activity: [String: [String: String]] = [:]
    public var typing: [Typing]?
    public init() {}
}

/// One half of a WebRTC negotiation: a session description or an ICE candidate.
public struct SignalData: Codable, Hashable, Sendable {
    public var type: String?
    public var sdp: String?
    public var candidate: String?
    public var sdpMid: String?
    public var sdpMLineIndex: Int?
    public var usernameFragment: String?
    public init(type: String, sdp: String) {
        self.type = type
        self.sdp = sdp
    }
    public init(candidate: String, sdpMid: String?, sdpMLineIndex: Int) {
        self.candidate = candidate
        self.sdpMid = sdpMid
        self.sdpMLineIndex = sdpMLineIndex
    }
}

/// What the workspace socket sends.
public enum ServerEvent: Sendable {
    public struct Sync: Codable, Sendable {
        public var type: String
        public var reset: Bool
        public var state: RoomState
        public var messages: [Message]
        public var isFirst: Bool { type == "sync" }
    }
    public struct Joined: Codable, Sendable {
        public var request: Int
        public var peer: String?
    }
    public struct Signal: Codable, Sendable {
        public var from: String
        public var to: String
        public var data: SignalData
    }
    case sync(Sync), presence(Presence), joined(Joined), signal(Signal)

    /// Nothing for an event this version of the app doesn't know.
    public init?(json: Data) throws {
        struct Kind: Decodable { var type: String }
        let decoder = JSONDecoder()
        switch try decoder.decode(Kind.self, from: json).type {
        case "sync", "change": self = .sync(try decoder.decode(Sync.self, from: json))
        case "presence": self = .presence(try decoder.decode(Presence.self, from: json))
        case "joined": self = .joined(try decoder.decode(Joined.self, from: json))
        case "signal": self = .signal(try decoder.decode(Signal.self, from: json))
        default: return nil
        }
    }
}

public enum Limits {
    /// The largest custom emoji the server takes, and the kinds of image it can be.
    public static let emoji = 2 * 1024 * 1024
    public static let emojiTypes = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]
    public static let history = 50
    public static let text = 16000
    public static let file = 20 * 1024 * 1024
    public static let files = 10
    public static let huddleReconnect: TimeInterval = 20
    public static let typingRefresh: TimeInterval = 2.5
    public static let typingIdle: TimeInterval = 3.5
}
