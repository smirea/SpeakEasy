import SwiftUI

/// Rows of cells whose wide columns wrap to fit the width on offer. The cells come first, row by row, then one line between each two rows.
struct TableLayout: Layout {
    let columns: Int
    let rows: Int
    /// A column to put on a ground of its own. Its view comes last.
    var pick: Int?
    /// Names with what they mean: no lines, closer together, and no wider than their words.
    var isPlain = false
    /// In a scrolling table, where nothing limits the width, columns stop at `widest` instead of shrinking. Its cells know their row's height, as the names cover what passes under them.
    var isScrolling = false
    var widest: CGFloat = 260
    var gap: CGFloat = 22
    private static let narrowest: CGFloat = 96
    private var padding: CGFloat { isPlain ? 3.5 : 9 }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let widths = widths(proposal.width, subviews), heights = heights(widths, subviews)
        return CGSize(width: total(widths), height: heights.reduce(0, +) + (isPlain ? 0 : CGFloat(max(0, rows - 1))))
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let widths = widths(bounds.width, subviews), heights = heights(widths, subviews)
        var y = bounds.minY
        for row in 0..<rows {
            var x = bounds.minX
            for column in 0..<columns {
                let width = widths[column]
                subviews[row * columns + column].place(at: CGPoint(x: x, y: y + padding), proposal: ProposedViewSize(width: width, height: isScrolling ? heights[row] - padding * 2 : nil))
                if column == pick, row == 0 { subviews[subviews.count - 1].place(at: CGPoint(x: x - gap / 2, y: y), proposal: ProposedViewSize(width: width + gap, height: bounds.height)) }
                x += width + gap
            }
            y += heights[row]
            guard row < rows - 1, !isPlain else { continue }
            subviews[rows * columns + row].place(at: CGPoint(x: bounds.minX, y: y), proposal: ProposedViewSize(width: bounds.width, height: 1))
            y += 1
        }
    }

    private func total(_ widths: [CGFloat]) -> CGFloat { widths.reduce(0, +) + gap * CGFloat(max(0, columns - 1)) }
    private func heights(_ widths: [CGFloat], _ subviews: Subviews) -> [CGFloat] {
        (0..<rows).map { row in
            ((0..<columns).map { subviews[row * columns + $0].sizeThatFits(ProposedViewSize(width: widths[$0], height: nil)).height }.max() ?? 0) + padding * 2
        }
    }
    /// Every column as wide as its words, then the widest ones share what is missing. With no width given, the least the table needs.
    private func widths(_ available: CGFloat?, _ subviews: Subviews) -> [CGFloat] {
        // Rounded up, as text laid out in a fraction less than it asked for wraps.
        func wanted(_ column: Int, from row: Int) -> CGFloat { (row..<max(row, rows)).map { subviews[$0 * columns + column].sizeThatFits(.unspecified).width }.max()?.rounded(.up) ?? 0 }
        if isScrolling {
            // A long heading over short cells wraps, or it would push the next column out of sight with nothing left to show there is one.
            return (0..<columns).map { min(max(wanted($0, from: 1), min(wanted($0, from: 0), Self.narrowest)), widest) }
        }
        let wanted = (0..<columns).map { wanted($0, from: 0) }
        let least = wanted.map { min($0, Self.narrowest) }
        guard let available else { return least }
        let room = available - gap * CGFloat(max(0, columns - 1))
        let spare = room - wanted.reduce(0, +)
        if spare >= 0 { return isPlain ? wanted : wanted.map { $0 + spare / CGFloat(columns) } }
        // The limit that makes the columns add up to the room: narrow columns keep their width, the others get equal shares of the rest.
        var left = room, limit = room
        for (index, width) in wanted.sorted().enumerated() {
            limit = left / CGFloat(columns - index)
            if width > limit { break }
            left -= width
        }
        return zip(wanted, least).map { max(min($0, limit), $1) }
    }
}
