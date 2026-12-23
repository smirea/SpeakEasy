import Core
import Feedback
import SwiftUI

/// An item's cover, or the drawing of its type, filling whatever holds it. Tapping it shows everything about the item.
struct ItemCover: View {
    let row: LiveDocument.Row
    let room: Room
    /// The longest side it is drawn at.
    var points: CGFloat = 320
    /// The number of its pin, in the pin's color.
    var pin: (number: Int, color: Color, ink: Color)?
    @Environment(\.openURL) private var openURL

    var body: some View {
        Button { if let item = row.item { openURL(AppLink.item(item).url) } } label: {
            Picture(photo: row.item.flatMap { room.items[$0]?.photo }, symbol: row.symbol ?? "mappin.and.ellipse", room: room, points: points)
                .overlay(alignment: .topLeading) {
                    if let pin {
                        Text("\(pin.number)").font(.footnote.weight(.bold)).monospacedDigit().foregroundStyle(pin.ink)
                            .frame(minWidth: 24, minHeight: 24).background(pin.color)
                    }
                }
                .contentShape(.rect)
        }
        .buttonStyle(.pressable).disabled(row.item == nil)
        .accessibilityLabel(row.name)
        .feedback("ItemCover", data: row.name)
    }
}

/// A picture of an item or a page, cropped to fill, or a drawing where there is none.
struct Picture: View {
    let photo: String?
    let symbol: String
    let room: Room
    var points: CGFloat = 320
    @Environment(\.theme) private var theme
    var body: some View {
        Color.clear
            .overlay {
                if let photo { RemoteImage(path: room.photoPath(photo), room: room, points: points) { failed in drawing.opacity(failed ? 1 : 0).background(theme.soft) }.scaledToFill() } else { drawing }
            }
            .background(theme.soft)
            .clipped()
    }
    private var drawing: some View {
        Image(systemName: symbol).font(.title2).foregroundStyle(theme.muted).frame(maxWidth: .infinity, maxHeight: .infinity).accessibilityHidden(true)
    }
}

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

/// What a card or row says about a place: its name, the facts people compare first, why it is here, and everyone's vote.
struct ItemText: View {
    let row: LiveDocument.Row
    let room: Room
    /// Cards beside each other share a height, so a long reason ends early.
    var isShort = false
    /// How far it is from the person looking.
    var away: String?
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            RowName(row: row)
            if let facts { facts.font(.subheadline).foregroundStyle(theme.dim).fixedSize(horizontal: false, vertical: true) }
            if let plan = row.plan {
                Text(plan.text + (plan.confirmed ? ", confirmed" : "")).font(.subheadline).foregroundStyle(plan.confirmed ? theme.accent : theme.dim)
            }
            ForEach(row.warnings, id: \.self) { Text($0).font(.subheadline).foregroundStyle(theme.warn) }
            if !row.note.isEmpty { InlineText(items: row.note, room: room, font: .subheadline).lineLimit(isShort ? 4 : nil).fixedSize(horizontal: false, vertical: true).padding(.top, 2) }
            if let item = row.item.flatMap({ room.items[$0] }) {
                if item.type == "task" { DoneButton(item: item, room: room) } else {
                    ItemVote(item: item, room: room).padding(.top, 8)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .feedback("ItemText", data: row.name)
    }
    private var facts: Text? {
        guard let lead = row.lead else { return nil }
        var parts: [Text] = []
        if let price = lead.price { parts.append(Text(price).fontWeight(.semibold).foregroundStyle(theme.ink)) }
        if let rating = lead.rating {
            parts.append(Text("\(Text("★").foregroundStyle(theme.accent)) \(rating)\(Text(lead.reviews.map { " (\($0))" } ?? "").foregroundStyle(theme.muted))"))
        }
        parts += lead.facts.map { Text($0) }
        if let away { parts.append(Text("\(away) away")) }
        guard var line = parts.first else { return nil }
        for part in parts.dropFirst() { line = Text("\(line) · \(part)") }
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

/// Places side by side, the picture first. The strip scrolls through to both edges.
struct StripBlock: View {
    let groups: [LiveDocument.Group]
    let room: Room
    @Environment(\.pageMargin) private var margin
    @Environment(\.focusedItem) private var focused

    var body: some View {
        // One or two have room to show larger.
        let isFew = groups.reduce(0) { $0 + $1.rows.count } < 3
        VStack(alignment: .leading, spacing: 22) {
            ForEach(Array(groups.enumerated()), id: \.offset) { _, group in
                VStack(alignment: .leading, spacing: 10) {
                    if let title = group.title { GroupTitle(title: title).modifier(PagePadding()) }
                    ItemTrack(rows: group.rows, share: isFew ? 0.82 : 0.72, most: isFew ? 340 : 280) { row, inset in
                        VStack(alignment: .leading, spacing: 0) {
                            ItemCover(row: row, room: room, points: 380).frame(height: isFew ? 200 : 172)
                            ItemText(row: row, room: room, isShort: true).padding(.leading, inset).padding(.trailing, 16).padding(.top, 12)
                        }
                    }
                }
            }
        }
        .feedback("Strip", data: groups.map(\.rows.count))
    }
}

/// Cards that scroll sideways and settle one at a time. The first one's words start where the text around it does.
struct ItemTrack<Card: View>: View {
    let rows: [LiveDocument.Row]
    /// How much of the width a card takes, and the most it can.
    let share: Double
    let most: CGFloat
    /// The card in front, where something follows it.
    var active: Binding<String?>?
    @ViewBuilder let card: (_ row: LiveDocument.Row, _ inset: CGFloat) -> Card
    @Environment(\.pageMargin) private var margin
    @Environment(\.theme) private var theme
    @Environment(\.focusedItem) private var focused
    @State private var position: String?

    var body: some View {
        // Pictures touch the edge of a phone. Where the text has a wide margin, the first card lines up with it instead.
        let isPhone = margin < 40
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 2) {
                ForEach(rows) { row in
                    card(row, isPhone && row.id == rows.first?.id ? margin : 14)
                        .containerRelativeFrame(.horizontal, alignment: .leading) { width, _ in min(most, width * share) }
                        .frame(maxHeight: .infinity, alignment: .top)
                        .overlay(alignment: .trailing) { if row.id != rows.last?.id { Rectangle().fill(theme.line).frame(width: 1).offset(x: 1.5) } }
                        .background(row.item != nil && row.item == focused ? theme.accentSoft : .clear)
                        .id(row.id)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .scrollTargetLayout()
        }
        .contentMargins(.horizontal, isPhone ? 0 : margin, for: .scrollContent)
        .scrollTargetBehavior(.viewAligned)
        .scrollPosition(id: active ?? $position, anchor: isPhone ? .leading : nil)
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        // Ends with the pane. It would otherwise run on beneath Duo's side bar.
        .clipped()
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
    @Environment(\.pageMargin) private var margin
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
        let shown = shown, all = items.rows.count
        VStack(alignment: .leading, spacing: 0) {
            if all > Self.long { tools(all) }
            ForEach(Array(shown.enumerated()), id: \.offset) { index, group in
                if let title = group.title { GroupTitle(title: title).modifier(PagePadding()).padding(.top, index == 0 ? 0 : 24).padding(.bottom, 10) }
                ForEach(group.rows) { row in
                    ItemRowView(row: row, room: room)
                        .overlay(alignment: .bottom) { if row.id != group.rows.last?.id { Hairline().padding(.leading, margin < 40 ? 0 : margin) } }
                }
            }
            if shown.isEmpty { Text("Nothing matches.").foregroundStyle(theme.muted).padding(.vertical, 18).modifier(PagePadding()) }
            if !isFiltered, shown.reduce(0, { $0 + $1.rows.count }) < all {
                Button { withAnimation(Motion.settle) { showsAll = true } } label: { Text("Show all \(all)").fontWeight(.semibold).foregroundStyle(theme.accent).frame(maxWidth: .infinity, minHeight: 48).contentShape(.rect) }
                    .buttonStyle(.pressable).overlay(alignment: .top) { Hairline() }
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
        .overlay(alignment: .top) { Hairline() }.overlay(alignment: .bottom) { Hairline() }
        .feedback("RowTools", data: order)
    }
}

/// One place across the width: its picture against the edge, then everything people compare.
struct ItemRowView: View {
    let row: LiveDocument.Row
    let room: Room
    var pin: (number: Int, color: Color, ink: Color)?
    var away: String?
    var isActive = false
    /// Whether it stands in a column of its own, where the page's margin doesn't count.
    var isInset = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.focusedItem) private var focused

    var body: some View {
        let isPhone = margin < 40 || isInset
        HStack(alignment: .top, spacing: 14) {
            ItemCover(row: row, room: room, points: 260, pin: pin).frame(width: isPhone ? 108 : 150)
            ItemText(row: row, room: room, away: away).padding(.vertical, 12).padding(.trailing, isPhone ? 16 : 0)
        }
        .frame(minHeight: 116)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, isPhone ? 0 : margin)
        .background(isActive || row.item != nil && row.item == focused ? theme.accentSoft.opacity(0.6) : .clear)
        .animation(Motion.quick, value: isActive)
        .id(row.item.map { "item:\($0)" } ?? row.id)
        .feedback(self)
    }
}
