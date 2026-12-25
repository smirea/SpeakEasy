import Core
import Foundation
import Observation

/// Where the person is in a workspace. The same state drives every layout, so folding, rotating or resizing keeps their place.
@Observable final class Navigator {
    nonisolated enum Place: Hashable, Codable, Sendable { case channel(String), lists }
    /// What opens beside a place where both fit, and on top of it where they don't.
    enum Companion: Hashable { case thread(Int), page(String), itinerary }
    enum Step: Hashable { case place(Place), companion(Companion) }
    struct Jump: Equatable {
        var message: Int
        var id = UUID()
    }
    enum Sheet: Identifiable, Hashable {
        case settings, member(String), newAgent, newChannel, editChannel(String), newWorkspace, newEmoji, invite, notifications, details(String), manageWorkspaces
        /// Everything about a place.
        case item(String, plan: String? = nil)
        /// A page something on the trip points at, to read without leaving it.
        case page(String)
        /// What a list says about it, to change.
        case editItem(String)
        /// Something on the itinerary, or something to put there.
        case plan(item: String?, plan: String?, date: String?)
        var id: Self { self }
    }

    unowned let room: Room
    /// Set by the layout. Nothing else looks at the width.
    var isCompact = true
    private(set) var place: Place?
    private var opened: Companion?
    /// The itinerary leaves with trip planning, even while it is open.
    private(set) var companion: Companion? {
        get { opened == .itinerary && room.trip == nil ? nil : opened }
        set { opened = newValue }
    }
    private(set) var jump: Jump?
    private(set) var threadJump: Jump?
    /// The list, or item on a list, to bring into view.
    var listTarget: String?
    /// The item on the itinerary to bring into view.
    var itineraryTarget: String?
    /// The list on the lists screen, which reopens there.
    var list: String? { didSet { Store.write("list:\(room.space.id)", list) } }
    /// A page's own older version, by page.
    var pinnedPages: [String: Artifact] = [:]
    var sheet: Sheet?
    /// A map that covers everything. Sheets then open over it.
    var map: MapState?
    /// The item to bring into view on the page that is open.
    private(set) var pageItem: String?
    /// Whether the side panel is tucked away where it would stand beside the rest.
    private(set) var isPanelHidden = Store.read(panelKey) ?? false
    private static let panelKey = "panel-hidden"
    func hidePanel(_ hidden: Bool) {
        isPanelHidden = hidden
        Store.write(Self.panelKey, hidden)
    }
    @ObservationIgnored let drafts: Drafts

    private var key: String { "place:\(room.user):\(room.space.id)" }

    init(room: Room) {
        self.room = room
        drafts = Drafts(room: room)
        place = Store.read(key)
        list = Store.read("list:\(room.space.id)")
    }

    /// Side by side there is always something open. Alone, the home screen comes first.
    var shownPlace: Place? {
        if let place, isAvailable(place) { return place }
        return isCompact ? nil : room.orderedChannels.first.map { .channel($0.id) }
    }
    /// The one last open, as long as it exists.
    var shownList: TripList? {
        let lists = room.trip?.lists ?? []
        return lists.first { $0.id == list } ?? lists.first
    }
    private func isAvailable(_ place: Place) -> Bool {
        switch place {
        case .channel(let id): room.channel(id) != nil
        case .lists: room.trip != nil
        }
    }
    var channel: Channel? {
        guard case .channel(let id) = shownPlace else { return nil }
        return room.channel(id)
    }
    /// Conversations and threads on screen that rest at their end, where a new message comes into view by itself.
    @ObservationIgnored private var following: Set<String> = []
    func follow(channel: String, thread: Int? = nil, _ isFollowing: Bool) {
        let id = Drafts.id(channel: channel, thread: thread)
        if isFollowing { following.insert(id) } else { following.remove(id) }
    }
    func isShowing(_ message: Message) -> Bool { sheet == nil && following.contains(Drafts.id(channel: message.channel, thread: message.thread)) }

    var path: [Step] {
        get {
            // The itinerary also opens straight from the home screen, and goes back there.
            (shownPlace.map { [.place($0)] } ?? []) + (companion.map { [.companion($0)] } ?? [])
        }
        set {
            if let companion, !newValue.contains(.companion(companion)) { close() }
            if newValue.isEmpty { leave() }
        }
    }

    func go(_ next: Place) {
        room.banner = nil
        map = nil
        if next != place { forget() }
        place = next
        listTarget = nil
        Store.write(key, next)
    }
    func leave() {
        place = nil
        forget()
        Store.write(key, Place?.none)
    }
    private func forget() {
        companion = nil
        jump = nil
        threadJump = nil
    }
    /// The message is in view, so coming back to its conversation doesn't scroll there again.
    func arrived(_ done: Jump) {
        if jump == done { jump = nil }
        if threadJump == done { threadJump = nil }
    }
    func openThread(_ root: Int, message: Int? = nil) {
        settle()
        companion = .thread(root)
        threadJump = message.map { Jump(message: $0) }
    }
    /// At something on it, when that is why it opens.
    func openPage(_ page: Artifact, at item: String? = nil) {
        map = nil
        pageItem = item
        settle()
        if shownPlace == nil, room.channel(page.channel) != nil { go(.channel(page.channel)) }
        companion = .page(page.id)
    }
    func close() { companion = nil }
    /// A wide layout shows a channel before anyone picks one. Once something opens beside it, folding has to stay there.
    private func settle() { if place == nil, let shownPlace { go(shownPlace) } }

    /// Starts a message where the person is: in the open thread, the page's channel or the channel itself.
    func discuss(_ text: String) {
        (sheet, map) = (nil, nil)
        guard let home = pageChannel ?? channel?.id ?? room.orderedChannels.first?.id else { return }
        if case .thread(let root) = companion { drafts.append(text, to: Drafts.id(channel: home, thread: root)) } else { draft(text, in: home) }
    }
    /// Puts text in a channel's composer and shows it.
    func draft(_ text: String, in channel: String) {
        drafts.append(text, to: channel)
        if shownPlace != .channel(channel) { go(.channel(channel)) } else if isCompact { close() }
    }
    private var pageChannel: String? {
        guard case .page(let id) = companion else { return nil }
        return room.state.artifacts.first { $0.id == id }?.channel
    }

    /// Takes the person to a message wherever it is, in this channel or another.
    func show(_ seq: Int, thread: Int? = nil) {
        room.banner = nil
        sheet = nil
        map = nil
        Task {
            guard let message = await room.fetch(seq) else {
                // The thread's own root may still be here when the reply isn't.
                if let thread { return show(thread) }
                // Nil here means the server never answered.
                return room.say(room.resolve(seq) == nil ? "That message isn’t saved here. Try again once you’re back online." : "Message unavailable.")
            }
            guard room.channel(message.channel) != nil else { return room.say("That channel isn’t available.") }
            if message.deleted, message.threadSummary?.count ?? 0 == 0 { return room.say("That message was deleted.") }
            if place != .channel(message.channel) { go(.channel(message.channel)) }
            if let root = message.thread {
                openThread(root, message: seq)
                if !isCompact { jump = Jump(message: root) }
            } else {
                if isCompact { companion = nil }
                jump = Jump(message: seq)
            }
        }
    }

    /// The lists, at a list or item. Something that is on no list is on the itinerary.
    func openList(_ target: String?) {
        guard room.trip != nil else { return room.say("Trip planning is off in this workspace.") }
        if let target, let found = room.trip?.item(target), found.list == nil { return openItinerary(target) }
        go(.lists)
        if room.trip?.lists.contains(where: { $0.id == target }) == true { list = target } else { listTarget = target }
    }
    func openItinerary(_ target: String? = nil) {
        guard room.trip != nil else { return room.say("Trip planning is off in this workspace.") }
        map = nil
        settle()
        companion = .itinerary
        itineraryTarget = target
    }

    /// Whether the place a link names is already on this phone.
    func has(_ link: RoomLink) -> Bool {
        if link.isLists || link.isItinerary { return room.trip != nil }
        guard let channel = link.channel(in: room.channels, members: room.state.members) else { return false }
        return link.page.map { id in room.pages(channel.id).contains { $0.id == id } } ?? true
    }
    func open(_ link: RoomLink) {
        // An item opens over whatever is being read.
        if let target = link.listTarget, room.items[target] != nil { return sheet = .item(target) }
        sheet = nil
        if link.isLists { return openList(link.listTarget) }
        if link.isItinerary { return openItinerary(link.listTarget) }
        if let seq = link.message ?? link.thread { return show(seq, thread: link.thread) }
        guard !link.channelPath.isEmpty else { return }
        guard let channel = link.channel(in: room.channels, members: room.state.members) else { return room.say("This channel isn’t available.") }
        go(.channel(channel.id))
        if let id = link.page {
            if let page = room.pages(channel.id).first(where: { $0.id == id }) { openPage(page) } else { room.say("Page unavailable in this channel.") }
        }
    }
}

/// Unsent text per conversation. It outlives the screen it was typed on, and a restart.
@Observable final class Drafts {
    nonisolated struct Draft: Codable, Equatable, Sendable {
        var text = ""
        var reply: Quote?
        var isEmpty: Bool { text.isEmpty && reply == nil }
    }
    @ObservationIgnored private let room: Room
    private var drafts: [String: Draft]
    /// Files can't be saved, but survive leaving the conversation.
    private(set) var files: [String: [Attachment]] = [:]
    private var key: String { "drafts:\(room.user):\(room.space.id)" }

    init(room: Room) {
        self.room = room
        drafts = Store.read("drafts:\(room.user):\(room.space.id)") ?? [:]
    }
    static func id(channel: String, thread: Int?) -> String { thread.map { "\(channel):\($0)" } ?? channel }
    subscript(id: String) -> Draft {
        get { drafts[id] ?? Draft() }
        set {
            guard drafts[id] ?? Draft() != newValue else { return }
            drafts[id] = newValue.isEmpty ? nil : newValue
            Store.write(key, drafts)
        }
    }
    /// Adds to what is already there, on its own line.
    func append(_ text: String, to id: String) { self[id].text = self[id].text.isEmpty ? text : self[id].text + "\n" + text }
    func setFiles(_ next: [Attachment], for id: String) { files[id] = next.isEmpty ? nil : next }
}
