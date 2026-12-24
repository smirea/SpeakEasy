import Core
import Feedback
import SwiftUI

extension EnvironmentValues {
    /// The item a page was opened for, marked until the person has found it.
    @Entry var focusedItem: String?
}

/// A message or page: its words, and each block as something live. Words keep the margin. On a phone
/// blocks run to both edges, and in a wide pane they line up with the words.
struct DocumentView: View {
    let text: String
    let room: Room
    let navigator: Navigator
    /// The page this is. Without one it is a message.
    var page: Artifact?
    /// Text an agent's HTML asks to put in the composer.
    var draft: (String) -> Void = { _ in }
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.paneWidth) private var pane

    var body: some View {
        let document = room.document(text, article: page != nil)
        VStack(alignment: .leading, spacing: page == nil ? 10 : 16) {
            if let page, !document.hasCover { byline(page) }
            ForEach(Array(document.parts.enumerated()), id: \.offset) { index, part in
                Group {
                    if case .text(let blocks) = part { RichText(blocks: blocks, room: room, isArticle: page != nil, scope: page?.id ?? "\(text.count)") } else {
                        placed(part, index)
                    }
                }
                .id(index)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func byline(_ page: Artifact) -> some View { Byline(page: page, room: room) }
    /// Only what scrolls sideways passes through the margins of a wide pane, and the cover of a page takes the whole width. HTML gets the margin to do the same.
    private func placed(_ part: LiveDocument.Part, _ index: Int) -> some View {
        let spans = switch part { case .html, .cover: true; default: pane < 560 }
        let inset = spans ? 0 : margin
        return block(part, index).environment(\.pageMargin, margin - inset).environment(\.paneWidth, pane - 2 * inset).environment(\.bleed, inset).padding(.horizontal, inset - margin)
    }
    @ViewBuilder private func block(_ part: LiveDocument.Part, _ index: Int) -> some View {
        switch part {
        case .text: EmptyView()
        case .items(let items): ItemsBlock(items: items, source: .init(text: text, part: index), room: room, navigator: navigator, isArticle: page != nil)
        case .photos(let photos): PhotosBlock(photos: photos, room: room)
        case .cover(let photos, let blocks): CoverBlock(photos: photos, blocks: blocks, room: room) { if let page { byline(page) } }
        case .poll(let poll): PollBlock(poll: poll, room: room)
        case .chart(let chart): ChartBlock(chart: chart)
        case .html(let html):
            // While a message is on its way, its HTML has no key yet.
            if let key = html.key {
                VStack(alignment: .leading, spacing: 8) {
                    if let title = html.title { Text(title).font(.subheadline.weight(.semibold)).modifier(PagePadding()) }
                    FrameView(key: key, title: html.title ?? "Visual", room: room, page: page, suggestedHeight: html.height ?? 240, draft: draft)
                }
                .feedback("HtmlBlock", data: html.title)
            }
        }
    }
}

/// Who wrote a page. It scrolls away with it.
private struct Byline: View {
    let page: Artifact
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        let author = room.member(page.author)
        HStack(spacing: 7) {
            AvatarView(member: author, room: room, size: 20)
            Text("\(Text(author.name).foregroundStyle(author.isAgent ? theme.agent : theme.dim)) · \(Format.day(page.date))").lineLimit(1)
        }
        .font(.footnote).foregroundStyle(theme.muted)
        .feedback("Byline", data: author.name)
    }
}

/// Places, in whichever view their author chose.
struct ItemsBlock: View {
    /// Where the block is written, for the shared rules to look at it again.
    struct Source: Hashable {
        var text: String
        var part: Int
    }
    let items: LiveDocument.Items
    let source: Source
    let room: Room
    let navigator: Navigator
    let isArticle: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        if items.kind != .days, items.rows.isEmpty {
            Text("Nothing here yet.").foregroundStyle(theme.muted).modifier(PagePadding())
        } else {
            switch items.kind {
            case .strip: StripBlock(groups: items.groups, room: room)
            case .rows: RowsBlock(items: items, source: source, room: room, isArticle: isArticle)
            case .map: MapBlock(items: items, source: source, room: room, navigator: navigator, isArticle: isArticle)
            case .compare: CompareBlock(items: items, room: room)
            case .days: DaysBlock(items: items, room: room)
            }
        }
    }
}

/// The name of a group of places, or of a day.
struct GroupTitle: View {
    let title: String
    var color: Color?
    var body: some View {
        HStack(spacing: 8) {
            if let color { Circle().fill(color).frame(width: 9, height: 9).accessibilityHidden(true) }
            Text(title).font(.headline)
        }
        .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
    }
}

/// Groups to choose from in one line that scrolls: days, or the parts of a map.
struct GroupTabs: View {
    let titles: [String]
    /// The color of each one's pins, where there are several.
    var colors: [Color] = []
    /// Nil shows all of them, where that can be chosen.
    @Binding var chosen: Int?
    var hasAll = false
    @Namespace private var line
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                HStack(spacing: 24) {
                    if hasAll { tab(nil, "All") }
                    ForEach(titles.indices, id: \.self) { tab($0, titles[$0]) }
                }
                .padding(.horizontal, margin)
            }
            .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal).clipped()
            .onChange(of: chosen, initial: true) { old, new in withAnimation(old == new ? nil : Motion.settle) { proxy.scrollTo(new ?? -1, anchor: .center) } }
        }
        .accessibilityElement(children: .contain).accessibilityAddTraits(.isTabBar)
        .sensoryFeedback(.selection, trigger: chosen)
        .feedback("GroupTabs", data: titles)
    }
    private func tab(_ index: Int?, _ title: String) -> some View {
        let isCurrent = index == chosen
        return Button { withAnimation(Motion.quick) { chosen = index } } label: {
            HStack(spacing: 7) {
                if let index, index < colors.count { Circle().fill(colors[index]).frame(width: 8, height: 8).accessibilityHidden(true) }
                Text(title).fontWeight(isCurrent ? .semibold : .regular).foregroundStyle(isCurrent ? theme.ink : theme.dim)
            }
            .font(.subheadline).lineLimit(1).fixedSize().frame(height: 44)
            .overlay(alignment: .bottom) { if isCurrent { Rectangle().fill(theme.accent).frame(height: 2).matchedGeometryEffect(id: "line", in: line) } }
            .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(isCurrent ? .isSelected : [])
        .id(index ?? -1)
    }
}
