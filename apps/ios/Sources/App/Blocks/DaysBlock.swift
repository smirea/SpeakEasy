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
        .feedback("Days", data: items.groups.map(\.short))
    }

    private func map(_ shown: [LiveDocument.Group]) -> some View {
        let rows = shown.flatMap(\.rows)
        // A day that goes nowhere shows the whole trip instead of an empty map.
        let pins = DaysBlock.pins(rows.contains { $0.pin != nil } ? rows : items.rows, theme)
        return Group {
            if isInViewport { PinMap(pins: pins, active: $active) } else { theme.soft }
        }
        .clipped()
    }
    static func pins(_ rows: [LiveDocument.Row], _ theme: Theme) -> [PinMap.Pin] {
        var seen: Set<String> = []
        return rows.compactMap { row in
            guard let item = row.item, let point = row.point, let number = row.pin, seen.insert(item).inserted else { return nil }
            return .init(id: item, point: point, name: row.name, number: number, rating: row.lead?.rating, color: theme.accent, ink: theme.accentInk)
        }
    }

    /// What one person proposes to add to a day, or one of the ways they propose to spend it, which people can take at once.
    private static func together(_ rows: [LiveDocument.Row]) -> [[LiveDocument.Row.Change]] {
        let added = rows.compactMap(\.proposed).filter { $0.kind == .add }
        var seen: Set<[String]> = []
        return added.filter { seen.insert([$0.by, $0.option ?? ""]).inserted }
            .map { first in added.filter { $0.by == first.by && $0.option == first.option } }.filter { $0.count > 1 }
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
                let isTimed = group.rows.contains { $0.at != nil }
                ForEach(DaysBlock.together(group.rows), id: \.first?.id) { proposed in
                    if let first = proposed.first {
                        ProposedTogether(by: first.by, accept: first.option == nil ? "Add all" : "Choose", proposals: proposed.map(\.id), room: room) { member in
                            Text("\(member.name) proposes \(first.option ?? String(proposed.count))").foregroundStyle(theme.dim)
                        }
                        .padding(.horizontal, margin)
                    }
                }
                ForEach(group.rows) { row in
                    if let change = row.proposed {
                        ProposedStop(row: row, change: change, room: room, leading: margin, trailing: margin, isTimed: isTimed) { openURL(AppLink.item(change.item).url) }
                    } else { DayStop(row: row, room: room, margin: margin, isTimed: isTimed, showsPin: hasMap, isActive: active != nil && active == row.item) }
                    ForEach(row.changes ?? []) { ChangeLine(change: $0, room: room).padding(.leading, margin + (isTimed ? DayStop.timeWidth(room) : 0)).padding(.trailing, margin) }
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
    /// Whether anything that day has a time, which all of them then line up behind.
    var isTimed = true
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

    /// The column of times, which every line of a day starts with.
    static func timeWidth(_ room: Room) -> CGFloat { room.preferred(.timeFormat) == "12h" ? 76 : 56 }

    var body: some View {
        let hasPicture = row.photos?.isEmpty == false
        let isLeaving = row.changes?.isEmpty == false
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
                    if showsPin, let pin = row.pin { pinBadge(pin).padding(6) }
                }
            } else if showsPin, let pin = row.pin {
                pinBadge(pin).padding(.trailing, trailingMargin ?? margin)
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
    private func pinBadge(_ pin: Int) -> some View {
        Text("\(pin)").font(.caption.weight(.bold)).monospacedDigit().foregroundStyle(theme.accentInk)
            .frame(minWidth: 19, minHeight: 19).padding(.horizontal, 4)
            .background(theme.accent)
            .allowsHitTesting(false)
    }
    private func words(_ hasPicture: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
            if isTimed {
                VStack(alignment: .leading, spacing: 0) {
                    Text(row.at ?? "").font(.subheadline.weight(.medium)).monospacedDigit().foregroundStyle(theme.dim).lineLimit(1).fixedSize()
                    if let zone = row.zone { Text(zone).font(.caption2).foregroundStyle(theme.muted).lineLimit(1).minimumScaleFactor(0.7) }
                }
                .frame(width: Self.timeWidth(room), alignment: .leading)
            }
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 7) {
                    // Nothing stands in for a missing picture here. Its type goes before the name instead.
                    if let symbol = row.symbol, !hasPicture, !isQuiet { Image(systemName: symbol).font(.subheadline).foregroundStyle(theme.muted).accessibilityHidden(true) }
                    if isQuiet {
                        Text("\(row.label.map { "\($0) · " } ?? "")\(row.name)").font(.subheadline).foregroundStyle(theme.muted)
                    } else if open != nil {
                        Text(row.name).font(.body.weight(.semibold)).foregroundStyle(theme.ink).struck(row.changes?.contains { $0.kind == .remove } == true, theme.danger)
                        if row.confirmed { Image(systemName: "lock").font(.caption.weight(.semibold)).foregroundStyle(theme.accent).accessibilityLabel("Booked") }
                    } else { RowName(row: row, font: row.item == nil ? .body : .body.weight(.semibold)) }
                }
                if !isQuiet, !detail.isEmpty { InlineText(items: detail, room: room, font: .subheadline).foregroundStyle(theme.dim).fixedSize(horizontal: false, vertical: true) }
                if allow == nil { ForEach(row.warnings, id: \.self) { Text($0).font(.subheadline).foregroundStyle(theme.warn) } }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 6).padding(.trailing, 12)
        }
    }
    private var detail: [Inline] {
        let words = [row.label, row.until.map { "until \($0)" }].compactMap(\.self).filter { !$0.isEmpty }.joined(separator: "\u{a0}· ")
        var confirmed = Inline(kind: .text, text: "Booked")
        confirmed.bold = true
        let parts = [words.isEmpty ? [] : [Inline(kind: .text, text: words)], row.confirmed && open == nil ? [confirmed] : [], row.note].filter { !$0.isEmpty }
        return Array(parts.joined(separator: [Inline(kind: .text, text: "\u{a0}· ")]))
    }
}
