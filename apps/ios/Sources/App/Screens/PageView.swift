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
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    private var page: Artifact { navigator.pinnedPages[current.id] ?? current }
    private var path: String { room.path("content?key=\(escaped(page.key))") }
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
            ToolbarItem(placement: .primaryAction) { Button("Share", systemImage: "square.and.arrow.up", action: share) }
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
                    }
                }
            }
        }
        .sheet(item: $shared) { ShareSheet(items: [$0]) }
        .task(id: current.version) { versions = (try? await room.call("artifacts?id=\(escaped(current.id))")) ?? [current] }
        .feedback(self)
    }

    private var article: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let text { RichText(text: text, room: room, isArticle: true) } else if let problem {
                    Text(problem).foregroundStyle(theme.muted)
                    Button("Try again") { Task { await load() } }.fontWeight(.semibold).foregroundStyle(theme.accent)
                } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 80) }
            }
            .padding(.horizontal, margin).padding(.top, 20).padding(.bottom, 60)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .task(id: page.key) { await load() }
        .feedback("Article", data: page.title)
    }
    private func load() async {
        problem = nil
        do { text = String(decoding: try Data(contentsOf: try await FileCache.file(path, api: room.api)), as: UTF8.self) } catch {
            if !error.isCancellation { problem = "Couldn’t load this version." }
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
