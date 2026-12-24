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
            Button { openURL(url) } label: { name.contentShape(.rect) }.buttonStyle(.pressable)
        } else { name.foregroundStyle(row.gone ? theme.muted : theme.ink) }
    }
    private var name: some View { Text(row.name).font(font).multilineTextAlignment(.leading) }
}

/// What a card or row says beside its picture: the facts people compare first, why it is here, and everyone's vote.
struct ItemText: View {
    let row: LiveDocument.Row
    let room: Room
    /// What its picture already says.
    var over = ItemCover.Words.none
    /// Cards beside each other share a height, so a long reason ends early.
    var isShort = false
    /// With room to spare, everyone's votes stand beside the words instead of under them.
    var isWide = false
    /// How far it is from the person looking.
    var away: String?
    @Environment(\.theme) private var theme

    var body: some View {
        let layout = isWide ? AnyLayout(HStackLayout(alignment: .center, spacing: 28)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
        layout {
            words.frame(maxWidth: .infinity, alignment: .leading)
            // The votes of cards beside each other stand in one line.
            if !isWide { Spacer(minLength: 0) }
            if let item = row.item.flatMap({ room.items[$0] }) {
                Group { if item.type == "task" { DoneButton(item: item, room: room) } else { ItemVote(item: item, room: room) } }
                    .frame(maxWidth: isWide ? 300 : nil).padding(.top, isWide ? 0 : 12)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .feedback("ItemText", data: row.name)
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            if over != .all { RowName(row: row) }
            if let facts { facts.fixedSize(horizontal: false, vertical: true) }
            if let plan = row.plan { Text(plan.text + (plan.confirmed ? ", confirmed" : "")).foregroundStyle(plan.confirmed ? theme.accent : theme.dim) }
            ForEach(row.warnings, id: \.self) { Text($0).foregroundStyle(theme.warn) }
            if !row.note.isEmpty { InlineText(items: row.note, room: room, font: .subheadline).lineLimit(isShort ? 4 : nil).fixedSize(horizontal: false, vertical: true) } else if let summary = row.summary {
                Text(summary).foregroundStyle(theme.muted).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
        }
        .font(.subheadline).foregroundStyle(theme.dim)
    }
    private var facts: Text? {
        guard let lead = row.lead else { return nil }
        var parts: [Text] = []
        if over != .all, let price = lead.price { parts.append(Text(price).fontWeight(.semibold).foregroundStyle(theme.ink)) }
        if over == .none, let rating = lead.rating {
            parts.append(Text("\(Text("★").foregroundStyle(theme.accent)) \(rating)\(Text(lead.reviews.map { " (\($0))" } ?? "").foregroundStyle(theme.muted))"))
        }
        // Each fact stays in one piece where it can.
        parts += lead.facts.map { Text($0.count < 22 ? $0.replacing(" ", with: "\u{a0}") : $0) }
        if let away { parts.append(Text("\(away.replacing(" ", with: "\u{a0}"))\u{a0}away")) }
        guard var line = parts.first else { return nil }
        for part in parts.dropFirst() { line = Text("\(line)\u{a0}· \(part)") }
        return line
    }
}

/// Everyone's vote at the width there is, answered with a tick under the finger.
struct ItemVote: View {
    let item: ListItem
    let room: Room
    @State private var width: CGFloat = 0
    @Environment(\.theme) private var theme
    var body: some View {
        // The first stop, not its tap area, lines up with the text above.
        let isCompact = width < 270, side = min(width, 330)
        VoteScale(item: item, room: room, behind: theme.surface, isCompact: isCompact)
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

/// Pictures to swipe through. Cards share the whole width while they fit, and one alone takes all of it.
struct StripBlock: View {
    let groups: [LiveDocument.Group]
    let room: Room
    @Environment(\.paneWidth) private var pane
    @Environment(\.pageMargin) private var margin

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
                if let title = group.title { GroupTitle(title: title).padding(.top, index == 0 ? 0 : 20).padding(.bottom, 10).modifier(PagePadding()) }
                if group.rows.count == 1 { single(group.rows[0]) } else { several(group.rows) }
            }
        }
        .feedback("Strip", data: groups.map(\.rows.count))
    }
    private func several(_ rows: [LiveDocument.Row]) -> some View {
        let share = pane / CGFloat(max(1, rows.count)), width = min(760, max(share, min(286, pane * 0.76))), hasPicture = rows.contains { $0.photos?.isEmpty == false }
        return ItemTrack(rows: rows, width: width) { row, inset in
            VStack(alignment: .leading, spacing: 0) {
                ItemCover(row: row, room: room, points: width, inset: inset).frame(height: hasPicture ? min(290, max(200, pane * 0.24)) : 124)
                ItemText(row: row, room: room, over: .all, isShort: true).padding(.leading, inset).padding(.trailing, 14).padding(.top, 11).padding(.bottom, 8)
            }
        }
    }
    @ViewBuilder private func single(_ row: LiveDocument.Row) -> some View {
        let hasPicture = row.photos?.isEmpty == false, inset = min(margin, 24)
        Group {
            if pane >= 620 {
                HStack(spacing: 0) {
                    ItemCover(row: row, room: room, points: 640, pages: true).frame(width: min(720, pane * 0.54)).frame(minHeight: hasPicture ? min(320, max(220, pane * 0.28)) : 132)
                    ItemText(row: row, room: room, over: .all).padding(.horizontal, 20).padding(.vertical, 16)
                }
                .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    ItemCover(row: row, room: room, points: 480, inset: inset, pages: true).frame(height: hasPicture ? min(320, pane * 0.62) : 116)
                    ItemText(row: row, room: room, over: .all).padding(.horizontal, inset).padding(.top, 12).padding(.bottom, 8)
                }
            }
        }
        .overlay(alignment: .top) { Hairline() }.overlay(alignment: .bottom) { Hairline() }
    }
}

/// Cards that scroll sideways and settle one at a time, from edge to edge. The first one's words start where the text around it does.
struct ItemTrack<Card: View>: View {
    let rows: [LiveDocument.Row]
    let width: CGFloat
    /// The card in front, where something follows it.
    var active: Binding<String?>?
    @ViewBuilder let card: (_ row: LiveDocument.Row, _ inset: CGFloat) -> Card
    @Environment(\.pageMargin) private var margin
    @Environment(\.theme) private var theme
    @Environment(\.focusedItem) private var focused
    @State private var position: String?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 0) {
                ForEach(rows) { row in
                    card(row, row.id == rows.first?.id ? min(margin, 24) : 14)
                        .frame(maxHeight: .infinity, alignment: .top)
                        .background(row.item != nil && row.item == focused ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
                        .padding(.trailing, row.id == rows.last?.id ? 0 : 1)
                        .frame(width: width, alignment: .leading)
                        .overlay(alignment: .trailing) { if row.id != rows.last?.id { Rectangle().fill(theme.line).frame(width: 1) } }
                        .id(row.id)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned)
        .scrollPosition(id: active ?? $position, anchor: .leading)
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        // Ends with the pane. It would otherwise run on beneath Duo's side bar.
        .clipped()
        .overlay(alignment: .top) { Hairline() }.overlay(alignment: .bottom) { Hairline() }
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
        // Without a single picture, a column of empty ones would only take room from the words.
        let hasPictures = items.rows.contains { $0.photos?.isEmpty == false }
        VStack(alignment: .leading, spacing: 0) {
            if all > Self.long { tools(all) }
            ForEach(Array(shown.enumerated()), id: \.offset) { index, group in
                if let title = group.title { GroupTitle(title: title).padding(.top, index == 0 && all <= Self.long ? 0 : 18).padding(.bottom, 10).modifier(PagePadding()) }
                Hairline()
                ForEach(Array(stride(from: 0, to: group.rows.count, by: isPair ? 2 : 1)), id: \.self) { start in
                    // In a wide pane rows go two across, and the last one alone takes both halves.
                    HStack(alignment: .top, spacing: 0) {
                        let line = group.rows[start..<min(group.rows.count, start + (isPair ? 2 : 1))]
                        ForEach(Array(line.enumerated()), id: \.element.id) { place, row in
                            if place > 0 { Rectangle().fill(theme.line).frame(width: 1) }
                            ItemRowView(row: row, room: room, width: pane / CGFloat(line.count), hasPicture: hasPictures).frame(maxWidth: .infinity)
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    Hairline()
                }
            }
            if shown.isEmpty { Text("Nothing matches.").foregroundStyle(theme.muted).padding(.vertical, 18).modifier(PagePadding()) }
            if !isFiltered, shown.reduce(0, { $0 + $1.rows.count }) < all {
                Button { withAnimation(Motion.settle) { showsAll = true } } label: { Text("Show all \(all)").fontWeight(.semibold).foregroundStyle(theme.accent).frame(maxWidth: .infinity, minHeight: 48).contentShape(.rect) }
                    .buttonStyle(.pressable).overlay(alignment: .bottom) { Hairline() }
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
        .overlay(alignment: .top) { Hairline() }
        .feedback("RowTools", data: order)
    }
}

/// One place in a line: its picture against the edge, then everything people compare.
struct ItemRowView: View {
    let row: LiveDocument.Row
    let room: Room
    let width: CGFloat
    /// Whether the rows around it have pictures, so the words line up.
    var hasPicture = true
    var pin: (number: Int, color: Color, ink: Color)?
    var away: String?
    var isShort = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.focusedItem) private var focused

    var body: some View {
        let isRoomy = width >= 560
        let picture: CGFloat = row.isSlim ? (isRoomy ? 72 : 56) : isRoomy ? 176 : 132
        HStack(alignment: .top, spacing: 0) {
            if hasPicture { ItemCover(row: row, room: room, words: .rating, points: 260, pin: pin).frame(width: picture).frame(minHeight: row.isSlim ? 92 : 128) }
            ItemText(row: row, room: room, over: hasPicture ? .rating : .none, isShort: isShort, isWide: width - picture >= 600, away: away)
                .padding(.vertical, 11).padding(.leading, hasPicture ? 14 : min(margin, 24)).padding(.trailing, 14)
        }
        .background(row.item != nil && row.item == focused ? theme.accentSoft.opacity(0.6) : .clear, ignoresSafeAreaEdges: [])
        .id(row.item.map { "item:\($0)" } ?? row.id)
        .feedback(self)
    }
}
