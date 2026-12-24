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

/// The room for words in a pane. The shared rules count in the web's smaller letters, so `fits` asks for a little more.
private struct TextRoom {
    let width: CGFloat
    init(pane: CGFloat, margin: CGFloat, isInset: Bool) { width = pane - 2 * margin - (isInset ? 56 : 0) }
    func fits(_ need: Double?) -> Bool { need.map { width >= $0 * 1.12 } ?? false }
}

/// Scrolls sideways from one edge of the pane to the other. Inside a callout or a list it has no margin to cross.
private struct Sideways<Content: View>: View {
    let margin: CGFloat
    @ViewBuilder let content: Content
    var body: some View {
        ScrollView(.horizontal) { content.padding(.horizontal, margin) }
            .scrollIndicators(.hidden)
            .clipped()
            .padding(.horizontal, -margin)
    }
}
extension View {
    /// Keeps its place while what it names scrolls past.
    fileprivate func stays(at leading: CGFloat) -> some View {
        visualEffect { content, proxy in content.offset(x: max(0, leading - proxy.frame(in: .scrollView(axis: .horizontal)).minX)) }
    }
}

/// Choices beside each other, with the one to take on a ground of its own. On a phone each fact's name stands above its row, so the choices get the whole width.
struct ChoicesTable: View {
    let table: Core.Block
    let room: Room
    let isInset: Bool
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.paneWidth) private var pane

    private var rows: [[Core.Block.Cell]] { table.cells ?? [] }
    private var columns: Int { rows.map(\.count).max() ?? 0 }

    var body: some View {
        let text = TextRoom(pane: pane, margin: margin, isInset: isInset), choices = CGFloat(max(1, columns - 1))
        Group {
            if text.fits(table.need) { side } else {
                let each = max((table.each ?? 0) * 1.12, text.width / choices), leading = isInset ? 0 : margin
                if each * choices > text.width + 1 { Sideways(margin: leading) { stacked(each, leading: leading) } } else { stacked(each, leading: nil) }
            }
        }
        .feedback("Choices", data: table.cells?.first?.map(\.text))
    }
    private func cell(_ row: Int, _ column: Int) -> some View {
        let isTotal = row > 0 && rows[row].first?.isBold == true
        return CellText(cell: column < rows[row].count ? rows[row][column] : .init(value: []), room: room, font: column == 0 && !isTotal ? .footnote : .subheadline, weight: isTotal || row == 0 ? .semibold : nil).monospacedDigit()
            .foregroundStyle(row == 0 && column == table.pick ? theme.accent : column == 0 && !isTotal ? theme.muted : theme.ink)
    }
    private var side: some View {
        TableLayout(columns: columns, rows: rows.count, pick: table.pick) {
            ForEach(0..<rows.count * columns, id: \.self) { cell($0 / columns, $0 % columns) }
            ForEach(0..<max(0, rows.count - 1), id: \.self) { _ in Rectangle().fill(theme.line) }
            if table.pick != nil { theme.accentSoft.zIndex(-1) }
        }
    }
    private func stacked(_ each: CGFloat, leading: CGFloat?) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            ForEach(rows.indices, id: \.self) { row in
                VStack(alignment: .leading, spacing: 1) {
                    if row > 0 {
                        let name = cell(row, 0).padding(.horizontal, 8)
                        if let leading { name.stays(at: leading) } else { name }
                    }
                    HStack(alignment: .top, spacing: 0) { ForEach(1..<max(1, columns), id: \.self) { cell(row, $0).padding(.horizontal, 8).frame(width: each, alignment: .leading) } }
                }
            }
        }
        .padding(.vertical, 9)
        .background(alignment: .leading) { if let pick = table.pick { theme.accentSoft.frame(width: each).offset(x: each * CGFloat(pick - 1)) } }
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

    private var text: TextRoom { .init(pane: pane, margin: margin, isInset: isInset) }
    private var width: CGFloat { text.width }
    private var heads: [Core.Block.Cell] { table.cells?.first ?? [] }
    private var hasHeads: Bool { heads.contains { !$0.text.isEmpty } }
    /// A name and one thing about it: the headings are said once, above.
    private var isPair: Bool { heads.count == 2 }

    var body: some View {
        let records = Array((table.cells ?? []).dropFirst())
        Group {
            if table.grid == true {
                ViewThatFits(in: .horizontal) {
                    side(records)
                    Sideways(margin: isInset ? 0 : margin) { side(records, isScrolling: true) }
                }
            } else if text.fits(table.need) || records.isEmpty { side(records) } else {
                VStack(alignment: .leading, spacing: 0) {
                    if isPair, hasHeads { Text(heads.map(\.text).filter { !$0.isEmpty }.joined(separator: " · ")).font(.footnote).foregroundStyle(theme.muted).padding(.bottom, 5) }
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

    private func side(_ records: [[Core.Block.Cell]], isScrolling: Bool = false) -> some View {
        let columns = heads.count, first = hasHeads ? 1 : 0, rows = (hasHeads ? [heads] : []) + records
        return TableLayout(columns: columns, rows: rows.count, isScrolling: isScrolling, widest: max(96, width * 0.4), gap: table.grid == true ? 16 : 22) {
            ForEach(0..<rows.count * columns, id: \.self) { index in
                let row = index / columns, column = index % columns, isHead = row < first, isKey = !isHead && (column == 0 || column == table.verdict), isAmount = table.amounts?.contains(column) == true
                let cell = CellText(cell: column < rows[row].count ? rows[row][column] : .init(value: []), room: room, font: isHead ? .footnote : .subheadline, weight: isKey ? .semibold : nil, alignment: isAmount ? .trailing : .leading)
                    .monospacedDigit()
                    .frame(maxWidth: .infinity, alignment: isAmount ? .trailing : .leading)
                    .foregroundStyle(isHead ? theme.muted : isKey && row - first == table.pick ? theme.accent : theme.ink)
                if isScrolling, column == 0, !isInset {
                    // Its ground covers the row's padding and half of the gap, and in the margin the lines too, so they start at the names.
                    cell.frame(maxHeight: .infinity, alignment: .top)
                        .background { theme.surface.padding(.vertical, -9).padding(.trailing, -8) }
                        .background(alignment: .leading) { theme.surface.frame(width: margin).padding(.vertical, -10).offset(x: -margin) }
                        .stays(at: margin).zIndex(1)
                } else { cell }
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
        return VStack(alignment: .leading, spacing: isPair ? 2 : 9) {
            VStack(alignment: .leading, spacing: 1) {
                if let name = cells.first {
                    // A number alone doesn't say what it counts.
                    let unit = Int(name.text) != nil ? heads.first.map { " " + $0.text.lowercased() } ?? "" : ""
                    InlineText(items: name.value + (unit.isEmpty ? [] : [.init(kind: .text, text: unit)]), room: room, weight: .semibold).foregroundStyle(isPicked ? theme.accent : theme.ink)
                }
                if let verdict = table.verdict, verdict < cells.count, !cells[verdict].text.isEmpty { CellText(cell: cells[verdict], room: room).foregroundStyle(isPicked ? theme.accent : theme.dim) }
            }
            // No wider apart than what this table has to say in a line.
            let across = isPair ? 1 : min(across, max(2, facts.count { $0.cell.long != true }))
            ForEach(lines(facts.filter { $0.cell.long != true }, across) + lines(facts.filter { $0.cell.long == true }, width < 500 ? 1 : 2), id: \.first?.id) { line in
                HStack(alignment: .top, spacing: 18) {
                    ForEach(line) { fact in
                        VStack(alignment: .leading, spacing: 0) {
                            if !isPair, !fact.label.isEmpty { Text(fact.label).font(.caption).foregroundStyle(theme.muted) }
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
    private func lines(_ facts: [Fact], _ across: Int) -> [[Fact]] {
        stride(from: 0, to: facts.count, by: across).map { Array(facts[$0..<min($0 + across, facts.count)]) }
    }
}

/// Names with what they mean: side by side where the words keep a comfortable width, or else under their names.
struct TermsList: View {
    let terms: [Core.Block.Number]
    let need: Double?
    let room: Room
    let isInset: Bool
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.paneWidth) private var pane
    var body: some View {
        Group {
            if TextRoom(pane: pane, margin: margin, isInset: isInset).fits(need) {
                TableLayout(columns: 2, rows: terms.count, isPlain: true) {
                    ForEach(0..<terms.count * 2, id: \.self) { index in
                        let term = terms[index / 2]
                        if index % 2 == 0 { InlineText(items: term.label, room: room).foregroundStyle(theme.muted) } else { InlineText(items: term.value, room: room) }
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 11) {
                    ForEach(terms.indices, id: \.self) { index in
                        VStack(alignment: .leading, spacing: 1) {
                            InlineText(items: terms[index].label, room: room, weight: .semibold)
                            InlineText(items: terms[index].value, room: room).lineSpacing(3)
                        }
                    }
                }
            }
        }
        .feedback("Terms", data: terms.count)
    }
}
