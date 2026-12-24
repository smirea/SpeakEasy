import Core
import Feedback
import SwiftUI

/// One message. The text runs the full width under its author instead of sitting in a bubble or beside an avatar.
struct MessageRow: View {
    let message: Message
    var item: Outgoing?
    /// Continues the message above, so it needs no author.
    var isGrouped = false
    var isThread = false
    var isHighlighted = false
    let room: Room
    let navigator: Navigator
    var reply: (Message) -> Void = { _ in }
    var edit: (Message) -> Void = { _ in }
    /// Text an agent's HTML asks to put in the composer.
    var draft: (String) -> Void = { _ in }
    var jump: (Int) -> Void = { _ in }

    @State private var picking = false
    @State private var isDeleting = false
    @State private var selecting = false
    @State private var showsProgress = false
    /// Gates heavy row content (images, maps, HTML, link previews, emoji) while off-screen in the eager `MessageList` VStack.
    @State private var isInView = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    private var author: Member { room.member(message.author) }
    private var channel: Channel? { room.channel(message.channel) }
    private var canEdit: Bool { item == nil && !message.deleted && message.author == room.user && !message.origin.isExternal }
    private var canDelete: Bool { item == nil && message.canDelete(as: room.me, isAdmin: room.isAdmin) }
    private var canPost: Bool { item == nil && !message.deleted && channel?.isDirect == false }

    /// A picture right below someone else's words would look like theirs.
    private var showsBlock: Bool { !message.deleted && room.document(message.text).hasBlock }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if message.deleted {
                Label("Message deleted", systemImage: "trash").font(.subheadline).foregroundStyle(theme.muted)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    if let quote = message.quote, !quote.deleted { QuoteLine(quote: quote, room: room) { jump(quote.seq) } }
                    if !isGrouped || showsBlock { header }
                    content
                }
                .contentShape(.rect)
                .contextMenu { if item == nil { menu } }
            }
            if !message.reactions.entries.isEmpty { reactions }
            footer
            if let item { sending(item) }
        }
        .padding(.horizontal, margin)
        .padding(.top, isGrouped ? 5 : 13)
        .padding(.bottom, isGrouped ? 5 : 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.accentSoft.opacity(isHighlighted ? 1 : 0).animation(.easeOut(duration: isHighlighted ? 0.12 : 0.9), value: isHighlighted))
        .opacity(item != nil && item?.error == nil ? 0.62 : 1)
        .environment(\.isInViewport, isInView)
        .onScrollVisibilityChange(threshold: 0.01) { isInView = $0 }
        .sheet(isPresented: $picking) { EmojiPicker(room: room, navigator: navigator) { room.react($0, to: message) } }
        .sheet(isPresented: $selecting) { SelectText(text: message.text) }
        .confirmationDialog(isThread ? "Delete this reply?" : "Delete this message?", isPresented: $isDeleting, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { room.delete(message) }
        } message: { Text("It disappears for everyone.") }
        .feedback("Message", data: message)
    }

    // MARK: Parts

    private var header: some View {
        HStack(spacing: 9) {
            Button { navigator.sheet = .member(author.id) } label: {
                HStack(spacing: 9) {
                    AvatarView(member: author, room: room, size: 28)
                    Text(author.name).font(.headline).foregroundStyle(author.isAgent ? theme.agent : theme.ink).lineLimit(1)
                }
            }
            .buttonStyle(.pressable)
            if message.origin != .human && !(message.origin == .agent && author.isAgent) {
                Text(message.origin.rawValue).font(.footnote).foregroundStyle(message.origin.isExternal ? theme.warn : theme.muted)
            }
            Group {
                if let progress = message.progress {
                    Button { showsProgress = true } label: { Text(Format.time(message.date)).underline(pattern: .dot) }
                        .buttonStyle(.plain)
                        .popover(isPresented: $showsProgress) {
                            ProgressSteps(startedAt: progress.startedAt, steps: progress.timeline, completedAt: message.at, room: room)
                                .presentationCompactAdaptation(.popover)
                        }
                } else { Text(Format.time(message.date)) }
                if message.edited != nil { Text(message.editor.map { "edited by \(room.member($0).name)" } ?? "edited") }
            }
            .font(.footnote).foregroundStyle(theme.muted).lineLimit(1)
            Spacer(minLength: 0)
        }
        .frame(minHeight: 30)
    }

    private var hasVisibleFiles: Bool {
        message.html != nil ? message.files.contains { $0.inline != true } : !message.files.isEmpty
    }

    @ViewBuilder private var content: some View {
        if message.origin == .email {
            EmailBody(message: message, room: room)
        } else if !message.text.isEmpty {
            DocumentView(text: message.text, room: room, navigator: navigator, draft: draft)
        }
        if hasVisibleFiles { Attachments(message: message, files: item?.files ?? [], room: room) }
        if message.origin != .email && item == nil {
            ForEach(room.document(message.text).links, id: \.self) { LinkPreviewRow(href: $0, room: room) }
        }
    }

    private var reactions: some View {
        FlowLayout(spacing: 18) {
            ForEach(message.reactions.entries, id: \.emoji) { entry in
                let isMine = entry.members.contains(room.user)
                Button { room.react(entry.emoji, to: message) } label: {
                    HStack(spacing: 6) {
                        EmojiView(emoji: entry.emoji, room: room, size: 17)
                        Text("\(entry.members.count)").font(.subheadline.weight(isMine ? .bold : .medium)).monospacedDigit()
                            .contentTransition(.numericText())
                            .foregroundStyle(isMine ? theme.accent : theme.dim)
                    }
                    .frame(height: 34).contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .accessibilityLabel("\(entry.emoji), \(listNames(entry.members.map { room.member($0).name }))")
                .accessibilityAddTraits(isMine ? .isSelected : [])
                .transition(.scale(scale: 0.6).combined(with: .opacity))
            }
            Button("Add reaction", systemImage: "face.smiling") { picking = true }
                .labelStyle(.iconOnly).foregroundStyle(theme.muted).frame(width: 38, height: 32).contentShape(.rect)
                .buttonStyle(.pressable)
        }
        .animation(Motion.settle, value: message.reactions)
        .sensoryFeedback(.selection, trigger: message.reactions.entries.contains { $0.members.contains(room.user) })
        .feedback("Reactions", data: message.reactions.entries.map(\.emoji))
    }

    @ViewBuilder private var footer: some View {
        let waiting = isThread || item != nil ? [] : room.outgoing(channel: message.channel, thread: message.seq)
        let count = (message.threadSummary?.count ?? 0) + waiting.count
        let typing = isThread || item != nil ? [] : room.typing(channel: message.channel, thread: message.seq)
        let progress = item == nil ? footerProgress(direct: room.progress(answering: message.seq), nested: isThread ? [] : room.progress(inThread: message.seq)) : []
        if count > 0 && !isThread {
            let isUnread = room.isThreadUnread(message)
            let hasFailed = waiting.contains { $0.error != nil && $0.isWaiting != true }
            Button { navigator.openThread(message.seq) } label: {
                HStack(spacing: 9) {
                    AvatarStack(members: (message.threadSummary?.authors ?? [room.user]).map(room.member), room: room)
                    Text("\(count) \(count == 1 ? "reply" : "replies")").font(.subheadline.weight(.semibold)).monospacedDigit().contentTransition(.numericText())
                    if hasFailed { Image(systemName: "exclamationmark.circle.fill").foregroundStyle(theme.danger).accessibilityLabel("Failed to send") }
                    if isUnread { Circle().fill(theme.accent).frame(width: 8, height: 8).accessibilityLabel("Unread") }
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(theme.muted).accessibilityHidden(true)
                }
                .foregroundStyle(theme.accent)
                .frame(minHeight: 36)
                .contentShape(.rect)
            }
            .buttonStyle(.pressable)
            .animation(Motion.settle, value: count)
            .feedback("ThreadLink", data: message.threadSummary)
        }
        if !typing.isEmpty { TypingLine(entries: typing, verb: "replying in a thread", room: room) }
        ForEach(progress, id: \.agent) { AgentProgressRow(progress: $0, room: room, navigator: navigator) }
    }

    @ViewBuilder private func sending(_ item: Outgoing) -> some View {
        if let error = item.error {
            HStack(spacing: 16) {
                Text(error).foregroundStyle(item.isWaiting == true ? theme.muted : theme.danger).frame(maxWidth: .infinity, alignment: .leading)
                Button("Discard") { withAnimation(Motion.settle) { room.discard(item.id) } }.foregroundStyle(theme.muted)
                Button("Retry") { room.retry(item) }.fontWeight(.semibold)
            }
            .font(.subheadline)
            .buttonStyle(.borderless)
            .feedback("SendFailure", data: error)
        } else { Text("Sending…").font(.footnote).foregroundStyle(theme.muted) }
    }

    // MARK: Actions

    @ViewBuilder private var menu: some View {
        ControlGroup {
            ForEach(["👍", "❤️", "😂"], id: \.self) { emoji in Button(emoji) { room.react(emoji, to: message) } }
            Button("More reactions", systemImage: "face.smiling") { picking = true }
        }
        .controlGroupStyle(.compactMenu)
        if canPost && !isThread {
            Button("Reply in thread", systemImage: "bubble.left.and.text.bubble.right") { navigator.openThread(message.seq) }
            Button("Reply in channel", systemImage: "arrowshape.turn.up.left") { reply(message) }
        }
        Divider()
        if !message.text.isEmpty {
            Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = message.text }
            Button("Select text", systemImage: "selection.pin.in.out") { selecting = true }
        }
        if let url = room.url(for: message) {
            Button("Copy link", systemImage: "link") { UIPasteboard.general.url = url }
            ShareLink(item: url)
        }
        if canEdit { Button("Edit", systemImage: "pencil") { edit(message) } }
        if canDelete { Button("Delete", systemImage: "trash", role: .destructive) { isDeleting = true } }
    }
}

/// The start of the message this one answers. Tapping goes there.
struct QuoteLine: View {
    let quote: Quote
    let room: Room
    let action: () -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        let author = room.member(quote.author)
        Button(action: action) {
            HStack(spacing: 7) {
                Image(systemName: "arrow.turn.down.right").font(.caption.weight(.semibold)).accessibilityHidden(true)
                Text(author.name).fontWeight(.medium).foregroundStyle(author.isAgent ? theme.agent : theme.dim).lineLimit(1).layoutPriority(1)
                InlineText(items: room.line(quote.text, plain: true), room: room, font: .subheadline, isPlain: true).lineLimit(1)
            }
            .font(.subheadline).foregroundStyle(theme.muted)
            .frame(minHeight: 28)
            .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityElement(children: .combine)
        .feedback(self)
    }
}

private struct EmailBody: View {
    let message: Message
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        let isOpen = room.isEmailOpen(message)
        let parts = message.text.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false)
        VStack(alignment: .leading, spacing: 10) {
            Button { withAnimation(Motion.settle) { room.toggleEmail(message) } } label: {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Image(systemName: "envelope").foregroundStyle(theme.accent).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(parts.first ?? "").fontWeight(.semibold).multilineTextAlignment(.leading)
                        if let sender = message.sender { Text(sender).font(.footnote).foregroundStyle(theme.muted) }
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down").font(.footnote).foregroundStyle(theme.muted).rotationEffect(.degrees(isOpen ? 180 : 0)).accessibilityHidden(true)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityValue(isOpen ? "Expanded" : "Collapsed")
            if isOpen {
                let fallback = parts.count > 1 ? parts[1].trimmingCharacters(in: .whitespacesAndNewlines) : ""
                if let html = message.html {
                    FrameView(key: html, title: String(parts.first ?? "Email"), room: room, isEmail: true, fallbackText: fallback.isEmpty ? nil : fallback) { _ in }
                } else if !fallback.isEmpty {
                    Text(fallback).lineSpacing(3).textSelection(.enabled)
                }
            }
        }
        .feedback(self)
    }
}

/// What a linked page is about: its picture edge to edge when it has one, then its title.
private struct LinkPreviewRow: View {
    let href: String
    let room: Room
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.openURL) private var openURL
    @Environment(\.isInViewport) private var isInViewport
    @State private var failed = false

    var body: some View {
        Group {
            if let preview = Previews.shared.preview(href), let url = URL(string: href) {
                Button { openURL(url) } label: {
                    HStack(alignment: .top, spacing: 14) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(source(preview, url)).font(.footnote).foregroundStyle(theme.muted).lineLimit(1)
                            if !preview.title.isEmpty { Text(preview.title).font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).lineLimit(2) }
                            if !preview.description.isEmpty && preview.description != preview.title {
                                Text(preview.description).font(.footnote).foregroundStyle(theme.dim).lineLimit(2)
                            }
                        }
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        if let image = preview.image, !failed {
                            Color.clear.frame(width: 84, height: 84)
                                .overlay {
                                    RemoteImage(path: room.previewImagePath(image), room: room, points: 220) { failed in
                                        theme.soft.onAppear { if failed { self.failed = true } }
                                    }
                                    .scaledToFill()
                                }
                                .clipped()
                                .accessibilityHidden(true)
                        }
                    }
                    .padding(.vertical, 12)
                    .contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isLink)
                .feedback(self)
            }
        }
        .task(id: isInViewport) {
            guard isInViewport else { return }
            await Previews.shared.load(href, room: room)
        }
    }
    private func source(_ preview: LinkPreview, _ url: URL) -> String {
        let host = (url.host() ?? "").replacing(/^www\./, with: "")
        let site = preview.site.lowercased()
        return site.isEmpty || site == host || host.split(separator: ".").contains { $0 == site } ? host : "\(host) · \(preview.site)"
    }
}

/// Long-pressing a message opens its menu, so picking part of the text happens here.
private struct SelectText: View {
    let text: String
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    var body: some View {
        NavigationStack {
            ScrollView {
                Text(text).lineSpacing(4).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(20)
            }
            .background(theme.surface)
            .modifier(SpokenTitle("Select text"))
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .themed()
        .feedback(self)
    }
}

/// Rows of things that wrap, such as reactions and votes.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    /// The space between lines, when it differs.
    var lineSpacing: CGFloat?
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        place(subviews, width: proposal.width ?? .infinity).size
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (subview, point) in zip(subviews, place(subviews, width: bounds.width).points) {
            subview.place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), proposal: fit(subview, bounds.width))
        }
    }
    /// Its own size, or the whole width for one that is longer than a line and has to wrap.
    private func fit(_ subview: Subviews.Element, _ width: CGFloat) -> ProposedViewSize {
        subview.sizeThatFits(.unspecified).width > width ? ProposedViewSize(width: width, height: nil) : .unspecified
    }
    private func place(_ subviews: Subviews, width: CGFloat) -> (points: [CGPoint], size: CGSize) {
        var points: [CGPoint] = [], x = 0.0, y = 0.0, line = 0.0, widest = 0.0
        for subview in subviews {
            let size = subview.sizeThatFits(fit(subview, width))
            // It is placed in the width it measured, rounded to a pixel, which must not wrap a line that fit.
            if x > 0, x + size.width > width + 1 { (x, y, line) = (0, y + line + (lineSpacing ?? spacing), 0) }
            points.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            line = max(line, size.height)
            widest = max(widest, x - spacing)
        }
        return (points, CGSize(width: widest, height: y + line))
    }
}
