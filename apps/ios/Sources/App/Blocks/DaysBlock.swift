import Core
import Feedback
import SwiftUI

/// Days in order: when, where, and how to get to the next place. With a route, one day at a time with its own map. In a wide
/// pane the days stand beside each other like in a calendar.
struct DaysBlock: View {
    let items: LiveDocument.Items
    let room: Room
    @State private var chosen: Int?
    /// The item whose pin was tapped.
    @State private var active: String?
    @State private var ways: [String: Way] = [:]
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.paneWidth) private var width
    @Environment(\.isInViewport) private var isInViewport

    private var hasMap: Bool { items.route && !room.isOffline && items.rows.contains { $0.pin != nil } }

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
                HStack(alignment: .top, spacing: 0) {
                    ScrollView { days(shown, isSingle: isSingle, margin: 16) }.frame(width: min(480, max(350, width * 0.4)))
                    Rectangle().fill(theme.line).frame(width: 1)
                    map(shown)
                }
                .frame(height: height)
                .overlay(alignment: .bottom) { Hairline() }
            } else if !hasMap, width >= 700, shown.count > 1 { calendar(shown) } else {
                if hasMap { map(shown).frame(height: min(360, max(240, width * 0.6))) }
                days(shown, isSingle: isSingle, margin: min(margin, 24)).overlay(alignment: .bottom) { Hairline() }
            }
        }
        .task(id: Stops(shown, room: room)) { ways.merge(await room.ways(in: shown)) { $1 } }
        .feedback("Days", data: items.groups.map(\.short))
    }

    private func map(_ shown: [LiveDocument.Group]) -> some View {
        Group {
            if isInViewport { PinMap(pins: pins(shown), paths: shown.flatMap(\.rows).compactMap { row in ways[row.id].map { .init(id: row.id, points: $0.line, color: theme.accent) } }, active: $active) } else { theme.soft }
        }
        .clipped()
    }
    private func pins(_ shown: [LiveDocument.Group]) -> [PinMap.Pin] {
        var seen: Set<String> = []
        return shown.flatMap(\.rows).compactMap { row in
            guard let item = row.item, let point = row.point, let number = row.pin, seen.insert(item).inserted else { return nil }
            return .init(id: item, point: point, name: row.name, number: number, color: theme.accent, ink: theme.accentInk)
        }
    }

    private func calendar(_ shown: [LiveDocument.Group]) -> some View {
        let across = min(shown.count, max(2, Int(width / 350)))
        return VStack(spacing: 0) {
            ForEach(Array(stride(from: 0, to: shown.count, by: across)), id: \.self) { start in
                HStack(alignment: .top, spacing: 0) {
                    ForEach(0..<across, id: \.self) { place in
                        if place > 0 { Rectangle().fill(theme.line).frame(width: 1).frame(maxHeight: .infinity) }
                        Group { if start + place < shown.count { days([shown[start + place]], isSingle: false, margin: 16).padding(.top, 14) } else { Color.clear.frame(height: 1) } }.frame(maxWidth: .infinity, alignment: .top)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .overlay(alignment: .top) { Hairline() }
            }
            Hairline()
        }
    }
    private func days(_ shown: [LiveDocument.Group], isSingle: Bool, margin: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(shown.enumerated()), id: \.offset) { index, group in
                // The tab already says which day it is.
                if let title = group.title, !(isSingle && title == group.short) {
                    GroupTitle(title: title).padding(.horizontal, margin).padding(.top, index > 0 ? 24 : isSingle ? 14 : 0).padding(.bottom, 10)
                }
                if group.rows.isEmpty { Text("Nothing planned").font(.subheadline).foregroundStyle(theme.muted).padding(.horizontal, margin).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).overlay(alignment: .top) { Hairline() } }
                let isTimed = group.rows.contains { $0.at != nil }
                ForEach(group.rows) { row in
                    stop(row, margin, isTimed)
                    if let way = ways[row.id] { Hairline(); WayText(way: way, inset: margin + (isTimed ? 56 : 0)).padding(.bottom, -1) }
                }
            }
        }
    }
    private func stop(_ row: LiveDocument.Row, _ margin: CGFloat, _ isTimed: Bool) -> some View {
        let hasPicture = row.photos?.isEmpty == false
        return HStack(alignment: .center, spacing: 0) {
            if isTimed { Text(row.at ?? "").font(.subheadline.weight(.medium)).monospacedDigit().foregroundStyle(theme.dim).lineLimit(1).fixedSize().frame(width: 56, alignment: .leading) }
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 7) {
                    // Nothing stands in for a missing picture here. Its type goes before the name instead.
                    if row.item != nil, !hasPicture { Image(systemName: row.symbol ?? "mappin.and.ellipse").font(.subheadline).foregroundStyle(theme.muted).accessibilityHidden(true) }
                    RowName(row: row, font: row.item == nil ? .body : .body.weight(.semibold))
                }
                let words = detail(row)
                if !words.isEmpty { InlineText(items: words, room: room, font: .subheadline).foregroundStyle(theme.dim).fixedSize(horizontal: false, vertical: true) }
                if row.confirmed { Text("Confirmed").font(.subheadline).foregroundStyle(theme.accent) }
                ForEach(row.warnings, id: \.self) { Text($0).font(.subheadline).foregroundStyle(theme.warn) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10).padding(.trailing, 12)
            if hasPicture { ItemCover(row: row, room: room, words: .rating, points: 200, showsPick: false).frame(width: 112).frame(maxHeight: .infinity) }
        }
        .frame(minHeight: row.item == nil ? 44 : 70)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.leading, margin)
        .background(active != nil && active == row.item ? theme.soft : .clear, ignoresSafeAreaEdges: [])
        .overlay(alignment: .top) { Hairline() }
        .animation(Motion.quick, value: active)
        .feedback("DayStop", data: row.name)
    }
    private func detail(_ row: LiveDocument.Row) -> [Inline] {
        let words = [row.label, row.until.map { "until \($0)" }].compactMap(\.self).joined(separator: " · ")
        guard !words.isEmpty else { return row.note }
        return [Inline(kind: .text, text: words + (row.note.isEmpty ? "" : " · "))] + row.note
    }
}
