import Core
import Feedback
import PhotosUI
import QuickLook
import SwiftUI

/// The booking email, the tickets and whatever else people need for an item, each readable right here.
struct ItemRefs: View {
    let item: ListItem
    let room: Room
    let navigator: Navigator
    /// Whether people can attach more and take things off.
    var canEdit = false
    @State private var open: Set<String>
    @State private var shown: URL?
    @State private var isBusy = false
    @State private var isPickingFiles = false
    @State private var isPickingPhotos = false
    @State private var isLinking = false
    @State private var photos: [PhotosPickerItem] = []
    @State private var link = ""
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    init(item: ListItem, room: Room, navigator: Navigator, canEdit: Bool = false) {
        (self.item, self.room, self.navigator, self.canEdit) = (item, room, navigator, canEdit)
        _open = State(initialValue: Set(Store.read("open-refs:\(room.space.id)") ?? [String]()))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(room.refs(item.id)) { ref in
                row(ref)
                if open.contains(fold(ref)), let message = ref.message { said(ref, message).transition(.opacity) }
            }
            if canEdit { attach }
        }
        .quickLookPreview($shown)
        .feedback("ItemRefs", data: room.refs(item.id).count)
    }

    private func row(_ ref: ItemRefView) -> some View {
        Group {
            // In a sheet the page opens on top, and going back returns here.
            if canEdit, let page = ref.page { NavigationLink(value: Navigator.Sheet.page(page)) { label(ref) } } else { Button { tap(ref) } label: { label(ref) } }
        }
        .buttonStyle(RowStyle())
        .contextMenu {
            if let message = ref.message { Button("Show in chat", systemImage: "bubble.left") { navigator.show(message.seq, thread: message.thread) } }
            if canEdit { Button("Take off", systemImage: "xmark", role: .destructive) { room.updateLists(["op": "detach", "item": .string(item.id), "ref": .string(ref.key)]) } }
        }
        .feedback("ItemRef", data: (kind: ref.kind.rawValue, title: ref.title))
    }
    private func label(_ ref: ItemRefView) -> some View {
        HStack(spacing: 12) {
            Group {
                if let file = ref.file, ref.kind == .image { Picture(photo: "file:\(file.key)", symbol: "photo", room: room, points: 48) }
                else if ref.kind == .message, let message = ref.message { AvatarView(member: room.member(message.author), room: room, size: 28) }
                else { Image(systemName: symbol(ref)).font(.title3).foregroundStyle(theme.accent).accessibilityHidden(true) }
            }
            .frame(width: 38, height: 38)
            VStack(alignment: .leading, spacing: 1) {
                Text(ref.title).fontWeight(.medium).foregroundStyle(theme.ink).lineLimit(1)
                let about = about(ref)
                if !about.isEmpty { Text(about).font(.footnote).foregroundStyle(theme.muted).lineLimit(1) }
            }
            Spacer(minLength: 0)
            if ref.kind == .email || ref.kind == .message {
                Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(theme.muted).rotationEffect(.degrees(open.contains(fold(ref)) ? 180 : 0)).accessibilityHidden(true)
            }
        }
        .font(.subheadline).frame(minHeight: 48)
    }
    private func fold(_ ref: ItemRefView) -> String { "\(item.id):\(ref.key)" }
    private func symbol(_ ref: ItemRefView) -> String {
        switch ref.kind {
        case .email: "envelope"
        case .message: "bubble.left"
        case .image: "photo"
        case .file: "doc"
        case .page: "doc.text"
        case .link: "link"
        }
    }
    private func about(_ ref: ItemRefView) -> String {
        [ref.kind == .page ? "Page" : ref.from, ref.message == nil ? ref.file.map { Format.size($0.size) } : nil, ref.message.map { Format.day($0.date) }].compactMap(\.self).joined(separator: " · ")
    }
    private func tap(_ ref: ItemRefView) {
        if let file = ref.file {
            Task { do { shown = try await FileCache.named(file.name, path: room.filePath(file.key), api: room.api) } catch { room.report(error) } }
        } else if let page = ref.page { navigator.sheet = .page(page) } else if let url = ref.href.flatMap(URL.init) { openURL(url) } else {
            let fold = fold(ref)
            withAnimation(Motion.settle) { open.formSymmetricDifference([fold]) }
            Store.update("open-refs:\(room.space.id)") { [isOpen = open.contains(fold)] (folds: inout [String]) in
                folds.removeAll { $0 == fold }
                if isOpen { folds.append(fold) }
            }
        }
    }
    private func said(_ ref: ItemRefView, _ message: Message) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if let letter = ref.letter { InlineText(items: letter, room: room, font: .subheadline).lineSpacing(3).textSelection(.enabled) }
            else if !message.text.isEmpty { DocumentView(text: message.text, room: room, navigator: navigator) }
            if !message.files.isEmpty { Attachments(message: message, files: [], room: room) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 2).padding(.bottom, 12).modifier(PagePadding())
        .feedback("ItemRefBody", data: ref.title)
    }

    private var attach: some View {
        Menu {
            Button("Photos", systemImage: "photo.on.rectangle") { isPickingPhotos = true }
            Button("Files", systemImage: "folder") { isPickingFiles = true }
            Button("Link to a message, page or site", systemImage: "link") { link = ""; isLinking = true }
        } label: {
            Label(isBusy ? "Uploading…" : "Attach a ticket, message or link", systemImage: "paperclip").labelStyle(.titleAndIcon).font(.subheadline).foregroundStyle(theme.muted).frame(minHeight: 44).contentShape(.rect)
        }
        .disabled(isBusy)
        .modifier(PagePadding())
        .photosPicker(isPresented: $isPickingPhotos, selection: $photos, maxSelectionCount: Limits.files, preferredItemEncoding: .compatible)
        .fileImporter(isPresented: $isPickingFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            switch result {
            case .success(let urls): upload(urls.count) { urls.compactMap(Attachment.init(copying:)) }
            case .failure(let error): room.report(error)
            }
        }
        .onChange(of: photos) {
            guard !photos.isEmpty else { return }
            let picked = photos
            photos = []
            upload(picked.count) { await Attachment.load(picked) }
        }
        .alert("Attach a link", isPresented: $isLinking) {
            TextField("Message, page or website", text: $link).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("Attach", action: attachLink)
            Button("Cancel", role: .cancel) {}
        }
    }
    private func upload(_ count: Int, _ files: @escaping () async -> [Attachment]) {
        isBusy = true
        Task {
            let files = await files()
            if !files.isEmpty { await room.attach(files, to: item) }
            // Nothing else shows which of them are there.
            if files.count < count { room.say(count == 1 ? "That file couldn’t be read. Try it again." : "\(count - files.count) of \(count) files couldn’t be read. Try those again.") }
            isBusy = false
        }
    }
    private func attachLink() {
        let text = link.trimmingCharacters(in: .whitespacesAndNewlines), address = text.contains("://") ? text : "https://\(text)"
        guard let url = URL(string: address), url.host()?.contains(".") == true || url.host() == AppEnvironment.webURL.host() else { return room.say("Paste the link of a message, a page or a website.") }
        let place = RoomLink(url, origin: AppEnvironment.webURL).flatMap { room.space.hasSlug($0.slug) ? $0 : nil }
        let ref: JSON = if let page = place?.page { ["page": .string(page)] } else if let message = place?.message ?? place?.thread { ["message": .int(message)] } else { ["href": .string(address)] }
        room.updateLists(["op": "attach", "item": .string(item.id), "refs": .array([ref])])
    }
}
