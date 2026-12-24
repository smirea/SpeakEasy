import AudioToolbox
import Core
import Foundation
import Observation

/// A message on its way to the server. Its sequence number is negative until the server assigns one.
nonisolated struct Outgoing: Codable, Identifiable, Sendable {
    var message: Message
    var files: [Attachment]
    var error: String?
    /// Goes out by itself once the connection is back.
    var isWaiting: Bool? = false
    var id: String { message.clientId }

    static let waiting = "Not sent yet. It goes out when you’re back online."
}

/// One workspace: its state, its messages and its socket.
@Observable final class Room {
    private nonisolated struct Saved: Codable, Sendable {
        var state: RoomState
        var messages: [Message]
        var rates: Rates?
    }

    /// The same workspace throughout. Its name, slug and icon can change.
    var space: Space {
        didSet {
            if space.slug != oldValue.slug || space.aliases != oldValue.aliases { refreshScript() }
        }
    }
    let user: String
    /// Whether this person owns the installation, which makes them an admin everywhere.
    var isOwner: Bool
    let api: API

    private(set) var state = RoomState()
    private(set) var presence = Presence()
    private(set) var messages: [Message] = []
    private(set) var outgoing: [Outgoing] = []
    private(set) var rates: Rates?
    private(set) var isConnected = false
    /// The connection has been gone long enough to say so.
    private(set) var isOffline = false
    /// Threads read on this device, by root. The server only tracks how far a channel was read.
    private(set) var threadSeen: [Int: Int] = [:]
    /// Channels and threads whose whole history is loaded.
    private(set) var endedChannels: Set<String> = []
    private(set) var endedThreads: Set<Int> = []
    private(set) var loadedThreads: Set<Int> = []
    /// Messages from outside the loaded history that a link or quote names. Nil inside means the message is gone.
    private(set) var fetched: [Int: Message?] = [:]
    struct UndoToast: Equatable {
        let id = UUID()
        let text: String
        let token: String?
    }
    private(set) var notice: String?
    private(set) var undo: UndoToast?
    @ObservationIgnored private var undoAction: (() -> Void)?
    /// The latest message to announce that arrived out of view.
    var banner: Message?
    /// Changes whenever text has to be laid out again: a rename, new emoji, other units or fresh rates.
    private(set) var textVersion = 0
    private(set) var lists: ListsView?
    private(set) var itinerary: ItineraryView?
    /// Everything on the lists and the itinerary, by ID.
    private(set) var items: [String: ListItem] = [:]
    /// The kinds of thing lists and the itinerary hold.
    private(set) var kinds: [ItemKind] = []
    /// The orders a long block can be put in.
    private(set) var orders: [LiveDocument.Order] = []
    /// A change to something confirmed, waiting for a second look.
    private(set) var locked: Locked?
    /// How far this device's clock is behind the server's, in milliseconds.
    private(set) var clockOffset = 0.0

    // Grouped once per change, so a row never filters the whole history.
    private(set) var timelines: [String: [Message]] = [:]
    private(set) var threads: [Int: [Message]] = [:]
    /// Who is here now. The state also has those who left, for the names on what they wrote.
    private(set) var members: [Member] = []
    private(set) var memberByID: [String: Member] = [:]
    private(set) var channelByID: [String: Channel] = [:]
    @ObservationIgnored private var messageBySeq: [Int: Message] = [:]

    @ObservationIgnored let huddle = HuddleCall()
    /// Whether a new message comes into view by itself, so nothing has to announce it.
    @ObservationIgnored var isShowing: (Message) -> Bool = { _ in false }
    @ObservationIgnored var signedOut: () -> Void = {}
    /// Runs once the first answer after connecting is in place.
    @ObservationIgnored var connected: () -> Void = {}

    /// Holds this workspace's people, channels and emoji, so two workspaces never share one.
    @ObservationIgnored let script = SharedScript(source: Room.scriptSource)
    private static let scriptSource: String = {
        guard let url = Bundle.main.url(forResource: "shared-native", withExtension: "js"), let source = try? String(contentsOf: url, encoding: .utf8)
        else { fatalError("shared-native.js is missing from the app. The Bundle shared TypeScript build phase makes it.") }
        return source
    }()
    @ObservationIgnored private var scriptInput: SharedScript.Context?
    @ObservationIgnored private var documents: [String: LiveDocument] = [:]
    /// The date where people are on the trip, or else here.
    private(set) var today = Date.now.day
    @ObservationIgnored private var itemRefs: [String: [ItemRefView]] = [:]
    @ObservationIgnored private var itemViews: [String: ItemView] = [:]
    @ObservationIgnored private var knownMoment: (time: String, moment: ItineraryMoment?)?
    @ObservationIgnored private var lines: [String: [Inline]] = [:]

    @ObservationIgnored private var socket: URLSessionWebSocketTask?
    @ObservationIgnored private var receiver: Task<Void, Never>?
    @ObservationIgnored private var retry: Task<Void, Never>?
    @ObservationIgnored private var timeout: Task<Void, Never>?
    @ObservationIgnored private var heartbeat: Task<Void, Never>?
    @ObservationIgnored private var offlineNotice: Task<Void, Never>?
    @ObservationIgnored private var saving: Task<Void, Never>?
    @ObservationIgnored private var preloading: Task<Void, Never>?
    @ObservationIgnored private var isPreloading = false
    @ObservationIgnored private var preloadsAgain = false
    @ObservationIgnored private var resending: Task<Void, Never>?
    @ObservationIgnored private var noticeTimer: Task<Void, Never>?
    @ObservationIgnored private var undoTimer: Task<Void, Never>?
    @ObservationIgnored private var failures = 0
    @ObservationIgnored private var lastTemporary = 0
    @ObservationIgnored private var lastRead: [String: Int] = [:]
    @ObservationIgnored private var fetches: [Int: Task<Message?, Never>] = [:]
    @ObservationIgnored private var loadingRates = false
    /// In front of the person. Set with `resume` and `pause`.
    @ObservationIgnored private var isVisible = false

    @ObservationIgnored private var typing: (channel: String, thread: Int?, reply: Int?, sentAt: Date)?
    @ObservationIgnored private var typingIdle: Task<Void, Never>?

    /// The lists as the server last sent them, without the taps shown ahead of its answer.
    @ObservationIgnored private var savedTrip: Trip?
    /// The same for polls, and the taps still on their way.
    @ObservationIgnored private var savedPolls: Polls?
    @ObservationIgnored private var pollTaps: [PollTap] = []
    @ObservationIgnored private var pollWrites: Task<Void, Never>?
    @ObservationIgnored private var listWrites: Task<Write, Never>?
    @ObservationIgnored private var listOrder: [String]?
    @ObservationIgnored private var listsSeen = 0
    /// Emails this person opened or folded against their default.
    private(set) var emailFolds: [Int: Bool] = [:]
    /// The same for notes in messages and pages.
    private var noteFolds: [String: Bool] = [:]
    /// The newest item each list held when this person last had it open.
    private(set) var listsLooked: [String: Int] = [:]
    @ObservationIgnored private var channelOrderWrites: Task<Void, Never>?
    @ObservationIgnored private var notifyWrites: Task<Void, Never>?
    private var notifyPending = 0
    /// The screen shows a notification choice that the server doesn't have yet.
    var isSavingNotify: Bool { notifyPending > 0 }
    /// What the server accepted so far, while choices are being saved.
    @ObservationIgnored private var savedNotify = Preferences()

    private var cacheKey: String { "room:\(user):\(space.id)" }
    private var outgoingKey: String { cacheKey + ":outgoing" }

    init(space: Space, user: String, isOwner: Bool, api: API) {
        self.space = space
        self.user = user
        self.isOwner = isOwner
        self.api = api
        if let saved = Store.read(cacheKey, as: Saved.self), saved.state.me == user {
            state = saved.state
            (savedTrip, savedPolls) = (saved.state.trip, saved.state.polls)
            rates = saved.rates
            index(merge([], saved.messages))
        }
        threadSeen = Store.read(cacheKey + ":threads") ?? [:]
        listsLooked = Store.read(cacheKey + ":lists-looked") ?? [:]
        emailFolds = Store.read(cacheKey + ":emails") ?? [:]
        noteFolds = Store.read(cacheKey + ":notes") ?? [:]
        // The app stopped before these arrived. One that did arrive goes away with the next sync, and sending it again is safe.
        // Keep permanently rejected messages paused so they are not re-sent automatically on every launch.
        outgoing = (Store.read(outgoingKey) ?? []).map { (item: Outgoing) in
            guard item.error == nil || item.isWaiting == true else { return item }
            var item = item
            (item.error, item.isWaiting) = (Outgoing.waiting, true)
            return item
        }
        for message in messages where message.author == user { discard(message.clientId) }
        lastTemporary = outgoing.map(\.message.seq).min() ?? 0
        let slug = space.slug
        script.onException = { name, detail in
            Telemetry.capture(message: "SharedScript \(name) failed: \(detail)", context: "room.script", data: ["fn": name, "space": slug])
        }
        indexState()
        refreshScript()
        Telemetry.breadcrumb("room", "init", data: [
            "space": slug, "seq": state.seq, "channels": state.channels.count, "messages": messages.count,
            "hasTrip": state.trip != nil, "hasLists": lists != nil, "hasItinerary": itinerary != nil,
        ])
        huddle.room = self
    }

    // MARK: Reading state

    var isAdmin: Bool { isOwner || space.admin == user }
    var channels: [Channel] { state.channels }
    var me: Member { member(user) }
    var trip: Trip? { state.trip }

    /// Channels in this person's own order.
    var orderedChannels: [Channel] {
        let order = state.preferences.channelOrder ?? []
        let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        return state.channels.filter { !$0.isDirect }.enumerated()
            .sorted { (rank[$0.element.id] ?? order.count, $0.offset) < (rank[$1.element.id] ?? order.count, $1.offset) }.map(\.element)
    }
    func member(_ id: String) -> Member {
        memberByID[id] ?? Member(id: id, name: "Member", handle: "member")
    }
    func channel(_ id: String) -> Channel? { channelByID[id] }
    func title(_ channel: Channel) -> String { channel.title(state.members) }
    func timeline(_ channel: String) -> [Message] { timelines[channel] ?? [] }
    func thread(_ root: Int) -> [Message] { threads[root] ?? [] }
    func outgoing(channel: String, thread: Int?) -> [Outgoing] {
        outgoing.filter { $0.message.channel == channel && $0.message.thread == thread }
    }
    func pages(_ channel: String) -> [Artifact] { state.artifacts.filter { $0.channel == channel } }
    func integration(_ agent: String) -> Integration? { state.integrations.first { $0.agent == agent } }
    func progress(answering message: Int) -> [AgentProgress] { state.progress.filter { $0.reply == message } }
    func progress(inThread root: Int) -> [AgentProgress] { state.progress.filter { $0.thread == root } }
    func typing(channel: String, thread: Int?) -> [Typing] {
        (presence.typing ?? []).filter { $0.channel == channel && $0.thread == thread && $0.member != user }
    }
    /// Loaded, fetched, or nil when nobody has asked for it yet.
    func resolve(_ seq: Int) -> Message?? {
        _ = messages.count
        if let message = messageBySeq[seq] { return .some(message) }
        return fetched[seq]
    }

    struct AgentStatus {
        var label: String
        /// Why a message to this agent waits, to complete “Atlas …”.
        var reason: String?
        var isOnline: Bool { reason == nil }
    }
    func status(ofAgent id: String) -> AgentStatus {
        guard let info = integration(id), !info.needsToken || info.paused else { return AgentStatus(label: "Not connected", reason: "hasn’t been connected yet") }
        if info.paused { return AgentStatus(label: "Paused", reason: "is paused") }
        if !info.connected { return AgentStatus(label: "On demand", reason: "only replies when its owner runs it") }
        if info.used >= info.budget { return AgentStatus(label: "Daily limit", reason: "has reached the daily wake limit") }
        if info.lastError != nil { return AgentStatus(label: "Retrying", reason: "couldn’t receive the message and will retry") }
        return AgentStatus(label: "Connected")
    }
    func isOnline(_ member: Member) -> Bool {
        member.isAgent ? status(ofAgent: member.id).isOnline : member.id == user ? isConnected : presence.online.contains(member.id)
    }

    func isThreadUnread(_ message: Message) -> Bool {
        guard let summary = message.threadSummary, summary.authors.first != user else { return false }
        return summary.lastSeq > threadSeen[message.seq] ?? channelByID[message.channel]?.read ?? 0
    }

    // MARK: Text

    func document(_ text: String, article: Bool = false) -> LiveDocument {
        _ = textVersion
        let key = article ? "\u{1}" + text : text
        if let known = documents[key] { return known }
        let result = script.document(text, article: article)
        documents[key] = result
        return result
    }
    func about(_ item: String, plan: String? = nil) -> ItemView? {
        _ = textVersion
        let key = item + ":" + (plan ?? "")
        if let known = itemViews[key] { return known }
        let result = script.item(item, plan: plan)
        itemViews[key] = result
        return result
    }
    /// What people need at hand for an item, such as its booking email and tickets.
    func refs(_ item: String) -> [ItemRefView] {
        _ = textVersion
        if let known = itemRefs[item] { return known }
        let result = script.refs(of: item)
        itemRefs[item] = result
        return result
    }
    /// What changes on the itinerary by the minute, by the clock where people are.
    func moment() -> ItineraryMoment? {
        _ = textVersion
        let time = script.clock()?.time ?? Date.now.time
        if let known = knownMoment, known.time == time { return known.moment }
        let result = script.moment()
        knownMoment = (time, result)
        return result
    }
    func line(_ text: String, plain: Bool = false) -> [Inline] {
        _ = textVersion
        let key = plain ? "\u{1}" + text : text
        if let known = lines[key] { return known }
        let result = script.line(text, plain: plain)
        lines[key] = result
        return result
    }

    private func refreshScript() {
        var context = SharedScript.Context(origin: AppEnvironment.webURL.absoluteString, slug: space.slug, aliases: space.aliases, state: state, rates: rates)
        // Counters change with every message and no rule reads them.
        for i in context.channels.indices { (context.channels[i].last, context.channels[i].read, context.channels[i].unread) = (0, 0, 0) }
        guard context != scriptInput || script.clock()?.date != today else { return }
        // A vote changes no words, so only what shows items, polls or charts is worked out again.
        var words = context
        if let before = scriptInput { (words.trip, words.polls, words.pages) = (before.trip, before.polls, before.pages) }
        let keepsWords = words == scriptInput, currencies = lists?.currencies
        scriptInput = context
        today = script.configure(context)
        lists = script.lists()
        itinerary = script.itinerary()
        items = Dictionary(((state.trip?.lists.flatMap(\.items) ?? []) + (state.trip?.unlisted ?? [])).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        itemViews = [:]
        itemRefs = [:]
        knownMoment = nil
        if keepsWords, currencies == lists?.currencies { documents = documents.filter { !$1.isLive } } else {
            documents = [:]
            lines = [:]
        }
        if kinds.isEmpty { (kinds, orders) = (script.kinds(), script.orders()) }
        textVersion += 1
    }

    // MARK: Calls

    func path(_ path: String) -> String { "w/\(space.id)/\(path)" }

    @discardableResult
    func call<Output: Decodable & Sendable>(_ path: String, _ body: JSON? = nil, method: String? = nil) async throws -> Output {
        try await api.call(self.path(path), body, method: method)
    }
    /// Runs something the person tapped, and says why when it fails.
    func perform(_ path: String, _ body: JSON, method: String? = nil) {
        Task {
            do { let _: Empty = try await call(path, body, method: method) } catch { report(error) }
        }
    }
    func report(_ error: any Error) {
        if !error.isCancellation { say(error.text) }
    }
    func say(_ text: String) {
        dismissUndo()
        notice = text
        noticeTimer?.cancel()
        noticeTimer = Task {
            try? await Task.sleep(for: .seconds(4.5))
            if !Task.isCancelled { notice = nil }
        }
    }
    func dismissNotice() { notice = nil }
    func showUndo(_ text: String, token: String) {
        presentUndo(UndoToast(text: text, token: token), action: nil)
    }
    func showUndo(_ text: String, action: @escaping () -> Void) {
        presentUndo(UndoToast(text: text, token: nil), action: action)
    }
    private func presentUndo(_ next: UndoToast, action: (() -> Void)?) {
        noticeTimer?.cancel()
        notice = nil
        undoTimer?.cancel()
        undoAction = action
        undo = next
        undoTimer = Task {
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled, undo?.id == next.id {
                undoAction = nil
                undo = nil
            }
        }
    }
    func dismissUndo() {
        undoTimer?.cancel()
        undoAction = nil
        undo = nil
    }
    func runUndo() {
        guard let current = undo else { return }
        let action = undoAction
        dismissUndo()
        if let action { action(); return }
        if let token = current.token { updateLists(["op": "undo", "undo": .string(token)]) }
    }

    func update(_ changes: [String: JSON], apply: (inout Preferences) -> Void) async throws {
        let _: Empty = try await call("preferences", .object(changes))
        apply(&state.preferences)
        refreshScript()
        cache()
    }

    /// Shows the choice at once. Taps are saved in the order they were made, and once the last is through the screen shows
    /// what the server accepted.
    func setNotify(_ change: @escaping (inout Preferences) -> Void) {
        let before = state.preferences
        change(&state.preferences)
        guard state.preferences != before else { return }
        refreshScript()
        if notifyPending == 0 { savedNotify = before }
        notifyPending += 1
        notifyWrites = Task { [previous = notifyWrites] in
            await previous?.value
            var next = savedNotify
            change(&next)
            let rules = Set(savedNotify.channelNotify.keys).union(next.channelNotify.keys).filter { savedNotify.channelNotify[$0] != next.channelNotify[$0] }
            let body: JSON = [
                "notify": ["level": .string(next.notify.level.rawValue), "agents": .string(next.notify.agents.rawValue), "sound": .bool(next.notify.sound)],
                "channelNotify": .object(Dictionary(uniqueKeysWithValues: rules.map { ($0, next.channelNotify[$0].map(JSON.init) ?? .null) })),
            ]
            do {
                let _: Empty = try await call("preferences", body)
                savedNotify = next
            } catch { report(error) }
            notifyPending -= 1
            guard notifyPending == 0 else { return }
            state.preferences.notify = savedNotify.notify
            state.preferences.channelNotify = savedNotify.channelNotify
            refreshScript()
            cache()
        }
    }

    enum Unit: String { case currency, distance, temperature, timeFormat }
    func preferred(_ unit: Unit) -> String {
        switch unit {
        case .currency: state.preferences.currency ?? ""
        case .distance: state.preferences.distance ?? ""
        case .temperature: state.preferences.temperature ?? ""
        case .timeFormat: state.preferences.timeFormat ?? ""
        }
    }
    /// Choosing the current unit again shows values as they were written.
    func toggle(_ unit: Unit, _ code: String) {
        let next = preferred(unit) == code ? "" : code
        Task {
            do {
                try await update([unit.rawValue: .string(next)]) {
                    switch unit {
                    case .currency: $0.currency = next
                    case .distance: $0.distance = next
                    case .temperature: $0.temperature = next
                    case .timeFormat: $0.timeFormat = next
                    }
                }
            } catch { report(error) }
        }
    }
    func moveChannels(_ order: [String]) {
        state.preferences.channelOrder = order
        channelOrderWrites?.cancel()
        channelOrderWrites = Task {
            // Only the order the person settles on is worth sending.
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            do { let _: Empty = try await call("preferences", ["channelOrder": .array(order.map(JSON.string))]) } catch { report(error) }
        }
    }

    // MARK: Messages

    private func index(_ next: [Message]) {
        messages = next
        messageBySeq = Dictionary(next.map { ($0.seq, $0) }, uniquingKeysWith: { $1 })
        var timelines: [String: [Message]] = [:], threads: [Int: [Message]] = [:]
        for message in next {
            if let root = message.thread { threads[root, default: []].append(message) } else { timelines[message.channel, default: []].append(message) }
        }
        if timelines != self.timelines { self.timelines = timelines }
        if threads != self.threads { self.threads = threads }
    }
    private func indexState() {
        members = state.members.filter { $0.removed != true }
        memberByID = Dictionary(state.members.map { ($0.id, $0) }, uniquingKeysWith: { $1 })
        channelByID = Dictionary(state.channels.map { ($0.id, $0) }, uniquingKeysWith: { $1 })
    }

    func loadEarlier(channel: String) async throws {
        guard let oldest = timeline(channel).first?.seq else { return }
        let older: [Message] = try await call("history?channel=\(escaped(channel))&before=\(oldest)")
        index(merge(older, messages))
        if older.count < Limits.history { endedChannels.insert(channel) }
    }
    func hasEarlier(channel: String) -> Bool {
        timeline(channel).count >= Limits.history && !endedChannels.contains(channel)
    }
    func loadThread(channel: String, root: Int, earlier: Bool = false, api: API? = nil) async throws {
        let before = earlier ? thread(root).first.map { "&before=\($0.seq)" } ?? "" : ""
        let loaded: [Message] = try await (api ?? self.api).call(path("history?channel=\(escaped(channel))&thread=\(root)\(before)"))
        index(merge(loaded, messages))
        loadedThreads.insert(root)
        if loaded.count < Limits.history { endedThreads.insert(root) }
    }
    func hasEarlier(thread root: Int) -> Bool {
        thread(root).count >= Limits.history && !endedThreads.contains(root)
    }

    @discardableResult
    func fetch(_ seq: Int) async -> Message? {
        if let known = resolve(seq) { return known }
        if let running = fetches[seq] { return await running.value }
        let task = Task { () -> Message? in
            do {
                let message: Message = try await call("message?seq=\(seq)")
                fetched[seq] = .some(message)
                return message
            } catch {
                if (error as? Failure)?.status == 404 { fetched[seq] = .some(nil) }
                return nil
            }
        }
        fetches[seq] = task
        defer { fetches[seq] = nil }
        return await task.value
    }

    func send(_ text: String, files: [Attachment], reply: Quote?, channel: String, thread: Int?) {
        stopTyping()
        lastTemporary -= 1
        let files = files.map { $0.kept() }
        let message = Message(seq: lastTemporary, clientId: UUID().uuidString.lowercased(), channel: channel, author: user, text: text,
                              at: Date.now.timeIntervalSince1970 * 1000, quote: reply, thread: thread, files: files.map(\.ref))
        let item = Outgoing(message: message, files: files)
        outgoing.append(item)
        Store.update(outgoingKey) { (saved: inout [Outgoing]) in saved.append(item) }
        retry(item)
    }
    func retry(_ item: Outgoing) { Task { await transmit(item) } }
    /// Sends what the connection held up, one at a time so it arrives in the order it was written.
    private func resend(after delay: Double = 0) {
        resending?.cancel()
        resending = Task {
            if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
            for item in outgoing.filter({ $0.isWaiting == true }) {
                guard !Task.isCancelled, isConnected else { return }
                // It can be discarded while an earlier one uploads.
                if outgoing.contains(where: { $0.id == item.id && $0.isWaiting == true }) { await transmit(item) }
            }
        }
    }
    private func transmit(_ item: Outgoing) async {
        let message = item.message
        setError(nil, on: item.id)
        var body: [String: JSON] = ["channel": .string(message.channel), "text": .string(message.text), "clientId": .string(message.clientId)]
        if let reply = message.quote?.seq { body["reply"] = .int(reply) }
        if let thread = message.thread { body["thread"] = .int(thread) }
        do {
            let sent: Message = item.files.isEmpty
                ? try await call("messages", .object(body))
                : try await api.upload(path("messages"), fields: ["data": JSON.object(body).text], files: item.files)
            // The socket may already have brought it, or an edit since the answer.
            if messageBySeq[sent.seq] == nil { index(merge(messages, [sent])) }
            discard(item.id)
        } catch {
            if let failure = error as? Failure, failure.status < 500 { return setError(failure.message, on: item.id) }
            setError(Outgoing.waiting, isWaiting: true, on: item.id)
            // A short gap can pass without the socket noticing.
            if isConnected { resend(after: 5) }
        }
    }
    func discard(_ id: String) {
        guard let i = outgoing.firstIndex(where: { $0.id == id }) else { return }
        outgoing.remove(at: i).files.forEach { $0.remove() }
        // One at a time: a workspace that was left may still be sending beside the one that replaced it.
        Store.update(outgoingKey) { (saved: inout [Outgoing]) in saved.removeAll { $0.id == id } }
    }
    private func setError(_ error: String?, isWaiting: Bool = false, on id: String) {
        guard let i = outgoing.firstIndex(where: { $0.id == id }) else { return }
        (outgoing[i].error, outgoing[i].isWaiting) = (error, isWaiting)
        Store.update(outgoingKey) { (saved: inout [Outgoing]) in
            if let j = saved.firstIndex(where: { $0.id == id }) {
                (saved[j].error, saved[j].isWaiting) = (error, isWaiting)
            }
        }
    }

    func react(_ emoji: String, to message: Message) {
        perform("reaction", ["seq": .int(message.seq), "emoji": .string(emoji)])
    }
    func delete(_ message: Message) {
        perform("messages", ["seq": .int(message.seq)], method: "DELETE")
    }
    func url(for message: Message) -> URL? {
        guard message.seq > 0, let channel = channelByID[message.channel] else { return nil }
        return URL(string: address(channel) + (message.thread.map { "?thread=\($0)&m=\(message.seq)" } ?? "?m=\(message.seq)"))
    }
    func address(_ channel: Channel) -> String {
        AppEnvironment.webURL.absoluteString.trimmingSuffix("/") + channel.path(slug: space.slug, members: state.members)
    }

    func read(_ channel: Channel) {
        guard channel.unread > 0, isVisible, isConnected, lastRead[channel.id] ?? 0 < channel.last else { return }
        lastRead[channel.id] = channel.last
        Task {
            do { let _: Empty = try await call("read", ["channel": .string(channel.id), "seq": .int(channel.last)]) } catch { lastRead[channel.id] = nil }
        }
    }
    func markThreadSeen(_ root: Int, through seq: Int) {
        guard isVisible, seq > threadSeen[root] ?? 0 else { return }
        threadSeen[root] = seq
        Store.write(cacheKey + ":threads", threadSeen)
    }

    // MARK: Typing

    func noteTyping(channel: String, thread: Int?, reply: Int?) {
        guard isConnected, isVisible else { return }
        typingIdle?.cancel()
        typingIdle = Task {
            try? await Task.sleep(for: .seconds(Limits.typingIdle))
            if !Task.isCancelled { stopTyping() }
        }
        if let typing, typing.channel == channel, typing.thread == thread, typing.reply == reply,
           Date.now.timeIntervalSince(typing.sentAt) < Limits.typingRefresh { return }
        typing = (channel, thread, reply, .now)
        var body: [String: JSON] = ["type": "typing", "channel": .string(channel)]
        if let thread { body["thread"] = .int(thread) }
        if let reply { body["reply"] = .int(reply) }
        send(JSON.object(body).text)
    }
    func stopTyping() {
        guard typing != nil else { return }
        typingIdle?.cancel()
        typing = nil
        send(#"{"type":"typing-stop"}"#)
    }

    func isEmailOpen(_ email: Message) -> Bool { emailFolds[email.seq] ?? (email.text.count < 600) }
    func toggleEmail(_ email: Message) {
        let isOpen = isEmailOpen(email)
        emailFolds[email.seq] = emailFolds[email.seq] == nil ? !isOpen : nil
        Store.write(cacheKey + ":emails", emailFolds)
    }

    func isNoteOpen(_ key: String, default isOpen: Bool) -> Bool { noteFolds[key] ?? isOpen }
    func toggleNote(_ key: String, default isOpen: Bool) {
        noteFolds[key] = noteFolds[key] == nil ? !isOpen : nil
        Store.write(cacheKey + ":notes", noteFolds)
    }

    // MARK: Polls

    /// Shown at once. The next sync carries what the server made of it.
    func vote(_ poll: LiveDocument.Poll, _ choice: String) {
        guard let id = poll.id else { return }
        pollTaps.append(PollTap(poll: id, choice: choice, on: state.polls?[id]?[choice]?.contains(user) != true, several: poll.several))
        let tap = pollTaps.last!, previous = pollWrites
        showPolls()
        // One at a time, so quick taps reach the server in the order they were made.
        pollWrites = Task {
            await previous?.value
            do {
                let _: Empty = try await call("poll", ["poll": .string(tap.poll), "choice": .string(tap.choice), "on": .bool(tap.on)])
                savedPolls = script.polls(savedPolls, with: [tap])
            } catch { report(error) }
            pollTaps.removeAll { $0.id == tap.id }
            showPolls()
        }
    }
    private func showPolls() {
        let next = script.polls(savedPolls, with: pollTaps)
        guard state.polls != next else { return }
        state.polls = next
        refreshScript()
    }

    // MARK: Lists

    /// What others added to lists this person hasn't opened since, newest first.
    var freshItems: [(item: ListItem, list: TripList)] { unseenItems.filter { $0.item.n > listsLooked[$0.list.id] ?? 0 } }
    private var unseenItems: [(item: ListItem, list: TripList)] {
        guard let trip, let lists else { return [] }
        return lists.fresh.compactMap { fresh in
            guard let list = trip.lists.first(where: { $0.id == fresh.list }), let item = list.items.first(where: { $0.id == fresh.item }) else { return nil }
            return (item, list)
        }
    }
    /// Writes go out one at a time, so quick taps reach the server in the order they were made. False when it refused.
    @discardableResult
    func updateLists(_ operation: [String: JSON]) -> Task<Bool, Never> {
        updateLists([operation])
    }
    @discardableResult
    func updateLists(_ operations: [[String: JSON]]) -> Task<Bool, Never> {
        let write = writeLists(operations)
        return Task {
            switch await write.value {
            case .saved: return true
            case .refused: return false
            case .locked(let notice):
                guard let single = operations.first, operations.count == 1,
                      let next = await askFirst(notice, single) else { return false }
                return await updateLists(next).value
            }
        }
    }
    struct Locked {
        let notice: String
        let removes: Bool
        /// The same change for the others to accept, where it can be one.
        var proposal: [String: JSON]?
        fileprivate let operation: [String: JSON]
        fileprivate let answer: CheckedContinuation<[String: JSON]?, Never>
    }
    /// What to send instead, or nothing to leave it as it is.
    private func askFirst(_ notice: String, _ operation: [String: JSON]) async -> [String: JSON]? {
        answerLocked(false)
        let name = operation["op"]?.string
        var proposal: [String: JSON]?
        if name == "remove-plan" { proposal = ["op": "propose", "plan": operation["plan"] ?? .null, "remove": true] }
        else if name == "edit-plan", ["date", "end", "time", "endTime"].contains(where: { operation[$0] != nil }) {
            proposal = operation.filter { !["confirmed", "ref", "info"].contains($0.key) }.merging(["op": "propose"]) { $1 }
        }
        var removes = name?.hasPrefix("remove") == true
        if name == "accept", case .array(let ids)? = operation["proposals"] {
            let accepted = ids.compactMap(\.string)
            let removals = state.trip?.proposals?.filter { $0.times == nil && accepted.contains($0.id) } ?? []
            removes = removals.contains(where: changesBooked)
        }
        return await withCheckedContinuation { locked = Locked(notice: notice, removes: removes, proposal: proposal, operation: operation, answer: $0) }
    }
    func answerLocked(_ yes: Bool) { settleLocked { yes ? $0.operation.merging(["override": true]) { $1 } : nil } }
    func proposeLocked() { settleLocked(\.proposal) }
    private func settleLocked(_ next: (Locked) -> [String: JSON]?) {
        guard let asked = locked else { return }
        locked = nil
        asked.answer.resume(returning: next(asked))
    }
    /// Removes an item or list and shows a 3-second Undo strip when the server returns an undo token.
    @discardableResult
    func removeWithUndo(_ operation: [String: JSON], text: String) -> Task<Bool, Never> {
        let write = writeLists([operation])
        return Task {
            switch await write.value {
            case .saved(let answer):
                if let token = answer.results.first?.undo { showUndo(text, token: token) }
                return true
            case .refused: return false
            case .locked(let notice):
                guard let next = await askFirst(notice, operation) else { return false }
                return await removeWithUndo(next, text: text).value
            }
        }
    }
    /// The new list's id, or nil when the server refused.
    func addList(_ list: [String: JSON]) async -> String? {
        guard case .saved(let answer) = await writeLists([list.merging(["op": "add-list"]) { $1 }]).value else { return nil }
        return answer.results.first?.list
    }
    private nonisolated struct ListAnswer: Decodable, Sendable {
        nonisolated struct Result: Decodable, Sendable { var list: String?; var undo: String? }
        var results: [Result]
    }
    private enum Write { case saved(ListAnswer), refused, locked(String) }
    private func writeLists(_ operations: [[String: JSON]]) -> Task<Write, Never> {
        let previous = listWrites
        let write = Task { () -> Write in
            _ = await previous?.value
            do {
                return .saved(try await call("lists", ["ops": .array(operations.map(JSON.object))]))
            } catch {
                // Drop every tap shown early. Those still on their way come back with their own sync.
                setTrip(savedTrip)
                if let failure = error as? Failure, failure.status == 409, operations.count == 1 { return .locked(failure.message) }
                report(error)
                return .refused
            }
        }
        listWrites = write
        return write
    }
    private func setTrip(_ trip: Trip?) {
        guard state.trip != trip else { return }
        state.trip = trip
        refreshScript()
    }
    private func change(_ item: ListItem, _ edit: (inout ListItem) -> Void) {
        guard var trip = state.trip else { return }
        for l in trip.lists.indices {
            if let i = trip.lists[l].items.firstIndex(where: { $0.id == item.id }) { edit(&trip.lists[l].items[i]) }
        }
        if let i = trip.unlisted?.firstIndex(where: { $0.id == item.id }) { edit(&trip.unlisted![i]) }
        setTrip(trip)
    }
    /// Moves something to another day, or puts it on the itinerary. What is confirmed stays put until the person says yes.
    func move(_ item: ListItem, plan: Plan?, to date: String) {
        if plan?.confirmed != true, let times = script.move(plan?.times, to: .init(date: date), type: item.type) {
            change(item) { item in
                guard let plan else { item.plans = (item.plans ?? []) + [Plan(new: times, by: user)]; return }
                if let i = item.plans?.firstIndex(where: { $0.id == plan.id }) { item.plans?[i].times = times }
            }
        }
        if let plan { updateLists(["op": "edit-plan", "plan": .string(plan.id), "date": .string(date)]) }
        else { updateLists(["op": "schedule", "item": .string(item.id), "date": .string(date)]) }
    }
    private func changesBooked(_ proposal: Proposal) -> Bool {
        state.trip?.item(proposal.item)?.item.plans?.contains { $0.id == proposal.plan && $0.confirmed == true } == true
    }
    /// Makes proposals part of the itinerary. What is booked stays put until the person says yes.
    func accept(_ ids: [String]) {
        if var trip = state.trip, let all = trip.proposals {
            let taken = all.filter { ids.contains($0.id) }
            if !taken.contains(where: changesBooked) {
                trip.proposals = all.filter { !ids.contains($0.id) }
                setTrip(trip)
                for proposal in taken {
                    guard let item = trip.item(proposal.item)?.item else { continue }
                    change(item) { item in
                        guard let plan = proposal.plan else {
                            // Someone may have planned it for that day since. Then the server decides which plan it changes.
                            guard let times = proposal.times, item.plans?.contains(where: { $0.times.date == times.date }) != true else { return }
                            var added = Plan(new: times.times, by: proposal.by)
                            (added.id, added.zone, added.endZone) = (proposal.id, times.zone, times.endZone)
                            (item.plans, item.suggested) = ((item.plans ?? []) + [added], nil)
                            return
                        }
                        guard let times = proposal.times else { item.plans?.removeAll { $0.id == plan }; return }
                        if let i = item.plans?.firstIndex(where: { $0.id == plan }) {
                            item.plans?[i].times = times.times
                            item.plans?[i].ok = nil
                        }
                    }
                }
            }
        }
        updateLists(["op": "accept", "proposals": .array(ids.map(JSON.string))])
    }
    func turnDown(_ ids: [String], _ name: String?) {
        if var trip = state.trip {
            trip.proposals?.removeAll { ids.contains($0.id) }
            setTrip(trip)
        }
        let operation: [String: JSON] = ["op": "dismiss", "proposals": .array(ids.map(JSON.string))]
        let write = updateLists(operation)
        Task {
            guard await write.value else { return }
            showUndo(name.map { "Dismissed the proposal for \($0)" } ?? "Dismissed \(ids.count) proposal\(ids.count == 1 ? "" : "s")") { self.updateLists(operation.merging(["undo": true]) { $1 }) }
        }
    }
    /// Hides warnings for everyone, until it moves.
    func allow(_ item: String, plan: String, _ warnings: [String]) {
        if let item = state.trip?.item(item)?.item {
            let fine = (item.plans?.first { $0.id == plan }?.ok ?? []) + warnings
            change(item) { item in if let i = item.plans?.firstIndex(where: { $0.id == plan }) { item.plans?[i].ok = fine } }
        }
        updateLists(["op": "allow", "plan": .string(plan), "warnings": .array(warnings.map(JSON.string))])
    }
    func vote(_ item: ListItem, _ level: VoteLevel?) {
        change(item) { ($0.votes[user], $0.suggested) = (level, level == nil ? $0.suggested : nil) }
        updateLists(["op": "vote", "item": .string(item.id), "level": JSON(level?.rawValue)])
    }
    func setState(_ item: ListItem, _ next: ItemState) {
        change(item) {
            $0.state = next
            if next != .idea { $0.trashed = nil }
        }
        updateLists(["op": "set-state", "item": .string(item.id), "state": .string(next.rawValue)])
    }
    /// Makes something an agent only mentioned a real item, or takes it away again.
    func keep(_ item: ListItem) {
        change(item) {
            $0.suggested = nil
            $0.trashed = nil
        }
        updateLists(["op": "keep-item", "item": .string(item.id)])
    }
    func setTrashed(_ item: ListItem, _ trashed: Bool) {
        let priorState = item.state
        change(item) {
            $0.trashed = trashed ? true : nil
            if trashed, $0.state != .idea { $0.state = .idea }
            if !trashed { $0.suggested = nil }
        }
        let write = writeLists([["op": "set-trashed", "item": .string(item.id), "trashed": .bool(trashed)]])
        guard trashed else { return }
        Task {
            if case .saved = await write.value {
                showUndo("Moved \(item.name) to the dumpster") { [weak self] in
                    guard let self else { return }
                    self.change(item) {
                        $0.trashed = nil
                        if priorState != .idea { $0.state = priorState }
                    }
                    var ops: [[String: JSON]] = [["op": "set-trashed", "item": .string(item.id), "trashed": .bool(false)]]
                    if priorState != .idea { ops.append(["op": "set-state", "item": .string(item.id), "state": .string(priorState.rawValue)]) }
                    self.updateLists(ops)
                }
            }
        }
    }
    func dismiss(_ item: ListItem) {
        removeWithUndo(["op": "remove-item", "item": .string(item.id)], text: "Dismissed \(item.name)")
    }
    func setCover(_ item: ListItem, _ photo: String) {
        change(item) { $0.photo = photo }
        updateLists(["op": "edit-item", "item": .string(item.id), "photo": .string(photo)])
    }
    /// Uploads files and attaches them. The next sync brings them.
    func attach(_ files: [Attachment], to item: ListItem) async {
        defer { files.forEach { $0.remove() } }
        do { let _: Empty = try await api.upload(path("attach"), fields: ["item": item.id], files: files) } catch { report(error) }
    }
    func setDone(_ item: ListItem, _ done: Bool) {
        change(item) { $0.done = done ? true : nil }
        updateLists(["op": "set-done", "item": .string(item.id), "done": .bool(done)])
    }
    func moveLists(_ order: [String]) {
        guard var trip = state.trip, order != trip.lists.map(\.id) else { return }
        trip.lists = ordered(trip.lists, by: order)
        setTrip(trip)
        // Show every move at once, but send only the latest order after the write in flight.
        let isSaving = listOrder != nil
        listOrder = order
        guard !isSaving else { return }
        Task {
            while let pending = listOrder {
                let done = await updateLists(["op": "reorder-lists", "order": .array(pending.map(JSON.string))]).value
                if listOrder == pending {
                    listOrder = nil
                    if !done { setTrip(savedTrip) }
                }
            }
        }
    }
    private func ordered(_ lists: [TripList], by order: [String]) -> [TripList] {
        let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        return lists.enumerated().sorted { (rank[$0.element.id] ?? order.count, $0.offset) < (rank[$1.element.id] ?? order.count, $1.offset) }.map(\.element)
    }
    func seeList(_ id: String) {
        guard isVisible, isConnected else { return }
        if let added = freshItems.first(where: { $0.list.id == id }) {
            listsLooked[id] = added.item.n
            Store.write(cacheKey + ":lists-looked", listsLooked)
        }
        // The server keeps one mark for all lists, so it waits until every list with something new was open.
        let latest = unseenItems.first?.item.n ?? 0
        guard freshItems.isEmpty, latest > listsSeen else { return }
        listsSeen = latest
        Task {
            // Only the newest attempt may ask for another, or two refusals would retry each other forever.
            if await !updateLists(["op": "seen"]).value, listsSeen == latest { listsSeen = 0 }
        }
    }

    // MARK: Connection

    /// Reconnects if no socket is open or in flight (for example after a 4001 close whose refresh succeeded).
    func reconnectIfIdle() {
        guard socket == nil else { return }
        resume()
    }
    /// The app came to the front.
    func resume() {
        Telemetry.breadcrumb("room", "resume", data: ["space": space.slug, "connected": isConnected])
        isVisible = true
        failures = 0
        dayChanged()
        if isConnected { send("visible") }
        checkConnection()
    }
    /// It may be another day since the last look, also because the phone is in another time zone.
    func dayChanged() { refreshScript() }
    /// The app left the front. iOS stops it shortly after, so the socket closes instead of dying silently, except in a huddle.
    func pause() {
        Telemetry.breadcrumb("room", "pause", data: ["space": space.slug, "connected": isConnected, "huddle": huddle.isJoined])
        isVisible = false
        stopTyping()
        saveNow()
        if huddle.isJoined { return send("hidden") }
        closeSocket()
    }
    func close() {
        isVisible = false
        huddle.reset()
        answerLocked(false)
        saveNow()
        closeSocket()
        noticeTimer?.cancel()
        undoTimer?.cancel()
    }
    private func closeSocket() {
        for task in [retry, timeout, heartbeat, offlineNotice, receiver, preloading] { task?.cancel() }
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        isConnected = false
        isOffline = false
    }

    func send(_ text: String) {
        socket?.send(.string(text)) { _ in }
    }
    func send(_ data: Data) {
        socket?.send(.data(data)) { _ in }
    }

    func connect() {
        Telemetry.breadcrumb("room", "connect", data: ["space": space.slug, "since": state.seq])
        retry?.cancel()
        receiver?.cancel()
        socket?.cancel(with: .goingAway, reason: nil)
        let socket = api.socket(path("socket?since=\(state.seq)"))
        self.socket = socket
        socket.resume()
        expectReply(within: 15)
        receiver = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    let message = try await socket.receive()
                    guard let self, self.socket === socket else { return }
                    let data = switch message {
                    case .string(let text): Data(text.utf8)
                    case .data(let data): data
                    @unknown default: Data()
                    }
                    if data == Data("pong".utf8) {
                        self.timeout?.cancel()
                        continue
                    }
                    let event: ServerEvent?
                    do { event = try await Self.decode(data) } catch {
                        Telemetry.capture(error, context: "room.decode", data: ["space": self.space.slug, "bytes": data.count])
                        continue
                    }
                    guard let event else { continue }
                    guard self.socket === socket else { return }
                    if case .sync(let sync) = event, sync.state.me != self.user {
                        Telemetry.capture(message: "Sync user mismatch", context: "room.sync", data: ["space": self.space.slug])
                        continue
                    }
                    if self.isConnected { self.timeout?.cancel() } else if case .sync = event { self.timeout?.cancel() }
                    self.receive(event)
                } catch {
                    guard let self, self.socket === socket else { return }
                    self.lost(code: socket.closeCode.rawValue)
                    return
                }
            }
        }
    }
    @concurrent private nonisolated static func decode(_ data: Data) async throws -> ServerEvent? { try ServerEvent(json: data) }

    private func lost(code: Int = 0) {
        Telemetry.breadcrumb("room", "lost", data: ["space": space.slug, "code": code, "failures": failures, "visible": isVisible])
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        timeout?.cancel()
        heartbeat?.cancel()
        typing = nil
        isConnected = false
        presence.huddles = [:]
        presence.typing = []
        huddle.disconnected()
        // The session ended somewhere else, or this workspace is no longer theirs to open.
        if code == 4001 { return signedOut() }
        guard isVisible || huddle.isJoined else { return }
        if offlineNotice == nil || offlineNotice!.isCancelled {
            offlineNotice = Task {
                try? await Task.sleep(for: .seconds(2))
                if !Task.isCancelled, !isConnected { isOffline = true }
            }
        }
        let delay = min(15, 0.4 * pow(2, Double(failures)))
        failures += 1
        retry = Task {
            try? await Task.sleep(for: .seconds(delay))
            if !Task.isCancelled { connect() }
        }
    }
    private func expectReply(within seconds: Double) {
        timeout?.cancel()
        timeout = Task {
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { lost() }
        }
    }
    private func checkConnection() {
        guard isConnected, socket != nil else { return connect() }
        send("ping")
        expectReply(within: 6)
    }
    /// Pings even in busy channels: the server holds back notifications only for people it heard from recently.
    private func startHeartbeat() {
        heartbeat?.cancel()
        heartbeat = Task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(25))
                if !Task.isCancelled { checkConnection() }
            }
        }
    }

    private func receive(_ event: ServerEvent) {
        switch event {
        case .joined(let joined): huddle.joined(joined)
        case .signal(let signal): huddle.signal(signal)
        case .presence(let next): receive(next)
        case .sync(let sync): receive(sync)
        }
    }

    private func receive(_ next: Presence) {
        if let now = next.now { clockOffset = now - Date.now.timeIntervalSince1970 * 1000 }
        if let progress = next.progress, progress != state.progress { state.progress = progress }
        var shown = next
        // Both are read above, and keeping them would make every presence differ.
        shown.now = nil
        shown.progress = nil
        if shown != presence { presence = shown }
        huddle.update(shown.huddles)
    }

    private func receive(_ sync: ServerEvent.Sync) {
        guard sync.state.me == user else { return }
        let before = state
        var next = sync.state
        (savedTrip, savedPolls) = (next.trip, next.polls)
        if !pollTaps.isEmpty { next.polls = script.polls(next.polls, with: pollTaps) }
        if let listOrder, let trip = next.trip { next.trip?.lists = ordered(trip.lists, by: listOrder) }
        if next != state {
            state = next
            if before.members != next.members || before.channels != next.channels || memberByID.isEmpty { indexState() }
            refreshScript()
        }
        if sync.reset {
            endedChannels = []
            endedThreads = []
            loadedThreads = []
            fetched = [:]
        }
        for message in sync.messages where fetched[message.seq] != nil { fetched[message.seq] = .some(message) }
        let removed = Set(sync.messages.filter(\.deleted).map(\.seq))
        if let shown = banner?.seq, sync.reset || removed.contains(shown) { banner = nil }
        for i in outgoing.indices where outgoing[i].message.quote.map({ removed.contains($0.seq) }) ?? false { outgoing[i].message.quote = nil }
        if sync.reset { index(merge([], sync.messages)) } else if !sync.messages.isEmpty { index(merge(messages, sync.messages, since: before.seq)) }
        for message in sync.messages where message.author == user { discard(message.clientId) }

        trackThreads(sync, before: before)
        if !sync.isFirst { announce(sync.messages.filter { $0.seq > before.seq }) }

        offlineNotice?.cancel()
        isOffline = false
        failures = 0
        if !isConnected {
            Telemetry.breadcrumb("room", "sync", data: [
                "space": space.slug, "seq": state.seq, "channels": state.channels.count, "messages": messages.count,
                "reset": sync.reset, "hasTrip": state.trip != nil, "hasLists": lists != nil, "hasItinerary": itinerary != nil,
            ])
            isConnected = true
            send(isVisible ? "visible" : "hidden")
            startHeartbeat()
            huddle.reconnected()
            loadRates()
            connected()
            resend()
        }
        cache()
        preloadSoon()
    }

    private func preloadSoon() {
        guard isVisible else { return }
        // One that is running finishes first, and then looks for what this change brought.
        guard !isPreloading else { return preloadsAgain = true }
        preloading?.cancel()
        preloading = Task {
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled else { return }
            isPreloading = true
            defer {
                isPreloading = false
                if preloadsAgain { preloadsAgain = false; preloadSoon() }
            }
            // Low Data Mode or a lost connection ends it. The next change tries again.
            try? await preload()
        }
    }
    /// Loads what someone may want to read without a connection: replies, the latest pages, and the HTML and pictures in them,
    /// in recent messages and on the lists.
    private func preload() async throws {
        let api = api.ahead
        let stale = messages.filter { root in
            guard root.thread == nil, let summary = root.threadSummary, summary.count > 0, !loadedThreads.contains(root.seq) else { return false }
            return thread(root.seq).last?.seq ?? 0 < summary.lastSeq
        }
        for root in stale.suffix(30) { do { try await loadThread(channel: root.channel, root: root.seq, api: api) } catch is Failure { continue } }
        if !stale.isEmpty { cache() }
        var pages: [String] = []
        for page in state.artifacts {
            do { pages.append(String(decoding: try Data(contentsOf: try await FileCache.file(documentPath(page), api: api)), as: UTF8.self)) } catch is Failure { continue }
        }
        let inPages = script.needs(pages), inMessages = script.needs(messages.lazy.filter { !$0.deleted && ($0.text.contains(":::") || $0.text.contains("![")) }.suffix(100).map(\.text))
        // A server that can't say which version it is leaves the frames for later. Photos don't depend on it.
        do {
            let emailHTML = Array(messages.lazy.filter { !$0.deleted }.compactMap(\.html).suffix(30))
            try await SavedPages.save(
                inPages.html.map { .init(key: $0, isArtifact: true) } +
                (Array(inMessages.html.suffix(30)) + emailHTML).map { .init(key: $0, isArtifact: false) },
                space: space.id, api: api,
            )
        } catch is Failure {}
        // Tickets and boarding passes have to open where there is no signal.
        for file in items.values.flatMap({ refs($0.id) }).flatMap({ [$0.file].compactMap(\.self) + ($0.message?.files ?? []) }) where file.size < 20_000_000 {
            do { _ = try await FileCache.file(filePath(file.key), api: api) } catch is Failure { continue }
        }
        for photo in script.pictures() + inPages.photos + inMessages.photos {
            // One that is gone or refused says nothing about the next.
            do { _ = try await FileCache.file(photoPath(photo), api: api) } catch is Failure { continue }
        }
    }
    func documentPath(_ page: Artifact) -> String { path("document?key=\(escaped(page.key))") }

    /// Remembers where unread replies begin before reading the channel moves its own marker past them.
    private func trackThreads(_ sync: ServerEvent.Sync, before: RoomState) {
        var seen = threadSeen
        for message in sync.messages {
            if sync.isFirst {
                guard let summary = message.threadSummary, summary.authors.first != user, seen[message.seq] == nil,
                      let read = channelByID[message.channel]?.read, summary.lastSeq > read else { continue }
                seen[message.seq] = read
            } else if message.seq > before.seq, let root = message.thread, !message.deleted, message.author != user, seen[root] == nil {
                seen[root] = before.seq
            }
        }
        guard seen != threadSeen else { return }
        threadSeen = seen
        Store.write(cacheKey + ":threads", seen)
    }

    private func announce(_ arrived: [Message]) {
        guard isVisible else { return }
        let missed = arrived.last { message in
            !isShowing(message) && script.notifies(message, rootAuthor: message.thread.flatMap { root in messageBySeq[root]?.author })
        }
        guard let missed else { return }
        if state.preferences.notify.sound { AudioServicesPlaySystemSound(1003) }
        banner = missed
    }

    /// Without rates, prices show as entered. A failed load is tried again on the next connection.
    private func loadRates() {
        guard !loadingRates, rates == nil || Date.now.timeIntervalSince1970 * 1000 - rates!.at > 3_600_000 else { return }
        loadingRates = true
        Task {
            if let next: Rates? = try? await call("rates"), let next {
                rates = next
                refreshScript()
                cache()
            }
            loadingRates = false
        }
    }

    // MARK: Cache

    private func cache() {
        guard saving == nil else { return }
        saving = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { saveNow() }
        }
    }
    private func saveNow() {
        saving?.cancel()
        saving = nil
        guard !state.me.isEmpty else { return }
        var state = state
        // Taps shown ahead of the server stay out of the cache: a refused one must not come back on the next launch.
        (state.trip, state.polls) = (savedTrip, savedPolls)
        let recent = state.channels.flatMap { timeline($0.id).suffix(Limits.history) }
        Store.write(cacheKey, Saved(state: state, messages: recent + recent.flatMap { thread($0.seq).suffix(Limits.history) }, rates: rates))
    }
    /// Drops everything this phone kept of a workspace this person can no longer open.
    static func forget(_ space: String, user: String) {
        for item in Store.read("room:\(user):\(space):outgoing", as: [Outgoing].self) ?? [] { item.files.forEach { $0.remove() } }
        Store.erase(naming: space)
        FileCache.erase(space: space)
        DayActivities.end(space: space)
    }

    /// A channel made here is usable before the socket mentions it.
    func add(_ channel: Channel) {
        guard channelByID[channel.id] == nil else { return }
        state.channels.append(channel)
        indexState()
        refreshScript()
    }
}

nonisolated extension String {
    func trimmingSuffix(_ suffix: String) -> String { hasSuffix(suffix) ? String(dropLast(suffix.count)) : self }
}

extension JSON {
    init(_ rule: NotifyRule) {
        self = .object([("level", rule.level?.rawValue), ("agents", rule.agents?.rawValue)].reduce(into: [:]) { fields, field in
            if let value = field.1 { fields[field.0] = .string(value) }
        })
    }
}
