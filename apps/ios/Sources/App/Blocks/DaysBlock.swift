import Core
import Feedback
import SwiftUI

/// Days in order: when and where. With a map, one day at a time with its own map. In a wide
/// pane the days stand beside each other like in a calendar.
struct DaysBlock: View {
    let items: LiveDocument.Items
    let room: Room
    @State private var chosen: Int?
    /// The item whose pin was tapped.
    @State private var active: String?
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.paneWidth) private var width
    @Environment(\.isInViewport) private var isInViewport
    @Environment(\.openURL) private var openURL

    private var hasMap: Bool { items.map && !room.isOffline && items.rows.contains { $0.pin != nil } }

    var body: some View {
        let isSingle = hasMap && items.groups.count > 1
        // During the trip it opens on today.
        let current = min(chosen ?? items.groups.firstIndex(where: \.isToday) ?? 0, max(0, items.groups.count - 1))
        let shown = isSingle ? [items.groups[current]] : items.groups
        VStack(alignment: .leading, spacing: 0) {
            if items.groups.isEmpty { Text("Nothing is planned yet.").foregroundStyle(theme.muted).modifier(PagePadding()) }
            if isSingle { GroupTabs(titles: items.groups.map(\.short), chosen: Binding { current } set: { chosen = $0; active = nil }) }
            if hasMap, width >= 700 {
                let height = min(560, max(420, width * 0.42))
                HStack(alignment: .top, spacing: 2) {
                    ScrollView { days(shown, isSingle: isSingle, margin: min(margin, 16)) }.frame(width: min(480, max(350, width * 0.4)))
                    map(shown)
                }
                .frame(height: height)
            } else if !hasMap, width >= 700, shown.count > 1 { calendar(shown) } else {
                if hasMap { map(shown).frame(height: min(360, max(240, width * 0.6))) }
                days(shown, isSingle: isSingle, margin: min(margin, 24))
            }
        }
        .swipeActionsContainer()
        .feedback("Days", data: items.groups.map(\.short))
    }

    private func map(_ shown: [LiveDocument.Group]) -> some View {
        let rows = shown.flatMap(\.rows)
        // A day that goes nowhere shows the whole trip instead of an empty map.
        let pins = DaysBlock.pins(rows.contains { $0.pin != nil } ? rows : items.rows, theme)
        return Group {
            if isInViewport { PinMap(pins: pins, active: $active, card: DaysBlock.card(rows + items.rows, room, theme)) } else { theme.soft }
        }
        .clipped()
    }
    static func pins(_ rows: [LiveDocument.Row], _ theme: Theme) -> [PinMap.Pin] {
        var seen: Set<String> = []
        return rows.compactMap { row in
            guard let item = row.item, let point = row.point, let label = row.pin, seen.insert(item).inserted else { return nil }
            return .init(id: item, point: point, name: row.name, label: label, rating: row.lead?.rating, color: theme.accent, ink: theme.accentInk, isProposed: row.proposed != nil)
        }
    }
    /// What a selected pin shows on the map.
    static func card(_ rows: [LiveDocument.Row], _ room: Room, _ theme: Theme) -> (String) -> ItemCard? {
        { id in rows.first { $0.item == id && $0.pin != nil }.map { row in ItemCard(row: row, room: room, pin: row.pin.map { ($0, theme.accent, theme.accentInk) }) } }
    }

    private func calendar(_ shown: [LiveDocument.Group]) -> some View {
        let across = min(shown.count, max(2, Int(width / 350)))
        return VStack(spacing: 0) {
            ForEach(Array(stride(from: 0, to: shown.count, by: across)), id: \.self) { start in
                HStack(alignment: .top, spacing: 0) {
                    // The last ones share the whole width.
                    ForEach(start..<min(shown.count, start + across), id: \.self) { index in
                        if index > start { Rectangle().fill(theme.line).frame(width: 1).frame(maxHeight: .infinity) }
                        days([shown[index]], isSingle: false, margin: 16).padding(.vertical, 9).frame(maxWidth: .infinity, alignment: .top)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .overlay(alignment: .top) { if start > 0 { Hairline() } }
            }
        }
    }
    private func days(_ shown: [LiveDocument.Group], isSingle: Bool, margin: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(shown.enumerated()), id: \.offset) { index, group in
                if index > 0 { Hairline().padding(.top, 6) }
                // The tab already says which day it is.
                if let title = group.title, !(isSingle && title == group.short) {
                    GroupTitle(title: title)
                        .padding(.horizontal, margin).padding(.top, index > 0 || isSingle ? 9 : 0).padding(.bottom, group.rows.isEmpty ? 2 : 6)
                } else if isSingle, !group.rows.isEmpty { Color.clear.frame(height: 6) }
                ForEach(group.rows) { row in
                    if let change = row.settled {
                        ProposedStop(row: row, change: change, room: room, leading: margin, trailing: margin, showsPin: hasMap, isActive: active != nil && active == row.item) { openURL(AppLink.item(change.item).url) }
                    } else { DayStop(row: row, room: room, margin: margin, showsPin: hasMap, isActive: active != nil && active == row.item) }
                    ForEach(row.moves) { ChangeLine(change: $0, room: room, isSwiped: true).padding(.horizontal, margin).swipes($0, room: room) }
                    if row.id != group.rows.last?.id { Color.clear.frame(height: 2) }
                }
            }
        }
    }
}

/// One stop of a day: when, what, and its picture.
struct DayStop: View {
    let row: LiveDocument.Row
    let room: Room
    let margin: CGFloat
    var trailingMargin: CGFloat? = nil
    /// Its number, where a map beside it has its pin.
    var showsPin = false
    /// Its pin was tapped.
    var isActive = false
    /// It carries on from before, which matters less than what is new.
    var isQuiet = false
    /// What to do about its warnings. Without it they are written out.
    var allow: (() -> Void)?
    /// What tapping its words does. Without it, its name opens it.
    var open: (() -> Void)?
    @Environment(\.theme) private var theme

    var body: some View {
        let hasPicture = row.photos?.isEmpty == false
        let isLeaving = !row.moves.isEmpty
        HStack(alignment: .center, spacing: 0) {
            if let open { Button(action: open) { words(hasPicture).contentShape(.rect) }.buttonStyle(.pressable) } else { words(hasPicture) }
            if let allow, !row.warnings.isEmpty { WarningSign(warnings: row.warnings, allow: allow) }
            if hasPicture {
                // What carries on needs no votes or price, only to be told at a glance.
                Group {
                    if isQuiet { Picture(photo: row.photos?.first, symbol: "photo", room: room, points: 200).frame(width: 112).frame(maxHeight: .infinity).opacity(0.75) }
                    else { ItemCover(row: row, room: room, points: 200, showsGroup: false).frame(width: 112).frame(maxHeight: .infinity) }
                }
                .saturation(isLeaving ? 0.4 : 1)
                .overlay(alignment: .topTrailing) {
                    if showsPin, let pin = row.pin { PinBadge(pin: pin).padding(6) }
                }
            } else if showsPin, let pin = row.pin {
                PinBadge(pin: pin).padding(.trailing, trailingMargin ?? margin)
            }
        }
        .frame(minHeight: hasPicture && !isQuiet ? 62 : open != nil || row.item != nil ? 44 : 34)
        .fixedSize(horizontal: false, vertical: true)
        .opacity(isLeaving ? 0.62 : 1)
        .padding(.leading, margin)
        .background(isActive ? theme.soft : .clear, ignoresSafeAreaEdges: [])
        .animation(Motion.quick, value: isActive)
        .feedback("DayStop", data: row.name)
    }
    private func words(_ hasPicture: Bool) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                // Nothing stands in for a missing picture here. Its type goes before the name instead.
                if let symbol = row.symbol, !hasPicture, !isQuiet { Image(systemName: symbol).font(.subheadline).foregroundStyle(theme.muted).accessibilityHidden(true) }
                if isQuiet {
                    Text("\(row.at.map { "\($0) " } ?? "")\(row.label.map { "\($0) · " } ?? "")\(row.name)").monospacedDigit().font(.subheadline).foregroundStyle(theme.muted)
                } else if open != nil {
                    Text(row.name).font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                    if row.confirmed { Image(systemName: "lock").font(.caption.weight(.semibold)).foregroundStyle(theme.accent).accessibilityLabel("Booked") }
                } else { RowName(row: row, font: row.item == nil ? .body : .body.weight(.semibold)) }
            }
            if !isQuiet, !detail.isEmpty { InlineText(items: detail, room: room, font: .subheadline).foregroundStyle(theme.dim).fixedSize(horizontal: false, vertical: true) }
            if allow == nil { ForEach(row.warnings, id: \.self) { Text($0).font(.subheadline).foregroundStyle(theme.warn) } }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 6).padding(.trailing, 12)
    }
    private var detail: [Inline] {
        var confirmed = Inline(kind: .text, text: "Booked")
        confirmed.bold = true
        return Self.facts([row.label.map { [Inline(kind: .text, text: $0)] } ?? [], row.times, row.confirmed && open == nil ? [confirmed] : [], row.note])
    }
    static func facts(_ parts: [[Inline]]) -> [Inline] { Array(parts.filter { !$0.isEmpty }.joined(separator: [Inline(kind: .text, text: "\u{a0}· ")])) }
}
/// The number that ties a line to its pin on the map.
struct PinBadge: View {
    let pin: String
    var isProposed = false
    @Environment(\.theme) private var theme
    var body: some View {
        Text(pin).font(.caption.weight(.bold)).monospacedDigit().foregroundStyle(isProposed ? theme.accent : theme.accentInk)
            .frame(minWidth: 19, minHeight: 19).padding(.horizontal, 4)
            .background(isProposed ? .clear : theme.accent)
            .overlay { if isProposed { Dashes(color: theme.accent) } }
            .allowsHitTesting(false)
    }
}
/// The edge of what isn't on the plan yet: a suggestion's picture, its pin and its number.
struct Dashes: View {
    let color: Color
    var body: some View { Rectangle().strokeBorder(color, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3])) }
}
extension LiveDocument.Row {
    /// When it is and how long it takes, in front of what else there is to say. A column of times would take that room from the names.
    var times: [Inline] {
        let start = at.map { at in
            var start = Inline(kind: .text, text: at)
            start.bold = true
            return [start]
        }
        let takes = length.map { length in
            var takes = Inline(kind: .text, text: (at == nil ? "(" : "\u{a0}(") + length.replacing(" ", with: "\u{a0}") + ")")
            takes.italic = true
            return [takes]
        }
        return (start ?? []) + (takes ?? [])
    }
    /// What someone settles in its own row: adding it, or taking it off.
    var settled: Change? { proposed ?? changes?.first { $0.kind == .remove } }
    var moves: [Change] { changes?.filter { $0.kind == .move } ?? [] }
}
