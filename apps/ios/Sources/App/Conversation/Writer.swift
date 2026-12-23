import Core
import PhotosUI
import SwiftUI

/// What is being written in one channel or thread: its draft, the message being edited, and what can be added to it.
/// The composer and the buttons beside it on iPhone Duo's cover both act through this.
@Observable final class Writer {
    enum Source { case photos, camera, files, emoji }

    let channel: String
    let thread: Int?
    @ObservationIgnored let room: Room
    @ObservationIgnored let navigator: Navigator
    var edited = ""
    var editing: Message? {
        didSet {
            guard let editing, editing != oldValue else { return }
            edited = editing.text
            focus()
        }
    }
    /// Where the next attachment or emoji comes from, while its picker is open.
    var source: Source?
    /// Goes up with every message sent.
    private(set) var sends = 0
    private(set) var isSaving = false
    private(set) var isFocused = false
    var cursor = 0
    /// The text view can arrive after the wish to type in it.
    @ObservationIgnored weak var view: UITextView? { didSet { if view != nil, isFocused { focus() } } }

    init(channel: String, thread: Int? = nil, room: Room, navigator: Navigator) {
        self.channel = channel
        self.thread = thread
        self.room = room
        self.navigator = navigator
    }

    var id: String { Drafts.id(channel: channel, thread: thread) }
    var files: [Attachment] { navigator.drafts.files[id] ?? [] }
    var text: String {
        get { editing == nil ? navigator.drafts[id].text : edited }
        set { if editing == nil { navigator.drafts[id].text = newValue } else { edited = newValue } }
    }
    /// The latest words of the message being answered, unless it was deleted meanwhile.
    var reply: Quote? {
        guard editing == nil, let reply = navigator.drafts[id].reply else { return nil }
        guard let message = room.resolve(reply.seq) ?? nil else { return reply }
        return message.deleted ? nil : message.excerpt
    }
    var isBlank: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    var canSend: Bool {
        let hasContent = !isBlank || (editing == nil ? !files.isEmpty : !(editing?.files.isEmpty ?? true) || editing?.card != nil)
        return hasContent && !isSaving && text.utf16.count <= Limits.text
    }
    /// Whether anything is being written. Without it, iPhone Duo's cover shows only the button to start.
    var isOpen: Bool { isFocused || editing != nil || !files.isEmpty || !navigator.drafts[id].isEmpty }

    func focus() {
        isFocused = true
        view?.becomeFirstResponder()
    }
    func dismiss() { view?.resignFirstResponder() }
    func focusChanged(_ focused: Bool) { isFocused = focused }

    /// Replaces a UTF-16 range, or types at the cursor.
    func insert(_ value: String, replacing range: NSRange? = nil) {
        guard let view, view.window != nil else {
            text += value
            return focus()
        }
        focus()
        let target = range ?? view.selectedRange
        guard let start = view.position(from: view.beginningOfDocument, offset: target.location),
              let end = view.position(from: start, offset: target.length), let place = view.textRange(from: start, to: end) else { return }
        view.replace(place, withText: value)
    }
    /// Adds words to the draft, on their own line.
    func append(_ value: String) {
        editing = nil
        navigator.drafts.append(value, to: id)
        focus()
    }
    func answer(_ message: Message) {
        editing = nil
        navigator.drafts[id].reply = message.excerpt
        focus()
    }

    func submit() {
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
        room.send(value, files: files, reply: reply, channel: channel, thread: thread)
        navigator.drafts[id] = Drafts.Draft()
        navigator.drafts.setFiles([], for: id)
        sends += 1
    }

    func attach(_ items: [Attachment]) {
        guard editing == nil else { return room.say("Finish editing before adding files.") }
        guard !items.isEmpty else { return room.say("Couldn’t read that file.") }
        guard files.count + items.count <= Limits.files, items.allSatisfy({ $0.size > 0 && $0.size <= Limits.file }) else {
            return room.say("Choose up to 10 nonempty files of 20 MB or less.")
        }
        navigator.drafts.setFiles(files + items, for: id)
    }
    func attach(_ items: [PhotosPickerItem]) async {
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

/// Puts the composer under a conversation. Where iPhone Duo's cover has its side bar, the buttons live there within reach of
/// the thumb, and the composer only takes room while something is being written.
struct Writing<Above: View>: ViewModifier {
    let channel: Channel
    let writer: Writer
    @ViewBuilder let above: Above
    @State private var photos: [PhotosPickerItem] = []
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        content
            .preference(key: FillsSideBar.self, value: hasSideBar && writer.isFocused)
            .safeAreaBar(edge: .bottom, spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    above
                    if !channel.isDirect, !hasSideBar || writer.isOpen {
                        Composer(channel: channel, writer: writer).transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                }
                .padding(.top, 8)
                .animation(Motion.settle, value: writer.isOpen)
            }
            .toolbar {
                if hasSideBar && !channel.isDirect {
                    ToolbarItemGroup(placement: .bottomBar) {
                        // On its side, the cover leaves room beside the keyboard for only the back button and this one.
                        if writer.editing == nil, !writer.isFocused || height != .compact { AddMenu(writer: writer) }
                        WriteButton(writer: writer)
                    }
                }
            }
            .photosPicker(isPresented: isPicking(.photos), selection: $photos, maxSelectionCount: Limits.files, preferredItemEncoding: .compatible)
            .fileImporter(isPresented: isPicking(.files), allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
                if case .success(let urls) = result { writer.attach(urls.compactMap(Attachment.init(copying:))) }
            }
            .sheet(isPresented: isPicking(.emoji)) { EmojiPicker(room: writer.room, navigator: writer.navigator) { writer.insert($0) } }
            .fullScreenCover(isPresented: isPicking(.camera)) {
                Camera { data in if let photo = Attachment(data: data, name: "Photo.jpg", type: "image/jpeg") { writer.attach([photo]) } }.ignoresSafeArea()
            }
            .onChange(of: photos) {
                guard !photos.isEmpty else { return }
                let items = photos
                photos = []
                Task { await writer.attach(items) }
            }
            // Someone deleted the message being edited.
            .onChange(of: writer.editing.flatMap { writer.room.resolve($0.seq) ?? nil }?.deleted) { _, deleted in if deleted == true { writer.editing = nil } }
    }
    private func isPicking(_ source: Writer.Source) -> Binding<Bool> {
        Binding { writer.source == source } set: { if !$0, writer.source == source { writer.source = nil } }
    }
}

/// Starts a message, sends it, or puts the keyboard away when there is nothing to send.
private struct WriteButton: View {
    let writer: Writer
    @Environment(\.theme) private var theme
    private enum Role { case write, hide, send, save }
    private var role: Role {
        if writer.editing != nil { return .save }
        if !writer.isOpen { return .write }
        return writer.isFocused && writer.files.isEmpty && writer.isBlank ? .hide : .send
    }
    var body: some View {
        let role = role
        Button {
            switch role {
            case .write: writer.focus()
            case .hide: writer.dismiss()
            case .send, .save: writer.submit()
            }
        } label: {
            switch role {
            case .write: Label("Write a message", systemImage: "square.and.pencil")
            case .hide: Label("Hide keyboard", systemImage: "keyboard.chevron.compact.down")
            case .send: Label("Send", systemImage: "paperplane.fill")
            case .save: Label("Save", systemImage: "checkmark")
            }
        }
        .buttonStyle(.glassProminent)
        .tint(role == .hide ? theme.soft : theme.accent).foregroundStyle(role == .hide ? theme.ink : theme.accentInk)
        .disabled((role == .send || role == .save) && !writer.canSend)
    }
}

/// Everything a message can carry besides words, and the way into a huddle.
struct AddMenu: View {
    let writer: Writer
    var body: some View {
        Menu("Add", systemImage: "plus") {
            Button("Photos", systemImage: "photo.on.rectangle") { writer.source = .photos }
            if UIImagePickerController.isSourceTypeAvailable(.camera) { Button("Camera", systemImage: "camera") { writer.source = .camera } }
            Button("Files", systemImage: "paperclip") { writer.source = .files }
            Button("Emoji", systemImage: "face.smiling") { writer.source = .emoji }
            if writer.thread == nil && writer.room.presence.huddles[writer.channel] == nil && !writer.room.huddle.isJoined {
                Divider()
                Button {
                    writer.room.huddle.join(writer.channel)
                } label: {
                    Label("Start huddle", systemImage: "headphones")
                    Text("Audio is saved to this channel")
                }
                .disabled(!writer.room.isConnected)
            }
        }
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
