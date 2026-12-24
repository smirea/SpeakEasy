import Core
import Feedback
import SwiftUI

/// Where a message is written, in a channel or a thread.
struct Composer: View {
    let channel: Channel
    @Bindable var writer: Writer

    @State private var dismissed = false
    @State private var selection = 0
    @Environment(\.theme) private var theme

    private var room: Room { writer.room }
    private var placeholder: String { writer.thread == nil ? "Message #\(channel.name)" : "Reply in thread" }

    var body: some View {
        VStack(spacing: 0) {
            Hairline().modifier(PagePadding())
            if !suggestions.isEmpty { Suggestions(items: suggestions, query: trigger?.query ?? "", selection: selection, room: room, choose: choose) }
            VStack(alignment: .leading, spacing: 0) {
                if writer.reply != nil || writer.editing != nil { target }
                if writer.editing == nil && !writer.files.isEmpty { attachments }
                HStack(alignment: .bottom, spacing: 4) {
                    if writer.editing == nil { tools }
                    ComposerInput(text: $writer.text, writer: writer, theme: theme, label: writer.thread == nil ? "Message \(channel.name)" : placeholder, typed: typed, key: press)
                        .overlay(alignment: .topLeading) {
                            if writer.text.isEmpty {
                                Text(placeholder).foregroundStyle(theme.muted).lineLimit(1)
                                    .padding(.top, 12).allowsHitTesting(false).accessibilityHidden(true)
                            }
                        }
                    if writer.text.utf16.count > Limits.text - 300 {
                        Text("\(Limits.text - writer.text.utf16.count)").font(.footnote).monospacedDigit()
                            .foregroundStyle(writer.text.utf16.count > Limits.text ? theme.danger : theme.muted).frame(height: 46)
                    }
                    send
                }
            }
            .modifier(PagePadding())
            .padding(.vertical, 5)
        }
        // Solid to every edge, so words never cross what scrolls underneath.
        .background(theme.surface.ignoresSafeArea())
        .animation(Motion.settle, value: writer.reply)
        .animation(Motion.settle, value: writer.editing)
        .animation(Motion.settle, value: writer.files)
        .animation(Motion.quick, value: suggestions)
        .onChange(of: writer.editing, initial: true) { _, next in if next != nil { dismissed = true } }
        .onDisappear { room.stopTyping() }
        .feedback("Composer", data: writer.navigator.drafts[writer.id])
    }

    // MARK: Parts

    private var tools: some View {
        AddMenu(writer: writer)
            .labelStyle(.iconOnly).font(.title3.weight(.medium)).foregroundStyle(theme.dim).frame(width: 38, height: 46, alignment: .leading).contentShape(.rect)
    }
    private var send: some View {
        Button(writer.editing == nil ? "Send" : "Save", systemImage: writer.editing == nil ? "paperplane.fill" : "checkmark", action: writer.submit)
            .labelStyle(.iconOnly).font(.title2.weight(.semibold))
            .foregroundStyle(writer.canSend ? theme.accent : theme.muted)
            .frame(width: 44, height: 46, alignment: .trailing).contentShape(.rect)
            .contentTransition(.symbolEffect(.replace))
            .animation(Motion.quick, value: writer.canSend)
            .buttonStyle(.pressable)
            .disabled(!writer.canSend)
            .keyboardShortcut(.return, modifiers: .command)
    }
    private var target: some View {
        HStack(spacing: 10) {
            Image(systemName: writer.editing == nil ? "arrowshape.turn.up.left" : "pencil").foregroundStyle(theme.accent).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(writer.editing != nil ? "Editing" : "Replying to \(writer.reply.map { room.member($0.author).name } ?? "")").font(.footnote.weight(.semibold))
                InlineText(items: room.line((writer.reply ?? writer.editing?.excerpt)?.text ?? "", plain: true), room: room, font: .footnote, isPlain: true)
                    .foregroundStyle(theme.muted).lineLimit(1)
            }
            Spacer(minLength: 0)
            Button(writer.editing == nil ? "Cancel reply" : "Cancel edit", systemImage: "xmark") { if writer.editing != nil { writer.editing = nil } else { writer.navigator.drafts[writer.id].reply = nil } }
                .labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 44, height: 40, alignment: .trailing).contentShape(.rect)
                .buttonStyle(.pressable)
        }
        .padding(.top, 6)
        .transition(.opacity)
        .feedback("Target", data: writer.reply)
    }
    private var attachments: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 10) {
                ForEach(writer.files) { file in
                    ZStack(alignment: .topTrailing) {
                        if file.ref.isImage, let image = FileCache.thumbnail(file.url, pixels: 240) {
                            Image(uiImage: image).resizable().scaledToFill().frame(width: 74, height: 74).clipped()
                        } else {
                            VStack(alignment: .leading, spacing: 4) {
                                Image(systemName: "doc").foregroundStyle(theme.accent)
                                Text(file.name).font(.caption).lineLimit(1).truncationMode(.middle)
                                Text(Format.size(file.size)).font(.caption2).foregroundStyle(theme.muted)
                            }
                            .padding(.trailing, 30).frame(width: 130, height: 74, alignment: .leading)
                        }
                        Button("Remove \(file.name)", systemImage: "xmark.circle.fill") {
                            file.remove()
                            writer.navigator.drafts.setFiles(writer.files.filter { $0.id != file.id }, for: writer.id)
                        }
                        .labelStyle(.iconOnly).font(.title3).symbolRenderingMode(.palette).foregroundStyle(theme.ink, theme.surface.opacity(0.85))
                        .padding(3)
                        .buttonStyle(.pressable)
                    }
                    .transition(.scale(scale: 0.8).combined(with: .opacity))
                    .feedback("DraftFile", data: file.name)
                }
            }
            .padding(.top, 12)
        }
        .scrollIndicators(.hidden)
    }

    // MARK: Writing

    private func typed() {
        dismissed = false
        selection = 0
        if writer.editing != nil || writer.isBlank { room.stopTyping() } else {
            room.noteTyping(channel: channel.id, thread: writer.thread, reply: writer.reply?.seq)
        }
    }
    // MARK: Suggestions

    enum Suggestion: Hashable { case member(Member), channel(Channel), emoji(SharedScript.EmojiSuggestion) }
    private var trigger: (sign: Character, query: String, range: NSRange)? {
        let prefix = String(decoding: Array(writer.text.utf16.prefix(writer.cursor)), as: UTF16.self)
        if let match = prefix.firstMatch(of: /(?:^|\s)@([\w-]*)$/) { return ("@", match.1.lowercased(), range(match.1)) }
        if let match = prefix.firstMatch(of: /(?:^|\s)#([\p{L}\p{N}\p{M}_-]*)$/) { return ("#", match.1.precomposedStringWithCanonicalMapping.lowercased(), range(match.1)) }
        if let match = room.script.emojiTrigger(in: writer.text, at: writer.cursor) {
            return (":", match.query, NSRange(location: match.start, length: match.end - match.start))
        }
        return nil
    }
    private func range(_ query: Substring) -> NSRange { NSRange(location: writer.cursor - query.utf16.count - 1, length: query.utf16.count + 1) }
    private var suggestions: [Suggestion] {
        guard writer.isFocused, !dismissed, let trigger else { return [] }
        let q = trigger.query
        func first(_ matches: Bool) -> Int { matches ? 0 : 1 }
        if trigger.sign == "@" {
            return room.members.filter { q.isEmpty || $0.handle.contains(q) || $0.name.lowercased().contains(q) || $0.aliases?.contains { $0.contains(q) } == true }
                .enumerated().sorted { (first($0.element.handle.hasPrefix(q)), $0.offset) < (first($1.element.handle.hasPrefix(q)), $1.offset) }
                .prefix(7).map { .member($0.element) }
        }
        if trigger.sign == ":" {
            return room.script.searchEmoji(q, limit: 7).map { .emoji($0) }
        }
        return room.orderedChannels.filter { q.isEmpty || $0.name.contains(q) || $0.description.lowercased().contains(q) }
            .enumerated().sorted {
                (first($0.element.name.hasPrefix(q)), first($0.element.name.contains(q)), $0.offset) < (first($1.element.name.hasPrefix(q)), first($1.element.name.contains(q)), $1.offset)
            }
            .prefix(7).map { .channel($0.element) }
    }
    private func choose(_ item: Suggestion) {
        guard let trigger else { return }
        let value = switch item {
        case .member(let member): "@\(member.handle) "
        case .channel(let channel): "#\(channel.name) "
        case .emoji(let emoji): emoji.kind == .custom ? ":\(emoji.slug): " : "\(emoji.emoji ?? "") "
        }
        writer.insert(value, replacing: trigger.range)
        dismissed = true
    }
    private func press(_ key: UIKeyboardHIDUsage) -> Bool {
        let items = suggestions
        if !items.isEmpty {
            switch key {
            case .keyboardDownArrow: selection = (selection + 1) % items.count
            case .keyboardUpArrow: selection = (selection + items.count - 1) % items.count
            case .keyboardTab, .keyboardReturnOrEnter: choose(items[min(selection, items.count - 1)])
            case .keyboardEscape: dismissed = true
            default: return false
            }
            return true
        }
        if key == .keyboardEscape {
            if writer.editing != nil { writer.editing = nil } else if writer.reply != nil { writer.navigator.drafts[writer.id].reply = nil } else { writer.dismiss() }
            return true
        }
        if key == .keyboardUpArrow, writer.editing == nil, writer.navigator.drafts[writer.id].isEmpty, writer.files.isEmpty {
            let source = writer.thread.map(room.thread) ?? room.timeline(channel.id)
            guard let last = source.last(where: { $0.author == room.user && !$0.deleted && $0.origin == .human }) else { return false }
            writer.editing = last
            return true
        }
        return false
    }
}

private struct Suggestions: View {
    let items: [Composer.Suggestion]
    let query: String
    let selection: Int
    let room: Room
    let choose: (Composer.Suggestion) -> Void
    @Environment(\.theme) private var theme
    private let rowHeight: CGFloat = 46
    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.element) { index, item in
                        Button { choose(item) } label: {
                            HStack(spacing: 11) {
                                switch item {
                                case .member(let member):
                                    AvatarView(member: member, room: room, size: 28)
                                    Text(member.name).fontWeight(.medium).foregroundStyle(member.isAgent ? theme.agent : theme.ink)
                                    if member.isAgent { Text(room.status(ofAgent: member.id).label).font(.footnote).foregroundStyle(theme.muted) }
                                case .channel(let channel):
                                    Image(systemName: "number").foregroundStyle(theme.accent).frame(width: 28).accessibilityHidden(true)
                                    Text(channel.name).fontWeight(.medium)
                                    Text(channel.description).font(.footnote).foregroundStyle(theme.muted)
                                case .emoji(let emoji):
                                    if emoji.kind == .custom {
                                        EmojiView(emoji: ":\(emoji.slug):", room: room, size: 22).frame(width: 28).accessibilityHidden(true)
                                    } else {
                                        Text(emoji.emoji ?? "").font(.system(size: 22)).frame(width: 28).accessibilityHidden(true)
                                    }
                                    Text(":\(emoji.slug):").font(.callout.monospaced().weight(.medium))
                                    if emoji.kind == .custom { Text("Custom").font(.footnote).foregroundStyle(theme.muted) }
                                }
                                Spacer(minLength: 0)
                            }
                            .lineLimit(1)
                            .modifier(PagePadding()).frame(minHeight: rowHeight)
                            .background(index == selection ? theme.soft : .clear)
                            .contentShape(.rect)
                        }
                        .id(index)
                        .buttonStyle(.plain)
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            // Cap list height so multiline drafts and the composer stay visible above the iPhone keyboard.
            .frame(maxHeight: min(CGFloat(items.count) * rowHeight, 160))
            .onChange(of: query) { _, _ in
                if !items.isEmpty { proxy.scrollTo(0, anchor: .top) }
            }
            .onChange(of: items) { _, next in
                if !next.isEmpty { proxy.scrollTo(0, anchor: .top) }
            }
            .onChange(of: selection) { _, next in
                proxy.scrollTo(next, anchor: .none)
            }
        }
        .overlay(alignment: .bottom) { Hairline().modifier(PagePadding()) }
        .transition(.opacity.combined(with: .offset(y: 8)))
        .feedback(self)
    }
}
