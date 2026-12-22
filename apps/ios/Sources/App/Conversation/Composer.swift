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
    @Environment(\.pageMargin) private var margin
    @Environment(\.hasSideBar) private var hasSideBar

    private var room: Room { writer.room }
    private var placeholder: String { writer.thread == nil ? "Message #\(channel.name)" : "Reply in thread" }

    var body: some View {
        VStack(spacing: 8) {
            if !suggestions.isEmpty { Suggestions(items: suggestions, selection: selection, room: room, choose: choose) }
            VStack(alignment: .leading, spacing: 0) {
                if writer.reply != nil || writer.editing != nil { target }
                if writer.editing == nil && !writer.files.isEmpty { attachments }
                HStack(alignment: .bottom, spacing: 4) {
                    if writer.editing == nil && !hasSideBar { tools }
                    ComposerInput(text: $writer.text, writer: writer, theme: theme, label: writer.thread == nil ? "Message \(channel.name)" : placeholder, typed: typed, key: press)
                        .overlay(alignment: .topLeading) {
                            if writer.text.isEmpty {
                                Text(placeholder).foregroundStyle(theme.muted).lineLimit(1)
                                    .padding(.top, 12).allowsHitTesting(false).accessibilityHidden(true)
                            }
                        }
                        .padding(.horizontal, hasSideBar ? 16 : 0)
                        .padding(.leading, writer.editing != nil && !hasSideBar ? 14 : 0)
                    if writer.text.utf16.count > Limits.text - 300 {
                        Text("\(Limits.text - writer.text.utf16.count)").font(.footnote).monospacedDigit()
                            .foregroundStyle(writer.text.utf16.count > Limits.text ? theme.danger : theme.muted).frame(height: 46)
                    }
                    if !hasSideBar { send }
                }
                .padding(4)
            }
            .glassEffect(.regular.tint(theme.soft.opacity(0.55)), in: .rect(cornerRadius: 27))
        }
        .padding(.horizontal, max(10, margin - 8))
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
            .labelStyle(.iconOnly).font(.title3.weight(.medium)).foregroundStyle(theme.dim).frame(width: 44, height: 46).contentShape(.rect)
    }
    private var send: some View {
        Button(writer.editing == nil ? "Send" : "Save", systemImage: writer.editing == nil ? "arrow.up" : "checkmark", action: writer.submit)
            .labelStyle(.iconOnly).font(.body.weight(.bold))
            .foregroundStyle(writer.canSend ? theme.accentInk : theme.muted)
            .frame(width: 38, height: 38)
            .background(writer.canSend ? theme.accent : theme.hover, in: .circle)
            .contentTransition(.symbolEffect(.replace))
            .animation(Motion.quick, value: writer.canSend)
            .buttonStyle(.pressable)
            .disabled(!writer.canSend)
            .padding(4)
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
                .labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 40, height: 40).contentShape(.rect)
                .buttonStyle(.pressable)
        }
        .padding(.leading, 18).padding(.trailing, 6).padding(.top, 8)
        .transition(.opacity)
        .feedback("Target", data: writer.reply)
    }
    private var attachments: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 10) {
                ForEach(writer.files) { file in
                    ZStack(alignment: .topTrailing) {
                        if file.ref.isImage, let image = FileCache.thumbnail(file.url, pixels: 240) {
                            Image(uiImage: image).resizable().scaledToFill().frame(width: 74, height: 74).clipShape(.rect(cornerRadius: 12))
                        } else {
                            VStack(alignment: .leading, spacing: 4) {
                                Image(systemName: "doc").foregroundStyle(theme.accent)
                                Text(file.name).font(.caption).lineLimit(1).truncationMode(.middle)
                                Text(Format.size(file.size)).font(.caption2).foregroundStyle(theme.muted)
                            }
                            .padding(10).frame(width: 130, height: 74, alignment: .leading).background(theme.hover, in: .rect(cornerRadius: 12))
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
            .padding(.horizontal, 14).padding(.top, 12)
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

    enum Suggestion: Hashable { case member(Member), channel(Channel) }
    private var trigger: (sign: Character, query: String, range: NSRange)? {
        let prefix = String(decoding: Array(writer.text.utf16.prefix(writer.cursor)), as: UTF16.self)
        if let match = prefix.firstMatch(of: /(?:^|\s)@([\w-]*)$/) { return ("@", match.1.lowercased(), range(match.1)) }
        if let match = prefix.firstMatch(of: /(?:^|\s)#([\p{L}\p{N}\p{M}_-]*)$/) { return ("#", match.1.precomposedStringWithCanonicalMapping.lowercased(), range(match.1)) }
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
    let selection: Int
    let room: Room
    let choose: (Composer.Suggestion) -> Void
    @Environment(\.theme) private var theme
    var body: some View {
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
                        }
                        Spacer(minLength: 0)
                    }
                    .lineLimit(1)
                    .padding(.horizontal, 14).frame(minHeight: 46)
                    .background(index == selection ? theme.hover.opacity(0.7) : .clear)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.vertical, 6)
        .clipShape(.rect(cornerRadius: 22))
        .glassEffect(.regular.tint(theme.soft.opacity(0.7)), in: .rect(cornerRadius: 22))
        .transition(.opacity.combined(with: .offset(y: 8)))
        .feedback(self)
    }
}
