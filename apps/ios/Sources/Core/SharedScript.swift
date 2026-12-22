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
}

public struct Block: Decodable, Hashable, Sendable {
    public enum Kind: String, Decodable, Sendable { case paragraph, heading, code, quote, list, table, rule }
    public struct Item: Decodable, Hashable, Sendable {
        public var checked: Bool?
        public var blocks: [Block]
    }
    public var kind: Kind
    public var inline: [Inline]?
    public var level: Int?
    public var text: String?
    public var language: String?
    public var blocks: [Block]?
    public var start: Int?
    public var items: [Item]?
    public var align: [String?]?
    public var rows: [[[Inline]]]?
}

public struct Markdown: Decodable, Hashable, Sendable {
    public var blocks: [Block]
    public var links: [String]
}

/// Which items of a list still need this person's vote and which don't, in order, by ID.
public struct ListOrder: Codable, Hashable, Sendable {
    public var needed: [String]
    public var settled: [String]
    public init(needed: [String], settled: [String]) {
        self.needed = needed
        self.settled = settled
    }
}

/// What the lists screen shows that needs a rule: order, status, prices, places and units.
public struct ListsView: Decodable, Hashable, Sendable {
    public struct Units: Decodable, Hashable, Sendable {
        public var currency: Bool
        public var distance: Bool
        public var temperature: Bool
        public var any: Bool { currency || distance || temperature }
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
    public struct Item: Decodable, Hashable, Identifiable, Sendable {
        public var id: String
        public var total: String?
        public var perPerson: String?
        public var map: String?
        public var note: [Inline]
        public var facts: [[Inline]]
    }
    public struct List: Decodable, Hashable, Identifiable, Sendable {
        public var id: String
        public var status: Status
        public var items: [Item]
    }
    public var units: Units
    public var currencies: [String]
    public var fresh: [Fresh]
    public var lists: [List]
}

/// Runs `Shared/native.ts`, the rules the web app also uses for Markdown, mentions, units, prices and lists.
public final class SharedScript: @unchecked Sendable {
    public struct Context: Encodable, Equatable, Sendable {
        public var me: String
        public var origin: String
        public var slug: String
        public var members: [Member]
        public var channels: [Channel]
        public var emoji: [Emoji]
        public var preferences: Preferences
        public var rates: Rates?
        public var trip: Trip?
        public init(origin: String, slug: String, state: RoomState, rates: Rates?) {
            me = state.me
            self.origin = origin
            self.slug = slug
            members = state.members
            channels = state.channels
            emoji = state.emoji
            preferences = state.preferences
            self.rates = rates
            trip = state.trip
        }
    }
    public struct Span: Decodable, Sendable {
        public var start: Int
        public var end: Int
    }

    /// The context isn't safe to use from two threads, and long pages render off the main one.
    private let lock = NSLock()
    private let context: JSContext
    private let function: JSValue

    public init(source: String) {
        guard let context = JSContext() else { fatalError("JavaScriptCore is unavailable.") }
        context.evaluateScript(source)
        if let exception = context.exception { fatalError("The shared script failed to load: \(exception)") }
        self.context = context
        function = context.objectForKeyedSubscript("speakeasy")
    }

    private func call<Output: Decodable>(_ name: String, _ input: some Encodable, as: Output.Type = Output.self) -> Output? {
        guard let json = try? JSONEncoder().encode(input) else { return nil }
        let output: String? = lock.withLock {
            let result = function.call(withArguments: [name, String(decoding: json, as: UTF8.self)])
            if let exception = context.exception {
                context.exception = nil
                assertionFailure("\(name) failed: \(exception)")
                return nil
            }
            return result?.toString()
        }
        return output.flatMap { try? JSONDecoder().decode(Output?.self, from: Data($0.utf8)) ?? nil }
    }

    public func configure(_ context: Context) {
        _ = call("configure", context, as: Bool.self)
    }
    /// Falls back to the text as written, so a message is never blank.
    public func markdown(_ text: String, article: Bool = false) -> Markdown {
        struct Input: Encodable { var text: String; var article: Bool }
        return call("markdown", Input(text: text, article: article))
            ?? Markdown(blocks: [Block(kind: .paragraph, inline: [Inline(kind: .text, text: text)])], links: [])
    }
    /// `plain` is for a glimpse of a message, whose Markdown marks would only be noise.
    public func line(_ text: String, plain: Bool = false) -> [Inline] {
        struct Input: Encodable { var text: String; var plain: Bool }
        return call("line", Input(text: text, plain: plain)) ?? [Inline(kind: .text, text: text)]
    }
    /// UTF-16 ranges, which both JavaScript and text views count in.
    public func references(_ text: String) -> [Span] {
        text.contains("@") || text.contains("#") ? call("references", ["text": text]) ?? [] : []
    }
    public func snippet(_ message: Message, limit: Int = 140) -> String {
        struct Input: Encodable { var message: Message; var limit: Int }
        return call("snippet", Input(message: message, limit: limit)) ?? message.excerpt.text
    }
    public func lists() -> ListsView? {
        call("lists", [String: String]())
    }
    /// The items that still need this person's vote and the rest. Only their own votes move something out of a held order.
    public func sections(of list: String, holding held: ListOrder? = nil) -> ListOrder? {
        struct Input: Encodable { var list: String; var held: ListOrder? }
        return call("sections", Input(list: list, held: held))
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
        public var owner: Person
        public var space: Space
        public var base: String
        public var host: String
        public var token: String
        public init(agent: Person, isNew: Bool, choseHandle: Bool, owner: Person, space: Space, base: String, host: String, token: String) {
            self.agent = agent
            self.isNew = isNew
            self.choseHandle = choseHandle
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
    /// What stands in for a missing picture. The colors are hex.
    public struct AvatarFallback: Decodable, Sendable {
        public var initials: String
        public var background: String
        public var color: String
    }
    public func avatar(_ member: Member) -> AvatarFallback? {
        call("avatar", ["name": member.name, "handle": member.handle])
    }
    /// The short address of a channel, then the one that also names the workspace.
    public func emails(channel: String) -> [String] {
        call("emails", ["channel": channel]) ?? []
    }
}
