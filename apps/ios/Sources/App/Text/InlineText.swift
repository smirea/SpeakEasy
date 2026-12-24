import Core
import Feedback
import SwiftUI

/// Addresses inside the app, carried by text links and handled where the workspace is shown.
enum AppLink {
    static let scheme = "speakeasy-app"
    case member(String), channel(String), message(Int, thread: Int?), page(String), list(String), item(String), plan(String), itinerary, unit(Int)

    var url: URL {
        switch self {
        case .member(let id): make("member", id)
        case .channel(let id): make("channel", id)
        case .message(let seq, let thread): make("message", "\(seq)\(thread.map { "/\($0)" } ?? "")")
        case .page(let id): make("page", id)
        case .list(let id): make("list", id)
        case .item(let id): make("item", id)
        case .plan(let item): make("plan", item)
        case .itinerary: make("itinerary", "all")
        case .unit(let index): make("unit", "\(index)")
        }
    }
    private func make(_ host: String, _ path: String) -> URL { URL(string: "\(Self.scheme)://\(host)/\(escaped(path).replacing("%2F", with: "/"))")! }

    init?(_ url: URL) {
        guard url.scheme == Self.scheme else { return nil }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard let first = parts.first else { return nil }
        switch url.host() {
        case "member": self = .member(first)
        case "channel": self = .channel(first)
        case "message":
            guard let seq = Int(first) else { return nil }
            self = .message(seq, thread: parts.count > 1 ? Int(parts[1]) : nil)
        case "page": self = .page(first)
        case "list": self = .list(first)
        case "item": self = .item(first)
        case "plan": self = .plan(first)
        case "itinerary": self = .itinerary
        case "unit":
            guard let index = Int(first) else { return nil }
            self = .unit(index)
        default: return nil
        }
    }
}

extension AppLink {
    /// Where a link someone wrote goes. Pages link to others in their channel, and to lists and items, by ID alone.
    static func address(_ href: String?) -> URL? {
        guard let href else { return nil }
        if let match = href.wholeMatch(of: /\?(page|list|item)=([a-f0-9]{16})/) {
            let id = String(match.2)
            return (match.1 == "page" ? AppLink.page(id) : match.1 == "list" ? .list(id) : .item(id)).url
        }
        if href == "?itinerary" { return AppLink.itinerary.url }
        return URL(string: href)
    }
}

/// One run of styled text: people, channels, links, units and custom emoji included.
struct InlineText: View {
    let items: [Inline]
    let room: Room
    var font: UIFont.TextStyle = .body
    var weight: Font.Weight?
    /// A single quiet line, such as a quote or a status, where nothing can be tapped.
    var isPlain = false
    @Environment(\.theme) private var theme
    @Environment(\.isInViewport) private var isInViewport
    @State private var emoji: [String: UIImage] = [:]
    @State private var unit: OpenUnit?
    @Environment(\.openURL) private var openURL

    private struct OpenUnit: Identifiable { let id: Int }
    private struct Load: Equatable {
        var items: [Inline]
        var isInViewport: Bool
    }

    var body: some View {
        text
            .task(id: Load(items: items, isInViewport: isInViewport)) {
                guard isInViewport else {
                    emoji = [:]
                    return
                }
                await loadEmoji()
            }
            .task(id: Load(items: items, isInViewport: isInViewport)) {
                guard isInViewport else { return }
                for item in items where item.kind == .message { if let seq = item.seq { await room.fetch(seq) } }
            }
            .environment(\.openURL, OpenURLAction { url in
                if case .unit(let index) = AppLink(url) { unit = OpenUnit(id: index) } else { openURL(url) }
                return .handled
            })
            .popover(item: $unit) { open in
                // The text can change while this is open.
                if items.indices.contains(open.id) { UnitCard(item: items[open.id], room: room) { unit = nil }.presentationCompactAdaptation(.popover) }
            }
            .onChange(of: items) { unit = nil }
    }

    private var emojiSize: CGFloat { UIFont.preferredFont(forTextStyle: font).lineHeight * 1.05 }
    private func ready(_ key: String) -> UIImage? { emoji[key] ?? FileCache.ready(room.filePath(key), pixels: 96) }
    private func loadEmoji() async {
        for key in Set(items.filter { $0.kind == .emoji }.compactMap(\.id)) where ready(key) == nil {
            emoji[key] = try? await FileCache.image(room.filePath(key), pixels: 96, api: room.api)
        }
    }

    private var text: Text {
        var result = Text(verbatim: "")
        var run = AttributedString()
        for (index, item) in items.enumerated() {
            if item.kind == .emoji, let key = item.id, let image = ready(key), let pixels = image.cgImage {
                let icon = Text(Image(uiImage: UIImage(cgImage: pixels, scale: CGFloat(pixels.height) / emojiSize, orientation: .up)))
                    .baselineOffset(-emojiSize * 0.2).accessibilityLabel(item.text)
                result = Text("\(result)\(Text(run))\(icon)")
                run = AttributedString()
            } else { run += styled(item, index) }
        }
        return Text("\(result)\(Text(run))")
    }

    private func styled(_ item: Inline, _ index: Int) -> AttributedString {
        var part = AttributedString(label(item))
        var base = Font.system(TextStyle(font))
        if let weight { base = base.weight(weight) }
        if item.code == true {
            base = .system(TextStyle(font), design: .monospaced)
            part.backgroundColor = theme.soft
        }
        if item.bold == true { base = base.weight(.semibold) }
        if item.italic == true { base = base.italic() }
        part.font = base
        if item.strike == true { part.strikethroughStyle = .single }
        switch item.kind {
        case .text, .emoji: break
        case .mention, .channel, .message:
            part.foregroundColor = item.kind == .mention && item.id.map { room.member($0).isAgent } == true ? theme.agent : theme.accent
            if weight == nil { part.font = base.weight(.medium) }
        case .unit, .image: break
        }
        if isPlain { return part }
        if let url = link(item, index) {
            part.link = url
            if item.kind == .unit {
                part.foregroundColor = theme.ink
                part.underlineStyle = Text.LineStyle(pattern: .dot, color: theme.muted)
            } else if item.kind != .mention { part.foregroundColor = theme.accent }
        }
        return part
    }

    private func label(_ item: Inline) -> String {
        switch item.kind {
        case .mention: return "@" + item.text
        case .channel: return "#" + item.text
        case .image: return item.text.isEmpty ? "Image" : item.text
        case .message:
            guard let seq = item.seq, let known = room.resolve(seq) else { return "Message" }
            guard let message = known else { return "Message unavailable" }
            if message.deleted { return "Deleted message" }
            return "↪ " + room.member(message.author).name + ": " + room.script.snippet(message, limit: 70)
        default:
            if item.bare == true, let href = item.href, let title = Previews.shared.preview(href)?.title, !title.isEmpty { return title }
            return item.text
        }
    }
    private func link(_ item: Inline, _ index: Int) -> URL? {
        switch item.kind {
        case .mention: item.id.map { AppLink.member($0).url }
        case .channel: item.id.map { AppLink.channel($0).url }
        case .message: item.seq.map { AppLink.message($0, thread: item.thread).url }
        case .unit: item.href == nil && item.rows?.isEmpty == false ? AppLink.unit(index).url : AppLink.address(item.href)
        default: AppLink.address(item.href)
        }
    }
}

private func TextStyle(_ style: UIFont.TextStyle) -> Font.TextStyle {
    switch style {
    case .largeTitle: .largeTitle
    case .title1: .title
    case .title2: .title2
    case .title3: .title3
    case .headline: .headline
    case .subheadline: .subheadline
    case .footnote: .footnote
    case .caption1: .caption
    default: .body
    }
}

/// The same amount in other units. Choosing one shows every value in it, and choosing it again shows them as written.
private struct UnitCard: View {
    let item: Inline
    let room: Room
    let close: () -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(item.rows ?? [], id: \.code) { row in
                Button {
                    if let unit = item.id.flatMap(Room.Unit.init) { room.toggle(unit, row.code) }
                    close()
                } label: {
                    HStack(spacing: 20) {
                        Text(row.text).monospacedDigit()
                        Spacer(minLength: 0)
                        Image(systemName: "checkmark").font(.footnote.weight(.semibold)).opacity(item.active == row.code ? 1 : 0)
                    }
                    .foregroundStyle(item.active == row.code ? theme.accent : theme.ink)
                    .padding(.horizontal, 18).padding(.vertical, 11)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(item.active == row.code ? .isSelected : [])
            }
        }
        .padding(.vertical, 6)
        .frame(minWidth: 170)
        .themed()
        .feedback(self)
    }
}
