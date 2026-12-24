import Foundation
import JavaScriptCore

/// One styled piece of a line. `Shared/native.ts` builds these from Markdown.
public struct Inline: Decodable, Hashable, Sendable {
    public enum Kind: String, Decodable, Sendable { case text, mention, channel, message, emoji, unit, image }
    public struct Row: Decodable, Hashable, Sendable {
        public var code: String
        public var text: String
    }
    public var kind: Kind
    public var text: String
    public var bold: Bool?
    public var italic: Bool?
    public var strike: Bool?
    public var code: Bool?
    public var href: String?
    /// The link shows its own address, so a page title can take its place.
    public var bare: Bool?
    public var id: String?
    public var seq: Int?
    public var thread: Int?
    public var path: String?
    public var rows: [Row]?
    public var active: String?

    public init(kind: Kind, text: String) { (self.kind, self.text) = (kind, text) }
}

public struct Block: Decodable, Hashable, Sendable {
    public enum Kind: String, Decodable, Sendable { case paragraph, heading, code, quote, callout, numbers, terms, list, bill, choices, records, rule }
    public struct Item: Decodable, Hashable, Sendable {
        public var checked: Bool?
        public var blocks: [Block]
    }
    /// A key number over what it counts.
    public struct Number: Decodable, Hashable, Sendable {
        public var value: [Inline]
        public var label: [Inline]
    }
    /// One cell. `rest` is what it says after its amount.
    public struct Cell: Decodable, Hashable, Sendable {
        public var value: [Inline]
        public var rest: [Inline]?
        /// It is in a column that takes sentences.
        public var long: Bool?
        public init(value: [Inline]) { self.value = value }
    }
    public var kind: Kind
    public var inline: [Inline]?
    public var level: Int?
    public var text: String?
    public var language: String?
    public var blocks: [Block]?
    public var start: Int?
    public var items: [Item]?
    /// Key numbers, or names with their facts.
    public var numbers: [Number]?
    /// A table, with its head first. Which row or column counts as what is only set where the shared rules found one.
    public var cells: [[Cell]]?
    public var total: Int?
    public var shares: [Double?]?
    public var pick: Int?
    public var verdict: Int?
    /// How wide it has to be for names and facts to stand side by side. Named facts without it never do.
    public var need: Double?
    /// The least a choice takes once its facts have their names above them.
    public var each: Double?
    /// Columns that line up at their end.
    public var amounts: [Int]?
    /// Short values that keep their columns and scroll sideways.
    public var grid: Bool?
    /// What a callout is: `note`, `tip`, `important`, `warning` or `caution`.
    public var tone: String?
    public var title: String?
    public var folds: Bool?
    /// It starts unfolded.
    public var open: Bool?
}

/// The items of a list from top to bottom, by ID.
public struct ListOrder: Codable, Hashable, Sendable {
    public var items: [String]
    /// What agents only mentioned.
    public var suggested: [String]
    /// What people moved to the dumpster at the bottom of the list.
    public var trashed: [String]
    public init(items: [String] = [], suggested: [String] = [], trashed: [String] = []) {
        self.items = items
        self.suggested = suggested
        self.trashed = trashed
    }
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        items = try container.decodeIfPresent([String].self, forKey: .items) ?? []
        suggested = try container.decodeIfPresent([String].self, forKey: .suggested) ?? []
        trashed = try container.decodeIfPresent([String].self, forKey: .trashed) ?? []
    }
}

/// What the lists screen shows that needs a rule: order, status, prices, places and units.
public struct ListsView: Decodable, Hashable, Sendable {
    public struct Units: Decodable, Hashable, Sendable {
        public var currency: Bool
        public var distance: Bool
        public var temperature: Bool
        public var timeFormat: Bool
        public var any: Bool { currency || distance || temperature || timeFormat }
    }
    public struct Fresh: Decodable, Hashable, Sendable {
        public var item: String
        public var list: String
    }
    public struct Status: Decodable, Hashable, Sendable {
        public var settled: Bool
        public var text: String
        public var picked: String?
    }
    public struct List: Decodable, Hashable, Identifiable, Sendable {
        public var id: String
        /// The SF Symbol of what is on it.
        public var symbol: String
        public var status: Status
        public var items: [LiveDocument.Row]
    }
    public var units: Units
    public var currencies: [String]
    public var fresh: [Fresh]
    public var changes: [Change]
    public var lists: [List]
}

/// What one person changed in a row on the itinerary or the lists.
public struct Change: Decodable, Hashable, Identifiable, Sendable {
    public var id: Int
    public var by: String
    public var at: Double
    public var lines: [String]
}

/// Something attached to an item, ready to show.
public struct ItemRefView: Decodable, Hashable, Identifiable, Sendable {
    public enum Kind: String, Decodable, Sendable { case email, message, image, file, page, link }
    public var key: String
    public var kind: Kind
    public var title: String
    /// Who it is from, or which site it is on.
    public var from: String?
    public var message: Message?
    /// What an email says below its subject.
    public var letter: [Inline]?
    public var file: FileRef?
    public var page: String?
    public var href: String?
    public var id: String { key }
}
/// One line of an item's history.
public struct ItemChange: Decodable, Hashable, Sendable {
    public var by: String
    public var at: Double
    public var text: String
}
/// The date and time where people are on the trip, or else here.
public struct TripClock: Decodable, Hashable, Sendable {
    public var date: String
    public var time: String
}

/// The itinerary as the shared rules order and word it.
public struct ItineraryView: Decodable, Hashable, Sendable {
    public struct Dates: Decodable, Hashable, Sendable {
        public var start: String
        public var end: String
        public var startTime: String?
        public var endTime: String?
        public var title: String
        public var length: String
    }
    public struct Entry: Decodable, Hashable, Identifiable, Sendable {
        public var item: String
        public var plan: String
        public var name: String
        public var symbol: String
        public var confirmed: Bool
        public var id: String { plan }
    }
    public struct Row: Decodable, Hashable, Identifiable, Sendable {
        public var id: String
        public var item: String
        public var plan: String
        public var name: String
        public var symbol: String
        public var confirmed: Bool
        public var label: String
        public var time: String
        /// Something that carries on from before, which matters less than what is new that day.
        public var quiet: Bool
        public var movable: Bool
        /// What it says on its day, and its pin.
        public var shown: LiveDocument.Row
        public var rivals: [Row]
        /// Its warnings as the server knows them.
        public var unsure: [String]
        /// What a proposal can be taken together with, or is an alternative to.
        public var group: String?
        public var choice: String?
    }
    public struct Day: Decodable, Hashable, Identifiable, Sendable {
        public var date: String
        /// Set where the clock changes from the day before, such as `Tokyo time`.
        public var zone: String?
        public var weekday: String
        public var month: String
        public var day: Int
        public var isToday: Bool
        public var isPast: Bool
        public var outside: Bool
        public var usedLanes: Int
        public var rows: [Row]
        /// Ongoing located stays that stay pinned on this day's map.
        public var stayPins: [LiveDocument.Row]
        public var groups: [Group]
        public var choices: [Choice]
        public var isProposed: Bool
        /// One per event, true when it is confirmed.
        public var marks: [Bool]
        public var id: String { date }
    }
    /// What one person proposes to add on one day.
    public struct Group: Decodable, Hashable, Identifiable, Sendable {
        public var id: String
        public var by: String
        public var proposals: [String]
        public var names: [String]
    }
    /// Several ways to spend the same days, from one person.
    public struct Choice: Decodable, Hashable, Identifiable, Sendable {
        public struct Option: Decodable, Hashable, Identifiable, Sendable {
            public var name: String
            public var proposals: [String]
            public var id: String { name }
        }
        public var id: String
        public var by: String
        public var options: [Option]
    }
    /// Covers the days from `from` up to but not including `to`.
    public struct Bar: Decodable, Hashable, Identifiable, Sendable {
        public var item: String
        public var plan: String
        public var name: String
        public var kind: String
        public var label: String
        public var confirmed: Bool
        /// In days, with half a day where it starts or ends at a time, or meets another.
        public var from: Double
        public var to: Double
        public var others: Int
        public var id: String { plan }
    }
    public struct Lane: Decodable, Hashable, Sendable {
        public var bars: [Bar]
    }
    public var dates: Dates?
    /// What the clock there is to someone whose own is another one.
    public var clock: String?
    public var total: Int
    public var confirmed: Int
    public var today: [Row]
    public var days: [Day]
    public var lanes: [Lane]
    public var waiting: [LiveDocument.Row]
    public var changes: [Change]
}

/// What changes on the itinerary by the minute.
public struct ItineraryMoment: Decodable, Hashable, Sendable {
    public struct Next: Decodable, Hashable, Sendable {
        /// The row it is on its day.
        public var row: String
        /// The day it stands with.
        public var day: String
        public var plan: String
        /// How soon it is, and then the time it says.
        public var soon: String
        public var when: String
        /// The booking to show at the door.
        public var ref: String?
        public var info: [Block]?
        public var shown: LiveDocument.Row
    }
    /// What is still to come today and has a time.
    public struct Stop: Decodable, Hashable, Sendable {
        public var id: String
        public var name: String
        public var symbol: String
        /// `YYYY-MM-DDTHH:mm`, since something from last night can still be going.
        public var starts: String
        public var ends: String
        /// Whose clock those are by. Without one it is this phone's.
        public var zone: String?
        /// As the itinerary writes it, such as 19:30–20:30.
        public var time: String
        public var about: String
    }
    public var left: [Stop]
    public var next: Next?
}

/// A kind of thing a list or the itinerary holds.
public struct ItemKind: Decodable, Hashable, Identifiable, Sendable {
    public var id: String
    public var label: String
    public var symbol: String
    /// `nights`, `range` or `day`.
    public var span: String
    /// What something is when nobody said.
    public var isDefault: Bool
}

/// Runs `Shared/native.ts`, the rules the web app also uses for Markdown, mentions, units, prices and lists.
public final class SharedScript: @unchecked Sendable {
    public struct Context: Encodable, Equatable, Sendable {
        public var me: String
        public var origin: String
        public var slug: String
        public var aliases: [String]?
        public var members: [Member]
        public var channels: [Channel]
        public var emoji: [Emoji]
        public var preferences: Preferences
        public var rates: Rates?
        public var trip: Trip?
        public var polls: Polls
        public struct Page: Encodable, Equatable, Sendable { public var id: String; public var title: String }
        public var pages: [Page]
        public var ownZone: String
        public init(origin: String, slug: String, aliases: [String]? = nil, state: RoomState, rates: Rates?, ownZone: String = TimeZone.current.identifier) {
            self.ownZone = ownZone
            pages = state.artifacts.map { Page(id: $0.id, title: $0.title) }
            me = state.me
            self.origin = origin
            self.slug = slug
            self.aliases = aliases
            members = state.members
            channels = state.channels
            emoji = state.emoji
            preferences = state.preferences
            self.rates = rates
            trip = state.trip
            polls = state.polls ?? [:]
        }
    }
    public struct Span: Decodable, Sendable {
        public var start: Int
        public var end: Int
    }
    public struct EmojiSuggestion: Decodable, Hashable, Sendable {
        public enum Kind: String, Decodable, Sendable { case custom, standard }
        public var kind: Kind
        public var slug: String
        public var key: String?
        public var emoji: String?
    }
    public struct EmojiTrigger: Decodable, Hashable, Sendable {
        public var query: String
        public var start: Int
        public var end: Int
    }
    public struct CompletedEmoji: Decodable, Hashable, Sendable {
        public var start: Int
        public var end: Int
        public var emoji: String
        public var slug: String
    }

    /// The context isn't safe to use from two threads, and long pages render off the main one.
    private let lock = NSLock()
    private let context: JSContext
    private let function: JSValue
    private var hasCustomEmoji = false
    /// Called when the shared JavaScript throws, so Release builds report it instead of dropping it silently.
    public var onException: (@Sendable (String, String) -> Void)?

    public init(source: String) {
        guard let context = JSContext() else { fatalError("JavaScriptCore is unavailable.") }
        context.evaluateScript(source)
        if let exception = context.exception { fatalError("The shared script failed to load: \(exception)") }
        self.context = context
        function = context.objectForKeyedSubscript("speakeasy")
    }

    private func call<Output: Decodable>(_ name: String, _ input: some Encodable, as: Output.Type = Output.self) -> Output? {
        guard let raw = run(name, input) else { return nil }
        do { return try JSONDecoder().decode(Output?.self, from: Data(raw.utf8)) ?? nil } catch {
            assertionFailure("\(name) decode failed: \(error)")
            onException?(name, "decode: \(error)")
            return nil
        }
    }
    private func run(_ name: String, _ input: some Encodable) -> String? {
        guard let json = try? JSONEncoder().encode(input) else { return nil }
        return lock.withLock {
            let result = function.call(withArguments: [name, String(decoding: json, as: UTF8.self)])
            if let exception = context.exception {
                context.exception = nil
                let description = exception.toString() ?? "Unknown JS exception"
                assertionFailure("\(name) failed: \(description)")
                onException?(name, description)
                return nil
            }
            return result?.toString()
        }
    }

    /// Answers with the date where people are on the trip, or else here.
    @discardableResult
    public func configure(_ context: Context) -> String {
        lock.withLock { hasCustomEmoji = !context.emoji.isEmpty }
        return call("configure", context) ?? ""
    }
    public func clock() -> TripClock? { call("clock", [String: String]()) }
    /// Falls back to the text as written, so a message is never blank.
    public func document(_ text: String, article: Bool = false) -> LiveDocument {
        struct Input: Encodable { var text: String; var article: Bool }
        return call("document", Input(text: text, article: article))
            ?? LiveDocument(parts: [.text([Block(kind: .paragraph, inline: [Inline(kind: .text, text: text)])])], links: [], isLive: false)
    }
    /// What is left of a long block after searching it, and in the order someone asked for.
    public func arrange(_ text: String, part: Int, search: String, mine: Bool, order: String) -> [LiveDocument.Arranged] {
        struct Input: Encodable { var text: String; var part: Int; var search: String; var mine: Bool; var order: String }
        return call("arrange", Input(text: text, part: part, search: search, mine: mine, order: order)) ?? []
    }
    public func orders() -> [LiveDocument.Order] {
        call("orders", [String: String]()) ?? []
    }
    public func distances(from: Point, to: [Point]) -> [String] {
        struct Input: Encodable { var from: Point; var to: [Point] }
        return call("distances", Input(from: from, to: to)) ?? []
    }
    /// Everything known about one item, so nobody has to look it up.
    /// `plan` is the one of its times to put first.
    public func item(_ id: String, plan: String? = nil) -> ItemView? {
        call("item", ["id": id, "plan": plan])
    }
    public func refs(of item: String) -> [ItemRefView] {
        call("refs", ["item": item]) ?? []
    }
    /// The HTML and pictures of these documents, to keep for reading without a connection.
    public func needs(_ texts: [String]) -> LiveDocument.Needs {
        call("needs", ["texts": texts]) ?? .init(html: [], photos: [])
    }
    /// Every picture on the lists and the itinerary, covers first.
    public func pictures() -> [String] {
        call("pictures", [String: String]()) ?? []
    }
    /// `plain` is for a glimpse of a message, whose Markdown marks would only be noise.
    public func line(_ text: String, plain: Bool = false) -> [Inline] {
        struct Input: Encodable { var text: String; var plain: Bool }
        return call("line", Input(text: text, plain: plain)) ?? [Inline(kind: .text, text: text)]
    }
    /// UTF-16 ranges, which both JavaScript and text views count in.
    public func references(_ text: String) -> [Span] {
        let custom = lock.withLock { hasCustomEmoji }
        return text.contains("@") || text.contains("#") || (custom && text.contains(":")) ? call("references", ["text": text]) ?? [] : []
    }
    public func snippet(_ message: Message, limit: Int = 140) -> String {
        struct Input: Encodable { var message: Message; var limit: Int }
        return call("snippet", Input(message: message, limit: limit)) ?? message.excerpt.text
    }
    public func lists() -> ListsView? {
        call("lists", [String: String]())
    }
    public func itinerary() -> ItineraryView? {
        call("itinerary", [String: String]())
    }
    /// The polls with what this person just tapped on top.
    public func polls(_ polls: Polls?, with taps: [PollTap]) -> Polls? {
        struct Input: Encodable { var polls: Polls?; var taps: [PollTap] }
        return call("polls", Input(polls: polls, taps: taps))
    }
    public func moment() -> ItineraryMoment? {
        call("moment", [String: String]())
    }
    public func kinds() -> [ItemKind] {
        call("types", [String: String]()) ?? []
    }
    /// Where a plan ends up after an edit. With no plan, where a new one starts.
    public func move(_ plan: PlanTimes?, to patch: PlanTimes.Patch, type: String?) -> PlanTimes? {
        struct Input: Encodable { var plan: PlanTimes?; var patch: PlanTimes.Patch; var type: String? }
        return call("move", Input(plan: plan, patch: patch, type: type))
    }
    /// Who put an item here and what changed since, newest first.
    public func history(of item: String) -> [ItemChange] {
        call("history", ["item": item]) ?? []
    }
    /// What an agent's HTML draws live blocks from, in JSON and without the pictures of people.
    public func frame(space: String) -> String {
        run("frame", ["space": space]) ?? "null"
    }
    /// What the frame origins serve next to every page.
    public struct FrameAssets: Sendable {
        public var script: String
        public var style: String
        public var blocks: String
        public init(script: String, style: String, blocks: String) {
            self.script = script
            self.style = style
            self.blocks = blocks
        }
    }
    /// A saved page or card as one document that needs no connection.
    public func standalone(_ copy: String, with assets: FrameAssets) -> String? {
        call("standalone", ["copy": copy, "script": assets.script, "style": assets.style, "blocks": assets.blocks])
    }
    /// What still needs this person's vote comes first. In a held order nothing moves, and what is newer follows at the end.
    public func order(of list: String, holding held: ListOrder? = nil) -> ListOrder? {
        struct Input: Encodable { var list: String; var held: ListOrder? }
        return call("order", Input(list: list, held: held))
    }
    public func notifies(_ message: Message, rootAuthor: String?) -> Bool {
        struct Input: Encodable { var message: Message; var rootAuthor: String? }
        return call("notifies", Input(message: message, rootAuthor: rootAuthor)) ?? false
    }
    /// A free handle made from an agent's name.
    public func handle(for name: String) -> String {
        call("handle", ["name": name]) ?? ""
    }
    public enum HandleCheck: String, Decodable, Sendable { case invalid, taken, free }
    public func check(handle: String) -> HandleCheck {
        call("checkHandle", ["handle": handle]) ?? .invalid
    }
    public struct AgentSetup: Encodable, Sendable {
        public struct Person: Encodable, Sendable {
            public var id: String?
            public var name: String?
            public var handle: String
            public init(id: String? = nil, name: String? = nil, handle: String) {
                self.id = id
                self.name = name
                self.handle = handle
            }
        }
        public var agent: Person
        public var isNew: Bool
        public var choseHandle: Bool
        public var channels: [String: [WakeSource]]
        public var owner: Person
        public var space: Space
        public var base: String
        public var host: String
        public var token: String
        public init(agent: Person, isNew: Bool, choseHandle: Bool, channels: [String: [WakeSource]] = [:], owner: Person, space: Space, base: String, host: String, token: String) {
            self.agent = agent
            self.isNew = isNew
            self.choseHandle = choseHandle
            self.channels = channels
            self.owner = owner
            self.space = space
            self.base = base
            self.host = host
            self.token = token
        }
    }
    public func prompt(_ setup: AgentSetup) -> String {
        call("agentPrompt", setup) ?? ""
    }
    public func emoji() -> [String] {
        call("emoji", [String: String]()) ?? []
    }
    public func emojiTrigger(in text: String, at cursor: Int) -> EmojiTrigger? {
        // Fast native pre-check so typing normal prose containing a colon (e.g. `10:30 ...`) skips the JS bridge.
        guard cursor >= 3, cursor <= text.utf16.count else { return nil }
        let slice = Array(text.utf16.prefix(cursor))
        let windowStart = max(0, slice.count - 33)
        guard let colon = slice[windowStart...].lastIndex(of: 0x3A), slice.count - colon - 1 >= 2 else { return nil }
        for code in slice[(colon + 1)...] {
            let ok = (code >= 0x61 && code <= 0x7A) || (code >= 0x41 && code <= 0x5A)
                || (code >= 0x30 && code <= 0x39) || code == 0x5F || code == 0x2B || code == 0x2D
            if !ok { return nil }
        }
        struct Input: Encodable { var text: String; var cursor: Int }
        return call("emojiTrigger", Input(text: text, cursor: cursor))
    }
    public func searchEmoji(_ query: String, limit: Int = 8) -> [EmojiSuggestion] {
        guard !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return [] }
        struct Input: Encodable { var query: String; var limit: Int }
        return call("searchEmoji", Input(query: query, limit: limit)) ?? []
    }
    public func completedEmoji(in text: String, at cursor: Int) -> CompletedEmoji? {
        guard cursor >= 3, cursor <= text.utf16.count else { return nil }
        let idx = text.utf16.index(text.utf16.startIndex, offsetBy: cursor - 1)
        guard text.utf16[idx] == 0x3A else { return nil }
        struct Input: Encodable { var text: String; var cursor: Int }
        return call("completedEmoji", Input(text: text, cursor: cursor))
    }
    /// What stands in for a missing picture. The colors are hex.
    public struct AvatarFallback: Decodable, Sendable {
        public var initials: String
        public var background: String
        public var color: String
    }
    public func avatar(name: String, handle: String) -> AvatarFallback? {
        call("avatar", ["name": name, "handle": handle])
    }
    /// Where mail for a channel goes.
    public func email(channel: String) -> String {
        call("email", ["channel": channel]) ?? ""
    }
}
