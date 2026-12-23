import Core
import Feedback
import SwiftUI

/// Days in order: when, where, and how to get to the next place. With a route, one day at a time beside its own map.
struct DaysBlock: View {
    let items: LiveDocument.Items
    let room: Room
    @State private var chosen: Int?
    /// The item whose pin was tapped.
    @State private var active: String?
    @State private var ways: [String: Way] = [:]
    @State private var width: CGFloat = 0
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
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
            if hasMap, width >= 680 {
                HStack(alignment: .top, spacing: 0) {
                    map(shown).frame(minHeight: 380)
                    Rectangle().fill(theme.line).frame(width: 1)
                    days(shown, isSingle: isSingle, margin: 16).frame(width: min(430, width * 0.46))
                }
                .fixedSize(horizontal: false, vertical: true)
                .overlay(alignment: .bottom) { Hairline() }
            } else {
                if hasMap { map(shown).frame(height: 236) }
                days(shown, isSingle: isSingle, margin: margin)
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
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

    private func days(_ shown: [LiveDocument.Group], isSingle: Bool, margin: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(shown.enumerated()), id: \.offset) { index, group in
                // The tab already says which day it is.
                if let title = group.title, !(isSingle && title == group.short) {
                    GroupTitle(title: title).padding(.horizontal, margin).padding(.top, index > 0 ? 26 : isSingle ? 14 : 0).padding(.bottom, 10)
                }
                if group.rows.isEmpty { Text("Nothing planned").font(.subheadline).foregroundStyle(theme.muted).padding(.horizontal, margin).padding(.vertical, 8) }
                ForEach(group.rows) { row in
                    stop(row, margin)
                    if let way = ways[row.id] { WayText(way: way).padding(.leading, margin + 58) }
                }
            }
        }
    }
    private func stop(_ row: LiveDocument.Row, _ margin: CGFloat) -> some View {
        HStack(alignment: .center, spacing: 10) {
            Text(row.at ?? "").font(.subheadline).monospacedDigit().foregroundStyle(theme.muted).lineLimit(1).fixedSize().frame(width: 48, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                RowName(row: row, font: .body.weight(.semibold))
                let words = detail(row)
                if !words.isEmpty { InlineText(items: words, room: room, font: .subheadline).foregroundStyle(theme.dim).fixedSize(horizontal: false, vertical: true) }
                if row.confirmed { Text("Confirmed").font(.subheadline).foregroundStyle(theme.accent) }
                ForEach(row.warnings, id: \.self) { Text($0).font(.subheadline).foregroundStyle(theme.warn) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10)
            if row.item != nil { ItemCover(row: row, room: room, points: 200).frame(width: 84).frame(maxHeight: .infinity) }
        }
        .frame(minHeight: row.item == nil ? 44 : 66)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.leading, margin).padding(.trailing, margin < 40 ? 0 : margin)
        .background(active != nil && active == row.item ? theme.accentSoft.opacity(0.6) : .clear)
        .overlay(alignment: .top) { Hairline().padding(.leading, margin) }
        .animation(Motion.quick, value: active)
        .feedback("DayStop", data: row.name)
    }
    private func detail(_ row: LiveDocument.Row) -> [Inline] {
        let words = [row.label, row.until.map { "until \($0)" }].compactMap(\.self).joined(separator: " · ")
        guard !words.isEmpty else { return row.note }
        return [Inline(kind: .text, text: words + (row.note.isEmpty ? "" : " · "))] + row.note
    }
}
