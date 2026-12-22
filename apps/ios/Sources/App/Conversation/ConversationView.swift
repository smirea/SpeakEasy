import Core
import Feedback
import SwiftUI

struct ConversationView: View {
    let channel: Channel
    let room: Room
    let navigator: Navigator
    @State private var isAtEnd = true
    @State private var unreadAfter: Int?
    @State private var writer: Writer
    @Environment(\.theme) private var theme
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.scenePhase) private var phase

    init(channel: Channel, room: Room, navigator: Navigator) {
        self.channel = channel
        self.room = room
        self.navigator = navigator
        _writer = State(initialValue: Writer(channel: channel.id, room: room, navigator: navigator))
        _unreadAfter = State(initialValue: channel.unread > 0 && channel.read > 0 ? channel.read : nil)
    }

    private var messages: [Message] { room.timeline(channel.id).filter { !$0.deleted || $0.threadSummary?.count ?? 0 > 0 } }

    var body: some View {
        let outgoing = room.outgoing(channel: channel.id, thread: nil)
        MessageList(messages: { messages }, outgoing: outgoing, unreadAfter: unreadAfter, hasEarlier: { room.hasEarlier(channel: channel.id) },
                    loadEarlier: { try await room.loadEarlier(channel: channel.id) }, room: room, navigator: navigator, target: navigator.jump,
                    isAtEnd: $isAtEnd, sends: writer.sends, reply: writer.answer, edit: { writer.editing = $0 }, draft: writer.append) {
            if messages.isEmpty && outgoing.isEmpty && !room.hasEarlier(channel: channel.id) && !channel.isDirect { ChannelWelcome(channel: channel, room: room, navigator: navigator) }
        }
        .modifier(Writing(channel: channel, writer: writer) { above })
        .background(theme.surface)
        .navigationTitle(channel.isDirect ? room.title(channel) : "#" + channel.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .title) {
                Button { navigator.sheet = .details(channel.id) } label: {
                    Text(channel.isDirect ? room.title(channel) : "#" + channel.name).font(.headline).foregroundStyle(channel.isDirect ? theme.agent : theme.ink).lineLimit(1)
                }
                .accessibilityHint("Channel details")
            }
            // Beside the keyboard the side bar has room for three buttons, and sending needs one.
            if !hasSideBar || !writer.isFocused {
                ToolbarItem(placement: .primaryAction) { pages }
                ToolbarItem(placement: .primaryAction) { Button("Channel settings", systemImage: "gearshape") { navigator.sheet = .details(channel.id) } }
            }
        }
        .task(id: Read(isAtEnd: isAtEnd, last: channel.last, isConnected: room.isConnected, isActive: phase == .active)) {
            if isAtEnd, phase == .active { room.read(channel) }
        }
        .modifier(Following(channel: channel.id, isAtEnd: isAtEnd, navigator: navigator))
        .feedback(self)
    }
    private struct Read: Equatable { var isAtEnd: Bool, last: Int, isConnected: Bool, isActive: Bool }

    @ViewBuilder private var pages: some View {
        let pages = room.pages(channel.id)
        if pages.count == 1 {
            Button("Open page", systemImage: "doc.text") { navigator.openPage(pages[0]) }
        } else if !pages.isEmpty {
            Menu("Pages", systemImage: "doc.on.doc") {
                ForEach(pages) { page in Button(page.title, systemImage: page.isHTML ? "macwindow" : "doc.text") { navigator.openPage(page) } }
            }
        }
    }

    private var above: some View {
        VStack(alignment: .leading, spacing: 8) {
            ConversationStatus(channel: channel, room: room, navigator: navigator) { navigator.show($0) }
            if let joined = room.huddle.isJoined ? room.huddle.channel : nil, joined != channel.id {
                HuddleBar(channel: joined, isElsewhere: true, room: room, navigator: navigator)
            }
            if room.presence.huddles[channel.id] != nil || room.huddle.channel == channel.id {
                HuddleBar(channel: channel.id, room: room, navigator: navigator)
            }
            if channel.isDirect {
                Text("Only \(room.title(channel)) can post here. Everyone can read along.")
                    .font(.footnote).foregroundStyle(theme.muted).multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.vertical, 10)
                    .modifier(PagePadding())
            }
        }
        .animation(Motion.settle, value: room.presence.huddles[channel.id])
        .animation(Motion.settle, value: room.huddle.channel)
    }
}

/// Tells announcements that new messages come into view here.
private struct Following: ViewModifier {
    let channel: String
    var thread: Int?
    let isAtEnd: Bool
    let navigator: Navigator
    func body(content: Content) -> some View {
        content
            .onAppear { navigator.follow(channel: channel, thread: thread, isAtEnd) }
            .onChange(of: isAtEnd) { navigator.follow(channel: channel, thread: thread, isAtEnd) }
            // Something pushed on top hides it too.
            .onDisappear { navigator.follow(channel: channel, thread: thread, false) }
    }
}

struct PagePadding: ViewModifier {
    @Environment(\.pageMargin) private var margin
    func body(content: Content) -> some View { content.padding(.horizontal, margin) }
}

/// Lines above the composer: who is working, who is waiting and who is typing.
private struct ConversationStatus: View {
    let channel: Channel
    let room: Room
    let navigator: Navigator
    let jump: (Int) -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        let activity = (room.presence.activity[channel.id] ?? [:]).sorted { $0.key < $1.key }
        let waiting = room.isConnected && !channel.stopped ? room.state.integrations.filter { info in
            info.waiting.contains(channel.id) && room.presence.activity[channel.id]?[info.agent] == nil && !room.state.progress.contains { $0.agent == info.agent && $0.channel == channel.id }
        } : []
        let typing = channel.isDirect ? [] : room.typing(channel: channel.id, thread: nil)
        VStack(alignment: .leading, spacing: 6) {
            ForEach(activity, id: \.key) { id, text in
                HStack(spacing: 7) {
                    Text(room.member(id).name).fontWeight(.medium).foregroundStyle(theme.agent)
                    InlineText(items: room.line(text), room: room, font: .footnote, isPlain: true).lineLimit(1)
                }
            }
            ForEach(waiting, id: \.agent) { info in
                if let reason = room.status(ofAgent: info.agent).reason {
                    HStack(spacing: 7) {
                        Button { navigator.sheet = .member(info.agent) } label: { Text("\(Text(room.member(info.agent).name).foregroundStyle(theme.agent)) \(reason).") }
                        if info.paused { Button("Resume") { room.perform("pause", ["agent": .string(info.agent), "paused": false]) }.foregroundStyle(theme.accent) }
                    }
                }
            }
            if channel.stopped {
                HStack(spacing: 7) {
                    Text(channel.isDirect ? "Agents paused after consecutive replies." : "Agents paused after consecutive replies. Send a message to continue.")
                    if channel.isDirect { Button("Let them continue") { room.perform("continue", ["channel": .string(channel.id)]) }.foregroundStyle(theme.accent) }
                }
            }
            if !typing.isEmpty { TypingLine(entries: typing, room: room, jump: jump) }
        }
        .font(.footnote).foregroundStyle(theme.muted)
        .buttonStyle(.plain)
        .modifier(PagePadding())
        .animation(Motion.settle, value: typing.count)
        .feedback(self)
    }
}

/// An empty channel opens with the theme's scene, edge to edge.
private struct ChannelWelcome: View {
    let channel: Channel
    let room: Room
    let navigator: Navigator
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            SceneImage(height: 300)
            Group {
                Text("#" + channel.name).font(theme.title(34, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
                Text(channel.description.isEmpty ? "Send the first message to start the conversation." : channel.description).foregroundStyle(theme.dim)
                HStack(spacing: 22) {
                    Button("Invite people") { navigator.sheet = .invite }
                    if room.state.integrations.isEmpty { Button("Add an agent") { navigator.sheet = .newAgent } }
                }
                .fontWeight(.semibold).foregroundStyle(theme.accent)
                .buttonStyle(.pressable)
                .padding(.top, 4)
            }
            .modifier(PagePadding())
        }
        .padding(.bottom, 24)
        .feedback(self)
    }
}

/// The theme's picture, fading into the page.
struct SceneImage: View {
    let height: CGFloat
    @Environment(\.theme) private var theme
    var body: some View {
        Color.clear.frame(height: height)
            .overlay {
                Image(theme.scene).resizable().scaledToFill()
            }
            .clipped()
            .mask { LinearGradient(stops: [.init(color: .black, location: 0.4), .init(color: .clear, location: 0.94)], startPoint: .top, endPoint: .bottom) }
            .accessibilityHidden(true)
            .feedback("Scene", data: theme.id)
    }
}

struct ThreadView: View {
    let root: Int
    let room: Room
    let navigator: Navigator
    @State private var isAtEnd = true
    /// Exists once the message is known, since only that says which channel this is.
    @State private var writer: Writer?
    @Environment(\.theme) private var theme
    @Environment(\.scenePhase) private var phase

    private var message: Message? { room.resolve(root) ?? nil }

    var body: some View {
        Group {
            if let message, let writer, let channel = room.channel(message.channel) { content(message, channel, writer) } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .background(theme.surface)
        .navigationTitle("Thread")
        .navigationBarTitleDisplayMode(.inline)
        .task { await room.fetch(root) }
        .onChange(of: message?.channel, initial: true) { _, channel in if let channel { writer = Writer(channel: channel, thread: root, room: room, navigator: navigator) } }
        .feedback(self)
    }

    private func content(_ message: Message, _ channel: Channel, _ writer: Writer) -> some View {
        let loaded = { room.thread(root).filter { !$0.deleted } }
        let replies = loaded()
        let outgoing = room.outgoing(channel: channel.id, thread: root)
        let latest = max(message.threadSummary?.lastSeq ?? 0, replies.last?.seq ?? 0)
        let hasReplies = message.threadSummary?.count ?? 0 > 0
        return MessageList(messages: loaded, outgoing: outgoing, isThread: true, hasEarlier: { room.hasEarlier(thread: root) },
                           loadEarlier: { try await room.loadThread(channel: channel.id, root: root, earlier: true) }, room: room, navigator: navigator,
                           target: room.loadedThreads.contains(root) ? navigator.threadJump : nil,
                           isAtEnd: $isAtEnd, sends: writer.sends, edit: { writer.editing = $0 }, draft: writer.append) {
            if !room.hasEarlier(thread: root) {
                MessageRow(message: message, isThread: true, room: room, navigator: navigator, edit: { writer.editing = $0 }, draft: writer.append) { navigator.show($0) }
                Hairline().modifier(PagePadding()).padding(.vertical, 8)
                if hasReplies && replies.isEmpty { ProgressView().frame(maxWidth: .infinity).padding(24) }
            }
        }
        .modifier(Writing(channel: channel, writer: writer) {
            let typing = room.typing(channel: channel.id, thread: root)
            if !typing.isEmpty { TypingLine(entries: typing, room: room).modifier(PagePadding()) }
        })
        // A sync can start over from the latest messages, so this loads again whenever the thread stops being loaded.
        .task(id: "\(root) \(room.loadedThreads.contains(root)) \(room.isConnected)") {
            guard hasReplies, !room.loadedThreads.contains(root), room.isConnected else { return }
            do { try await room.loadThread(channel: channel.id, root: root) } catch { room.report(error) }
        }
        .task {
            guard !hasReplies && !channel.isDirect else { return }
            // Focus waits for the push to settle, or the keyboard cuts the transition short.
            try? await Task.sleep(for: .milliseconds(450))
            writer.focus()
        }
        .modifier(Following(channel: channel.id, thread: root, isAtEnd: isAtEnd, navigator: navigator))
        .task(id: "\(latest) \(phase == .active)") { if phase == .active, latest > 0 { room.markThreadSeen(root, through: latest) } }
    }
}
