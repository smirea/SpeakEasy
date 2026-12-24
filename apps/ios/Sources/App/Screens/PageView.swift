import Core
import Feedback
import QuickLook
import SwiftUI

/// A page an agent published: an article of words and live blocks. One that is a single piece of HTML gets the whole space.
struct PageView: View {
    let current: Artifact
    let room: Room
    let navigator: Navigator
    @State private var versions: [Artifact] = []
    @State private var text: String?
    @State private var shared: URL?
    @State private var problem: String?
    /// Counts up to load again.
    @State private var tries = 0
    @State private var isDeleting = false
    @State private var focused: String?
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    private var page: Artifact { navigator.pinnedPages[current.id] ?? current }
    private var path: String { room.documentPath(page) }
    private var link: URL? {
        room.channel(current.channel).flatMap { URL(string: room.address($0) + "?page=\(current.id)") }
    }
    /// Whoever runs the agent that published it, or an admin.
    private var canDelete: Bool { room.isAdmin || room.integration(current.creator ?? current.author)?.owner == room.user }
    var body: some View {
        Group {
            if let text, let whole = room.document(text, article: true).whole {
                FrameView(key: whole, title: page.title, room: room, page: page, fills: true, draft: draft).id(whole).ignoresSafeArea(edges: .bottom)
            } else { article }
        }
        .task(id: Load(key: page.key, tries: tries)) { await load() }
        .onChange(of: room.isConnected) { if room.isConnected, problem != nil { tries += 1 } }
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
                Menu("Page options", systemImage: "ellipsis") {
                    Section {
                        if let link { ShareLink("Share link", item: link) }
                        Button("Share as file", systemImage: "doc", action: share)
                    }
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
                    Section {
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
        ScrollViewReader { proxy in
            ScrollView {
                Group {
                    if let text { DocumentView(text: text, room: room, navigator: navigator, page: page, draft: draft) } else if let problem {
                        VStack(alignment: .leading, spacing: 20) {
                            Text(problem).foregroundStyle(theme.muted)
                            if room.isConnected { Button("Try again") { tries += 1 }.fontWeight(.semibold).foregroundStyle(theme.accent) }
                        }
                    } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 80) }
                }
                .padding(.horizontal, margin).padding(.top, startsWithPicture ? 0 : 8).padding(.bottom, 60)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            // The picture of a page reaches up behind the bar.
            .ignoresSafeArea(edges: startsWithPicture ? .top : [])
            .toolbarBackgroundVisibility(startsWithPicture ? .hidden : .automatic, for: .navigationBar)
            .environment(\.focusedItem, focused)
            .task(id: Focus(item: navigator.pageItem, isLoaded: text != nil)) { await find(navigator.pageItem, proxy) }
        }
        .feedback("Article", data: page.title)
    }
    private var startsWithPicture: Bool {
        guard let text, case .photos = room.document(text, article: true).parts.first else { return false }
        return true
    }
    private struct Focus: Equatable { var item: String?, isLoaded: Bool }
    /// Brings the item this page was opened for into view, and marks it until the person has found it.
    private func find(_ item: String?, _ proxy: ScrollViewProxy) async {
        guard let item, let text else { return }
        let parts = room.document(text, article: true).parts
        guard let index = parts.firstIndex(where: { if case .items(let items) = $0 { items.rows.contains { $0.item == item } } else { false } }) else { return }
        focused = item
        // Pictures above it still find their height.
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
        withAnimation(Motion.settle) {
            proxy.scrollTo(index, anchor: .top)
            if case .items(let items) = parts[index], items.kind == .rows { proxy.scrollTo("item:\(item)", anchor: .center) }
        }
        try? await Task.sleep(for: .seconds(1.6))
        withAnimation(Motion.settle) { focused = nil }
    }
    /// One at a time: turning to another version or trying again ends the last one, so it can't answer late.
    private struct Load: Equatable { var key: String, tries: Int }
    private func load() async {
        problem = nil
        do {
            let loaded = String(decoding: try Data(contentsOf: try await FileCache.file(path, api: room.api)), as: UTF8.self)
            if !Task.isCancelled { text = loaded }
        } catch {
            guard !error.isCancellation, !Task.isCancelled else { return }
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
                let kind = ".md"
                let name = page.title.replacing("/", with: "-")
                let copy = URL.temporaryDirectory.appending(path: name.lowercased().hasSuffix(kind) ? name : name + kind)
                try? FileManager.default.removeItem(at: copy)
                try FileManager.default.copyItem(at: try await FileCache.file(path, api: room.api), to: copy)
                shared = copy
            } catch { room.report(error) }
        }
    }
    /// Text the page hands to the composer goes to the channel that published it.
    private func draft(_ text: String) { navigator.draft(text, in: page.channel) }
}

extension URL: @retroactive Identifiable { public var id: String { absoluteString } }
