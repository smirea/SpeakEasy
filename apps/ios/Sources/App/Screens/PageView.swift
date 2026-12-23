import Core
import Feedback
import QuickLook
import SwiftUI

/// A page an agent published: Markdown set as an article, or HTML that fills the space.
struct PageView: View {
    let current: Artifact
    let room: Room
    let navigator: Navigator
    @State private var versions: [Artifact] = []
    @State private var text: String?
    @State private var shared: URL?
    @State private var problem: String?
    @State private var isDeleting = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    private var page: Artifact { navigator.pinnedPages[current.id] ?? current }
    private var path: String { room.contentPath(page) }
    private var link: URL? {
        room.channel(current.channel).flatMap { URL(string: room.address($0) + "?page=\(current.id)") }
    }
    /// Whoever runs the agent that published it, or an admin.
    private var canDelete: Bool { room.isAdmin || room.integration(current.creator ?? current.author)?.owner == room.user }
    /// The list item this page was opened from.
    private var focus: FrameView.Focus? {
        guard navigator.shownPlace == .lists, let target = navigator.listTarget else { return nil }
        for list in room.trip?.lists ?? [] { if let item = list.items.first(where: { $0.id == target }) { return .init(list: list.id, key: item.key) } }
        return nil
    }

    var body: some View {
        Group {
            if page.isHTML {
                FrameView(key: page.key, title: page.title, room: room, page: page, focus: focus, draft: draft).id(page.key).ignoresSafeArea(edges: .bottom)
            } else { article }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if page.version != current.version {
                HStack {
                    Text("Version \(page.version)").foregroundStyle(theme.dim)
                    Spacer()
                    Button("Back to latest") { navigator.pinnedPages[current.id] = nil }.fontWeight(.semibold).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect)
                }
                .font(.subheadline).padding(.horizontal, margin).frame(height: 44).background(theme.accentSoft)
                .transition(.move(edge: .top).combined(with: .opacity))
                .feedback("OlderVersion", data: page.version)
            }
        }
        .animation(Motion.settle, value: page.version)
        .background(theme.surface)
        .modifier(SpokenTitle(page.title))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu("Share", systemImage: "square.and.arrow.up") {
                    if let link { ShareLink("Share link", item: link) }
                    Button("Share as file", systemImage: "doc", action: share)
                }
            }
            ToolbarItem(placement: .primaryAction) {
                Menu("Page options", systemImage: "ellipsis") {
                    let pages = room.pages(current.channel)
                    if pages.count > 1 {
                        Menu("Pages", systemImage: "doc.on.doc") {
                            ForEach(pages) { item in Toggle(item.title, isOn: Binding { item.id == current.id } set: { _ in navigator.openPage(item) }) }
                        }
                    }
                    Menu("Versions", systemImage: "clock.arrow.circlepath") {
                        ForEach(versions, id: \.version) { item in
                            Toggle(isOn: Binding { item.version == page.version } set: { _ in navigator.pinnedPages[current.id] = item.version == current.version ? nil : item }) {
                                Text("Version \(item.version)")
                                Text("\(room.member(item.author).name), \(Format.day(item.date)) \(Format.time(item.date))")
                            }
                        }
                    }
                    Section("\(room.member(page.author).name), \(Format.day(page.date)) \(Format.time(page.date))") {
                        if let channel = room.channel(page.channel), navigator.shownPlace != .channel(channel.id) {
                            Button("Open #\(channel.name)", systemImage: "number") { navigator.go(.channel(channel.id)) }
                        }
                        if canDelete { Button("Delete page", systemImage: "trash", role: .destructive) { isDeleting = true } }
                    }
                }
            }
        }
        .sheet(item: $shared) { ShareSheet(items: [$0]) }
        .confirmationDialog("Delete \(current.title)?", isPresented: $isDeleting, titleVisibility: .visible) {
            Button("Delete page", role: .destructive, action: delete)
        } message: { Text("It goes for everyone, with \(current.version > 1 ? "all \(current.version) of its versions" : "its history"). This can’t be undone.") }
        .task(id: current.version) { versions = (try? await room.call("artifacts?id=\(escaped(current.id))")) ?? [current] }
        .feedback(self)
    }

    private var article: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let text { RichText(text: text, room: room, isArticle: true) } else if let problem {
                    Text(problem).foregroundStyle(theme.muted)
                    if room.isConnected { Button("Try again") { Task { await load() } }.fontWeight(.semibold).foregroundStyle(theme.accent) }
                } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 80) }
            }
            .padding(.horizontal, margin).padding(.top, 20).padding(.bottom, 60)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .task(id: page.key) { await load() }
        .onChange(of: room.isConnected) { if room.isConnected, problem != nil { Task { await load() } } }
        .feedback("Article", data: page.title)
    }
    private func load() async {
        problem = nil
        do { text = String(decoding: try Data(contentsOf: try await FileCache.file(path, api: room.api)), as: UTF8.self) } catch {
            guard !error.isCancellation else { return }
            (text, problem) = (nil, error is Failure ? "Couldn’t load this version." : SavedPages.missing)
        }
    }
    private func delete() {
        Task {
            do {
                let _: Empty = try await room.call("artifacts", ["id": .string(current.id)], method: "DELETE")
                navigator.close()
            } catch { room.report(error) }
        }
    }
    private func share() {
        Task {
            do {
                let kind = page.isHTML ? ".html" : ".md"
                let name = page.title.replacing("/", with: "-")
                let copy = URL.temporaryDirectory.appending(path: name.lowercased().hasSuffix(kind) ? name : name + kind)
                try? FileManager.default.removeItem(at: copy)
                try FileManager.default.copyItem(at: try await FileCache.file(path, api: room.api), to: copy)
                shared = copy
            } catch { room.report(error) }
        }
    }
    /// Text the page hands to the composer goes to the channel that published it.
    private func draft(_ text: String) {
        navigator.drafts.append(text, to: page.channel)
        if navigator.shownPlace != .channel(page.channel) { navigator.go(.channel(page.channel)) } else if navigator.isCompact { navigator.close() }
    }
}

extension URL: @retroactive Identifiable { public var id: String { absoluteString } }
