import Core
import Feedback
import PhotosUI
import SwiftUI

/// Where a message is written, in a channel or a thread. The draft lives in `Drafts`, so it survives any change of layout.
struct Composer: View {
    let channel: Channel
    var thread: Int?
    let room: Room
    let navigator: Navigator
    @Binding var editing: Message?
    @Bindable var controller: InputController
    var jump: (Int) -> Void = { _ in }
    let sent: () -> Void

    @State private var edited = ""
    @State private var isSaving = false
    @State private var isFocused = false
    @State private var dismissed = false
    @State private var selection = 0
    @State private var photos: [PhotosPickerItem] = []
    @State private var picksPhotos = false
    @State private var picksFiles = false
    @State private var picksEmoji = false
    @State private var takesPhoto = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    private var id: String { Drafts.id(channel: channel.id, thread: thread) }
    private var draft: Drafts.Draft { navigator.drafts[id] }
    private var files: [Attachment] { navigator.drafts.files[id] ?? [] }
    private var text: String { editing == nil ? draft.text : edited }
    /// The latest words of the message being answered, unless it was deleted meanwhile.
    private var reply: Quote? {
        guard editing == nil, let reply = draft.reply else { return nil }
        guard let message = room.resolve(reply.seq) ?? nil else { return reply }
        return message.deleted ? nil : message.excerpt
    }
    private var canSend: Bool {
        let hasContent = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || (editing == nil ? !files.isEmpty : !(editing?.files.isEmpty ?? true) || editing?.card != nil)
        return hasContent && !isSaving && text.utf16.count <= Limits.text
    }

    var body: some View {
        VStack(spacing: 8) {
            if !suggestions.isEmpty { Suggestions(items: suggestions, selection: selection, room: room, choose: choose) }
            VStack(alignment: .leading, spacing: 0) {
                if reply != nil || editing != nil { target }
                if editing == nil && !files.isEmpty { attachments }
                HStack(alignment: .bottom, spacing: 4) {
                    if editing == nil { tools }
                    ComposerInput(
                        text: Binding { text } set: { if editing == nil { navigator.drafts[id].text = $0 } else { edited = $0 } },
                        controller: controller, room: room, theme: theme, label: thread == nil ? "Message \(channel.name)" : "Reply in thread",
                        typed: typed, attach: attach, submit: submit, key: press, focused: { isFocused = $0 }
                    )
                    .overlay(alignment: .topLeading) {
                        if text.isEmpty {
                            Text(thread == nil ? "Message #\(channel.name)" : "Reply in thread").foregroundStyle(theme.muted).lineLimit(1)
                                .padding(.top, 12).allowsHitTesting(false).accessibilityHidden(true)
                        }
                    }
                    .padding(.leading, editing == nil ? 0 : 14)
                    if text.utf16.count > Limits.text - 300 {
                        Text("\(Limits.text - text.utf16.count)").font(.footnote).monospacedDigit()
                            .foregroundStyle(text.utf16.count > Limits.text ? theme.danger : theme.muted).frame(height: 46)
                    }
                    send
                }
                .padding(4)
            }
            .glassEffect(.regular.tint(theme.soft.opacity(0.55)), in: .rect(cornerRadius: 27))
        }
        .padding(.horizontal, max(10, margin - 8))
        .animation(Motion.settle, value: reply)
        .animation(Motion.settle, value: editing)
        .animation(Motion.settle, value: files)
        .animation(Motion.quick, value: suggestions)
        .photosPicker(isPresented: $picksPhotos, selection: $photos, maxSelectionCount: Limits.files, preferredItemEncoding: .compatible)
        .fileImporter(isPresented: $picksFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { attach(urls.compactMap(Attachment.init(copying:))) }
        }
        .sheet(isPresented: $picksEmoji) { EmojiPicker(room: room, navigator: navigator) { controller.insert($0) } }
        .fullScreenCover(isPresented: $takesPhoto) { Camera { data in if let photo = Attachment(data: data, name: "Photo.jpg", type: "image/jpeg") { attach([photo]) } }.ignoresSafeArea() }
        .onChange(of: photos) { load(photos) }
        .onChange(of: editing, initial: true) { _, next in
            guard let next else { return }
            edited = next.text
            dismissed = true
            controller.focus()
        }
        // Someone deleted the message being edited.
        .onChange(of: editing.flatMap { room.resolve($0.seq) ?? nil }?.deleted) { _, deleted in if deleted == true { editing = nil } }
        .onDisappear { room.stopTyping() }
        .feedback("Composer", data: draft)
    }

    // MARK: Parts

    private var tools: some View {
        Menu {
            Button("Photos", systemImage: "photo.on.rectangle") { picksPhotos = true }
            if UIImagePickerController.isSourceTypeAvailable(.camera) { Button("Camera", systemImage: "camera") { takesPhoto = true } }
            Button("Files", systemImage: "paperclip") { picksFiles = true }
            Button("Emoji", systemImage: "face.smiling") { picksEmoji = true }
            if thread == nil && room.presence.huddles[channel.id] == nil && !room.huddle.isJoined {
                Divider()
                Button {
                    room.huddle.join(channel.id)
                } label: {
                    Label("Start huddle", systemImage: "headphones")
                    Text("Audio is saved to this channel")
                }
                .disabled(!room.isConnected)
            }
        } label: {
            Image(systemName: "plus").font(.title3.weight(.medium)).foregroundStyle(theme.dim).frame(width: 44, height: 46).contentShape(.rect)
        }
        .accessibilityLabel("Add")
    }
    private var send: some View {
        Button(editing == nil ? "Send" : "Save", systemImage: editing == nil ? "arrow.up" : "checkmark", action: submit)
            .labelStyle(.iconOnly).font(.body.weight(.bold))
            .foregroundStyle(canSend ? theme.accentInk : theme.muted)
            .frame(width: 38, height: 38)
            .background(canSend ? theme.accent : theme.hover, in: .circle)
            .contentTransition(.symbolEffect(.replace))
            .animation(Motion.quick, value: canSend)
            .buttonStyle(.pressable)
            .disabled(!canSend)
            .padding(4)
            .keyboardShortcut(.return, modifiers: .command)
    }
    private var target: some View {
        HStack(spacing: 10) {
            Image(systemName: editing == nil ? "arrowshape.turn.up.left" : "pencil").foregroundStyle(theme.accent).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(editing != nil ? "Editing" : "Replying to \(reply.map { room.member($0.author).name } ?? "")").font(.footnote.weight(.semibold))
                InlineText(items: room.line((reply ?? editing?.excerpt)?.text ?? "", plain: true), room: room, font: .footnote, isPlain: true)
                    .foregroundStyle(theme.muted).lineLimit(1)
            }
            Spacer(minLength: 0)
            Button(editing == nil ? "Cancel reply" : "Cancel edit", systemImage: "xmark") { if editing != nil { editing = nil } else { navigator.drafts[id].reply = nil } }
                .labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 40, height: 40).contentShape(.rect)
                .buttonStyle(.pressable)
        }
        .padding(.leading, 18).padding(.trailing, 6).padding(.top, 8)
        .transition(.opacity)
        .feedback("Target", data: reply)
    }
    private var attachments: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 10) {
                ForEach(files) { file in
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
                            navigator.drafts.setFiles(files.filter { $0.id != file.id }, for: id)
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
        if editing != nil || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { room.stopTyping() } else {
            room.noteTyping(channel: channel.id, thread: thread, reply: reply?.seq)
        }
    }
    private func submit() {
        guard canSend else { return }
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let message = editing {
            isSaving = true
            Task {
                defer { isSaving = false }
                do {
                    let _: Empty = try await room.call("messages", ["seq": .int(message.seq), "text": .string(value)], method: "PATCH")
                    if editing?.seq == message.seq { editing = nil }
                } catch { room.report(error) }
            }
            return
        }
        room.send(value, files: files, reply: reply, channel: channel.id, thread: thread)
        navigator.drafts[id] = Drafts.Draft()
        navigator.drafts.setFiles([], for: id)
        sent()
    }
    private func attach(_ items: [Attachment]) {
        guard editing == nil else { return room.say("Finish editing before adding files.") }
        guard !items.isEmpty else { return room.say("Couldn’t read that file.") }
        guard files.count + items.count <= Limits.files, items.allSatisfy({ $0.size > 0 && $0.size <= Limits.file }) else {
            return room.say("Choose up to 10 nonempty files of 20 MB or less.")
        }
        navigator.drafts.setFiles(files + items, for: id)
    }
    private func load(_ items: [PhotosPickerItem]) {
        guard !items.isEmpty else { return }
        photos = []
        Task {
            var loaded: [Attachment] = []
            for (index, item) in items.enumerated() {
                guard let type = item.supportedContentTypes.first, let data = try? await item.loadTransferable(type: Data.self) else { continue }
                let name = "\(type.conforms(to: .movie) ? "Video" : "Photo")\(items.count > 1 ? " \(index + 1)" : "").\(type.preferredFilenameExtension ?? "jpg")"
                let file = type.conforms(to: .image) ? Attachment(picture: data, name: name, type: type) : Attachment(data: data, name: name, type: type.preferredMIMEType ?? "video/mp4")
                if let file { loaded.append(file) }
            }
            attach(loaded)
        }
    }

    // MARK: Suggestions

    enum Suggestion: Hashable { case member(Member), channel(Channel) }
    private var trigger: (sign: Character, query: String, range: NSRange)? {
        let prefix = String(decoding: Array(text.utf16.prefix(controller.cursor)), as: UTF16.self)
        if let match = prefix.firstMatch(of: /(?:^|\s)@([\w-]*)$/) { return ("@", match.1.lowercased(), range(match.1)) }
        if let match = prefix.firstMatch(of: /(?:^|\s)#([\p{L}\p{N}\p{M}_-]*)$/) { return ("#", match.1.precomposedStringWithCanonicalMapping.lowercased(), range(match.1)) }
        return nil
    }
    private func range(_ query: Substring) -> NSRange { NSRange(location: controller.cursor - query.utf16.count - 1, length: query.utf16.count + 1) }
    private var suggestions: [Suggestion] {
        guard isFocused, !dismissed, let trigger else { return [] }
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
        controller.insert(value, replacing: trigger.range)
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
            if editing != nil { editing = nil } else if draft.reply != nil { navigator.drafts[id].reply = nil } else { controller.dismiss() }
            return true
        }
        if key == .keyboardUpArrow, editing == nil, draft.isEmpty, files.isEmpty {
            let source = thread.map(room.thread) ?? room.timeline(channel.id)
            guard let last = source.last(where: { $0.author == room.user && !$0.deleted && $0.origin == .human }) else { return false }
            editing = last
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

private struct Camera: UIViewControllerRepresentable {
    let taken: (Data) -> Void
    @Environment(\.dismiss) private var dismiss
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: Camera
        init(_ parent: Camera) { self.parent = parent }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let data = (info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.9) { parent.taken(data) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}
