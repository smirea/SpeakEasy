import Core
import Feedback
import SwiftUI

// What a table is about decides how it looks. The shared rules in `packages/shared/src/pageLayout.ts` read that from its words.

private struct CellText: View {
    let cell: Core.Block.Cell
    let room: Room
    var font: UIFont.TextStyle = .subheadline
    var weight: Font.Weight?
    var alignment: HorizontalAlignment = .leading
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(alignment: alignment, spacing: 1) {
            InlineText(items: cell.value, room: room, font: font, weight: weight)
            if let rest = cell.rest, !rest.isEmpty { InlineText(items: rest, room: room, font: .footnote).foregroundStyle(theme.muted) }
        }
        .multilineTextAlignment(alignment == .trailing ? .trailing : .leading)
    }
}
extension Core.Block.Cell {
    fileprivate var text: String { value.map(\.text).joined().trimmingCharacters(in: .whitespaces) }
    fileprivate var isBold: Bool { !value.isEmpty && value.allSatisfy { $0.bold == true } }
}

/// What something costs, with a line under each part as long as its share of the largest one.
struct BillTable: View {
    let bill: Core.Block
    let room: Room
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 0) {
            if let names = bill.cells?.first, names.contains(where: { !$0.text.isEmpty }) {
                HStack { ForEach(names.indices, id: \.self) { index in if index > 0 { Spacer() }; CellText(cell: names[index], room: room, font: .footnote).foregroundStyle(theme.muted) } }.padding(.bottom, 1)
            }
            ForEach(Array((bill.cells ?? []).dropFirst().enumerated()), id: \.offset) { index, cells in
                let isTotal = index == bill.total
                HStack(alignment: .firstTextBaseline, spacing: 20) {
                    if let name = cells.first { CellText(cell: name, room: room, font: isTotal ? .headline : .body).frame(maxWidth: .infinity, alignment: .leading) }
                    if let amount = cells.dropFirst().first { CellText(cell: amount, room: room, font: isTotal ? .headline : .body, weight: .semibold, alignment: .trailing).monospacedDigit().layoutPriority(1) }
                }
                .padding(.vertical, 9)
                if !isTotal {
                    let shares = bill.shares ?? [], share = index < shares.count ? shares[index] ?? 0 : 0
                    theme.accent.scaleEffect(x: share, anchor: .leading).background(theme.soft).frame(height: 3).accessibilityHidden(true)
                }
            }
        }
        .frame(maxWidth: 640)
        .feedback("Bill", data: (bill.cells?.count ?? 1) - 1)
    }
}

/// Choices beside each other, with the one to take on a ground of its own. Too many for the pane scroll from one edge to the other.
struct ChoicesTable: View {
    let table: Core.Block
    let room: Room
    let isInset: Bool
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        ViewThatFits(in: .horizontal) {
            cells(isScrolling: false)
            let leading = isInset ? 0 : margin
            ScrollView(.horizontal) { cells(isScrolling: true).padding(.leading, leading).padding(.trailing, margin) }
                .scrollIndicators(.hidden)
                .clipped()
                .padding(.leading, -leading).padding(.trailing, -margin)
        }
        .feedback("Choices", data: table.cells?.first?.map(\.text))
    }
    private func cells(isScrolling: Bool) -> some View {
        let rows = table.cells ?? [], columns = rows.map(\.count).max() ?? 0
        // Narrow enough that a phone shows two choices next to each other.
        return TableLayout(columns: columns, rows: rows.count, pick: table.pick, isScrolling: isScrolling, widest: 120) {
            ForEach(0..<rows.count * columns, id: \.self) { index in
                let row = index / columns, column = index % columns, isTotal = row > 0 && rows[row][0].isBold
                CellText(cell: column < rows[row].count ? rows[row][column] : .init(value: []), room: room, weight: isTotal || row == 0 ? .semibold : nil).monospacedDigit()
                    .foregroundStyle(row == 0 && column == table.pick ? theme.accent : column == 0 && !isTotal ? theme.muted : theme.ink)
            }
            ForEach(0..<max(0, rows.count - 1), id: \.self) { _ in Rectangle().fill(theme.line) }
            if table.pick != nil { theme.accentSoft.zIndex(-1) }
        }
    }
}

/// Each row is one thing. Where its facts don't fit beside its name they stand under it, each with what it is.
struct RecordsTable: View {
    let table: Core.Block
    let room: Room
    let isInset: Bool
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.paneWidth) private var pane

    private var width: CGFloat { pane - 2 * margin - (isInset ? 56 : 0) }
    private var heads: [Core.Block.Cell] { table.cells?.first ?? [] }

    var body: some View {
        let records = Array((table.cells ?? []).dropFirst())
        Group {
            // The shared rules count in the web's smaller letters.
            if width >= (table.need ?? 0) * 1.12 || records.isEmpty { side(table.cells ?? []) } else {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(records.indices, id: \.self) { index in
                        if index > 0 { Hairline() }
                        record(records[index], isPicked: index == table.pick).padding(.top, index > 0 ? 12 : 0).padding(.bottom, 13)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .feedback("Records", data: records.map { $0.first?.text ?? "" })
    }

    private func side(_ rows: [[Core.Block.Cell]]) -> some View {
        let columns = heads.count
        return TableLayout(columns: columns, rows: rows.count) {
            ForEach(0..<rows.count * columns, id: \.self) { index in
                let row = index / columns, column = index % columns, isPicked = row > 0 && row - 1 == table.pick && (column == 0 || column == table.verdict)
                CellText(cell: column < rows[row].count ? rows[row][column] : .init(value: []), room: room, font: row == 0 ? .footnote : .subheadline, weight: row > 0 && (column == 0 || column == table.verdict) ? .semibold : nil)
                    .foregroundStyle(row == 0 ? theme.muted : isPicked ? theme.accent : theme.ink)
            }
            ForEach(0..<max(0, rows.count - 1), id: \.self) { _ in Rectangle().fill(theme.line) }
        }
    }

    private struct Fact: Identifiable {
        let id: Int
        let label: String
        let cell: Core.Block.Cell
    }
    private func record(_ cells: [Core.Block.Cell], isPicked: Bool) -> some View {
        let facts = cells.indices.dropFirst().filter { $0 != table.verdict && !cells[$0].text.isEmpty }.map { Fact(id: $0, label: $0 < heads.count ? heads[$0].text : "", cell: cells[$0]) }
        return VStack(alignment: .leading, spacing: 9) {
            VStack(alignment: .leading, spacing: 1) {
                if let name = cells.first {
                    // A number alone doesn't say what it counts.
                    let unit = Int(name.text) != nil ? heads.first.map { " " + $0.text.lowercased() } ?? "" : ""
                    InlineText(items: name.value + (unit.isEmpty ? [] : [.init(kind: .text, text: unit)]), room: room, weight: .semibold).foregroundStyle(isPicked ? theme.accent : theme.ink)
                }
                if let verdict = table.verdict, verdict < cells.count, !cells[verdict].text.isEmpty { CellText(cell: cells[verdict], room: room).foregroundStyle(isPicked ? theme.accent : theme.dim) }
            }
            // No wider apart than what this table has to say in a line.
            let across = min(across, max(2, facts.count { $0.cell.long != true }))
            ForEach(lines(facts, across), id: \.first?.id) { line in
                HStack(alignment: .top, spacing: 18) {
                    ForEach(line) { fact in
                        VStack(alignment: .leading, spacing: 0) {
                            Text(fact.label).font(.caption).foregroundStyle(theme.muted)
                            CellText(cell: fact.cell, room: room)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    // Keeps the last ones in their columns.
                    if line[0].cell.long != true { ForEach(line.count..<max(line.count, across), id: \.self) { _ in Color.clear.frame(maxWidth: .infinity, maxHeight: 0) } }
                }
            }
        }
    }
    private var across: Int { max(2, Int(width / 170)) }
    /// Short facts share a line, and one that takes a sentence has its own.
    private func lines(_ facts: [Fact], _ across: Int) -> [[Fact]] {
        facts.reduce(into: []) { lines, fact in
            if fact.cell.long != true, let last = lines.last, last.count < across, last[0].cell.long != true { lines[lines.count - 1].append(fact) } else { lines.append([fact]) }
        }
    }
}

/// Names with what they mean, side by side.
struct TermsList: View {
    let terms: [Core.Block.Number]
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        TableLayout(columns: 2, rows: terms.count, isPlain: true) {
            ForEach(0..<terms.count * 2, id: \.self) { index in
                let term = terms[index / 2]
                if index % 2 == 0 { InlineText(items: term.label, room: room).foregroundStyle(theme.muted) } else { InlineText(items: term.value, room: room) }
            }
        }
        .feedback("Terms", data: terms.count)
    }
}
