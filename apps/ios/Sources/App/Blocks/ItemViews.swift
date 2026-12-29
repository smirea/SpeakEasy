import Core
import Feedback
import SwiftUI

/// The name of a row, which opens what it stands for.
struct RowName: View {
    let row: LiveDocument.Row
    var font = Font.headline
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    var body: some View {
        let url = row.item.map { AppLink.item($0).url } ?? AppLink.address(row.href)
        if let url {
            Button { openURL(url) } label: { name.foregroundStyle(theme.ink).contentShape(.rect) }.buttonStyle(.pressable)
        } else { name.foregroundStyle(row.gone ? theme.muted : theme.ink) }
    }
    private var name: some View { Text(row.name).font(font).struck(row.changes?.contains { $0.kind == .remove } == true, theme.danger).multilineTextAlignment(.leading) }
}

/// What a row says beside its picture: the facts people compare first and why it is here. Everyone's votes stand under that, or
/// at its end where there is room to spare. A narrow row leaves them to the line on its picture and to the place itself.
struct ItemText: View {
    let row: LiveDocument.Row
    let room: Room
    /// Its picture already says the rating.
    let isPictured: Bool
    var votes = Votes.hidden
    enum Votes { case hidden, under, beside }
    @Environment(\.theme) private var theme

    var body: some View {
        let isWide = votes == .beside
        let layout = isWide ? AnyLayout(HStackLayout(alignment: .center, spacing: 28)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
        layout {
            words.frame(maxWidth: .infinity, alignment: .leading)
            if let item = row.item.flatMap({ room.items[$0] }) {
                if item.type == "task" { DoneButton(item: item, room: room).padding(.top, isWide ? 0 : 4) } else if votes != .hidden { ItemVote(item: item, room: room).frame(width: isWide ? 300 : nil).padding(.top, isWide ? 0 : 7) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .feedback("ItemText", data: row.name)
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            RowName(row: row)
            if let facts { facts.fixedSize(horizontal: false, vertical: true) }
            if let plan = row.plans?.first { Text(plan.text + (plan.confirmed ? ", booked" : "")).foregroundStyle(plan.confirmed ? theme.accent : theme.dim) }
            ForEach(row.warnings, id: \.self) { Text($0).foregroundStyle(theme.warn) }
            if !row.note.isEmpty { InlineText(items: row.note, room: room, font: .subheadline).fixedSize(horizontal: false, vertical: true) } else if let summary = row.summary {
                Text(summary).foregroundStyle(theme.muted).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
        }
        .font(.subheadline).foregroundStyle(theme.dim)
    }
    private var facts: Text? {
        guard let lead = row.lead else { return nil }
        var parts: [Text] = []
        if let price = lead.price { parts.append(Text(price).fontWeight(.semibold).foregroundStyle(theme.ink)) }
        if let moved = row.moved { parts.append(Text(moved.text.replacing(" ", with: "\u{a0}")).foregroundStyle(moved.up ? theme.warn : theme.accent)) }
        if !isPictured, let rating = lead.rating {
            parts.append(Text("\(Text("★").foregroundStyle(theme.accent)) \(rating)\(Text(lead.reviews.map { " (\($0))" } ?? "").foregroundStyle(theme.muted))"))
        }
        if let facts = Text.facts(lead.facts) { parts.append(facts) }
        guard let first = parts.first else { return nil }
        return parts.dropFirst().reduce(first) { Text("\($0)\u{a0}· \($1)") }
    }
}

/// Everyone's vote at the width there is, answered with a tick under the finger.
struct ItemVote: View {
    let item: ListItem
    let room: Room
    /// What it stands on, when that isn't the page.
    var behind: Color?
    @State private var width: CGFloat = 0
    @Environment(\.theme) private var theme
    var body: some View {
        // The first stop, not its tap area, lines up with the text above.
        let isCompact = width < 270, side = min(width, 330)
        VoteScale(item: item, room: room, behind: behind ?? theme.surface, isCompact: isCompact)
            .padding(.horizontal, isCompact ? -side / 10 + 11 : 0).frame(maxWidth: 330)
            .padding(.leading, isCompact ? 0 : -side / 10 + 11)
            // Exactly the width on offer: one that grew with what is inside would never settle.
            .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self) { $0.size.width.rounded() } action: { width = $0 }
            .sensoryFeedback(.selection, trigger: item.votes[room.user])
    }
}

struct DoneButton: View {
    let item: ListItem
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        let isDone = item.done == true
        Button { room.setDone(item, !isDone) } label: {
            HStack(spacing: 9) {
                Image(systemName: isDone ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(isDone ? theme.accent : theme.muted).contentTransition(.symbolEffect(.replace))
                Text(isDone ? "Done" : "Mark as done").font(.subheadline)
            }
            .frame(minHeight: 40).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .animation(Motion.quick, value: isDone)
        .sensoryFeedback(.success, trigger: item.done) { $1 == true }
    }
}

/// Cards to swipe through. They share the whole width while they fit, and on a phone two of them show and a bit of the next.
struct StripBlock: View {
    let groups: [LiveDocument.Group]
    let room: Room
    @Environment(\.paneWidth) private var pane

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
                if let title = group.title { GroupTitle(title: title).padding(.top, index == 0 ? 0 : 14).padding(.bottom, 7).modifier(PagePadding()) }
                let hasPicture = group.rows.contains { $0.photos?.isEmpty == false }
                let showsPick = ItemCard.showsPicks(group.rows.compactMap(\.item), in: room)
                if group.rows.count == 1, let photos = group.rows[0].photos, photos.count > 1 { FeatureView(row: group.rows[0], photos: photos, room: room) } else { ItemTrack(rows: group.rows, height: !hasPicture ? 200 : pane >= 500 ? 300 : 236) { ItemCard(row: $0, room: room, showsPick: showsPick) } }
            }
        }
        .feedback("Strip", data: groups.map(\.rows.count))
    }
}

/// One place on its own: its photos, and beside or under them everything people decide by.
private struct FeatureView: View {
    let row: LiveDocument.Row
    let photos: [String]
    let room: Room
    @Environment(\.paneWidth) private var pane
    var body: some View {
        let isWide = pane >= 700, share = isWide ? pane * 0.56 : pane
        let layout = isWide ? AnyLayout(HStackLayout(alignment: .top, spacing: 20)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
        layout {
            PhotosBlock(photos: photos.map { .init(src: $0) }, room: room).environment(\.paneWidth, share).frame(width: share)
            ItemText(row: row, room: room, isPictured: false, votes: .under).modifier(PagePadding())
        }
        .contextMenu { if let item = row.item.flatMap({ room.items[$0] }) { ItemActions(row: row, item: item, room: room) } }
        .feedback("Feature", data: row.name)
    }
}

/// Cards that scroll sideways and settle one at a time. The first stands under the text, and they pass through to both edges.
struct ItemTrack<Card: View>: View {
    let rows: [LiveDocument.Row]
    let height: CGFloat
    /// The card in front, where something follows it.
    var active: Binding<String?>?
    @ViewBuilder let card: (_ row: LiveDocument.Row) -> Card
    @Environment(\.paneWidth) private var pane
    @Environment(\.theme) private var theme
    @Environment(\.focusedItem) private var focused
    @Environment(\.bleed) private var bleed
    @State private var position: String?

    var body: some View {
        let count = CGFloat(max(1, rows.count)), width = min(620, max((pane - 2 * (count - 1)) / count, min(236, max(158, pane * 0.435))))
        ScrollView(.horizontal) {
            HStack(spacing: 2) {
                ForEach(rows) { row in
                    card(row).frame(width: width, height: height).modifier(Marked(isOn: row.item != nil && row.item == focused)).id(row.id)
                }
            }
            .scrollTargetLayout()
        }
        .contentMargins(.horizontal, bleed, for: .scrollContent)
        .scrollTargetBehavior(.viewAligned)
        .scrollPosition(id: active ?? $position, anchor: .leading)
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        // Ends with the pane. It would otherwise run on beneath Duo's side bar.
        .clipped().padding(.horizontal, -bleed)
        .onChange(of: focused, initial: true) { if let row = rows.first(where: { $0.item != nil && $0.item == focused }) { position = row.id } }
    }
}

/// Places one under the other. A long block can be searched and sorted.
struct RowsBlock: View {
    let items: LiveDocument.Items
    let source: ItemsBlock.Source
    let room: Room
    let isArticle: Bool
    @State private var search = ""
    @State private var isMine = false
    @State private var order = "listed"
    @State private var showsAll = false
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var pane
    private static let long = 9, first = 6

    private var isFiltered: Bool { !search.trimmingCharacters(in: .whitespaces).isEmpty || isMine || order != "listed" }
    private var shown: [LiveDocument.Group] {
        let all = items.rows
        guard isFiltered else {
            guard !showsAll, !isArticle, all.count > Self.long else { return items.groups }
            var left = Self.first
            return items.groups.compactMap { group in
                var group = group
                group.rows = Array(group.rows.prefix(left))
                left -= group.rows.count
                return group.rows.isEmpty ? nil : group
            }
        }
        let byID = Dictionary(all.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return room.script.arrange(source.text, part: source.part, search: search, mine: isMine, order: order).map {
            LiveDocument.Group(title: $0.title, short: "", isToday: false, rows: $0.rows.compactMap { byID[$0] })
        }
    }

    var body: some View {
        let shown = shown, all = items.rows.count, isPair = pane >= 860
        // Something still filtered by them keeps them, even when it got short.
        let hasTools = all > Self.long || isFiltered
        // Without a single picture, a column of empty ones would only take room from the words.
        let hasPictures = items.rows.contains { $0.photos?.isEmpty == false }
        VStack(alignment: .leading, spacing: 0) {
            if hasTools { tools(all) }
            ForEach(Array(shown.enumerated()), id: \.offset) { index, group in
                if let title = group.title { GroupTitle(title: title).padding(.top, index == 0 && !hasTools ? 0 : 14).padding(.bottom, 7).modifier(PagePadding()) }
                ForEach(Array(stride(from: 0, to: group.rows.count, by: isPair ? 2 : 1)), id: \.self) { start in
                    // Pictures already tell rows apart. Words alone need a line.
                    if start > 0 { if hasPictures { Color.clear.frame(height: 2) } else { Hairline() } }
                    // In a wide pane rows go two across.
                    HStack(alignment: .top, spacing: 2) {
                        let line = group.rows[start..<min(group.rows.count, start + (isPair ? 2 : 1))]
                        ForEach(line) { row in
                            ItemRowView(row: row, room: room, width: pane / (isPair ? 2 : 1), hasPicture: hasPictures).frame(maxWidth: .infinity)
                        }
                        if isPair, line.count == 1 { Color.clear.frame(maxWidth: .infinity, maxHeight: 0) }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
            if shown.isEmpty { Text("Nothing matches.").foregroundStyle(theme.muted).padding(.vertical, 18).modifier(PagePadding()) }
            if !isFiltered, shown.reduce(0, { $0 + $1.rows.count }) < all {
                Button { withAnimation(Motion.settle) { showsAll = true } } label: { Text("Show all \(all)").fontWeight(.semibold).font(.subheadline).foregroundStyle(theme.accent).frame(maxWidth: .infinity, minHeight: 48, alignment: .leading).modifier(PagePadding()).contentShape(.rect) }
                    .buttonStyle(.pressable)
            }
        }
        .animation(Motion.settle, value: shown.flatMap { $0.rows.map(\.id) })
        .feedback("Rows", data: (rows: all, order: order, search: search))
    }
    private func tools(_ all: Int) -> some View {
        HStack(spacing: 18) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(theme.muted).accessibilityHidden(true)
                TextField("Search \(all)", text: $search).submitLabel(.done).autocorrectionDisabled()
            }
            Button("Needs my vote") { isMine.toggle() }.foregroundStyle(isMine ? theme.accent : theme.dim).fontWeight(isMine ? .semibold : .regular).buttonStyle(.pressable).fixedSize()
                .accessibilityAddTraits(isMine ? .isSelected : [])
            Menu("Order", systemImage: "arrow.up.arrow.down") {
                Picker("Order", selection: $order) { ForEach(room.orders) { Text($0.label).tag($0.id) } }
            }
            .labelStyle(.iconOnly).foregroundStyle(order == "listed" ? theme.dim : theme.accent)
        }
        .font(.subheadline).frame(minHeight: 48).modifier(PagePadding())
        .feedback("RowTools", data: order)
    }
}

/// One place in a line: its picture, then everything people compare.
struct ItemRowView: View {
    let row: LiveDocument.Row
    let room: Room
    let width: CGFloat
    /// Whether the rows around it have pictures, so the words line up.
    var hasPicture = true
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.focusedItem) private var focused

    var body: some View {
        let picture: CGFloat = width >= 500 ? 208 : 128, words = width - picture
        HStack(alignment: .top, spacing: 0) {
            if hasPicture { ItemCover(row: row, room: room).frame(width: picture).frame(minHeight: 98) }
            ItemText(row: row, room: room, isPictured: hasPicture, votes: words >= 640 ? .beside : words >= 400 ? .under : .hidden)
                .padding(.vertical, 9).padding(.leading, hasPicture ? 13 : min(margin, 24)).padding(.trailing, 14)
        }
        .background(row.item != nil && row.item == focused ? theme.accentSoft.opacity(0.6) : .clear, ignoresSafeAreaEdges: [])
        .id(row.item.map { "item:\($0)" } ?? row.id)
        .feedback(self)
    }
}

/// Outlines the card a link or a pin points at.
struct Marked: ViewModifier {
    let isOn: Bool
    @Environment(\.theme) private var theme
    func body(content: Content) -> some View {
        content.overlay { if isOn { Rectangle().strokeBorder(theme.accent, lineWidth: 3).allowsHitTesting(false).transition(.opacity) } }.animation(Motion.quick, value: isOn)
    }
}
