import SwiftUI

/// Rows of cells whose wide columns wrap to fit the width on offer. The cells come first, row by row, then one line between each two rows.
struct TableLayout: Layout {
    let columns: Int
    let rows: Int
    let align: [HorizontalAlignment]
    /// In a scrolling table, where nothing limits the width, columns stop at a comfortable line length instead of shrinking.
    var isScrolling = false
    private static let gap: CGFloat = 22, padding: CGFloat = 9, narrowest: CGFloat = 96, widest: CGFloat = 260

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let widths = widths(proposal.width, subviews), heights = heights(widths, subviews)
        return CGSize(width: total(widths), height: heights.reduce(0, +) + CGFloat(max(0, rows - 1)))
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let widths = widths(bounds.width, subviews), heights = heights(widths, subviews)
        var y = bounds.minY
        for row in 0..<rows {
            var x = bounds.minX
            for column in 0..<columns {
                let width = widths[column], cell = subviews[row * columns + column], side = align[column]
                let anchor: UnitPoint = side == .trailing ? .topTrailing : side == .center ? .top : .topLeading
                cell.place(at: CGPoint(x: x + width * anchor.x, y: y + Self.padding), anchor: anchor, proposal: ProposedViewSize(width: width, height: nil))
                x += width + Self.gap
            }
            y += heights[row]
            guard row < rows - 1 else { break }
            subviews[rows * columns + row].place(at: CGPoint(x: bounds.minX, y: y), proposal: ProposedViewSize(width: bounds.width, height: 1))
            y += 1
        }
    }

    private func total(_ widths: [CGFloat]) -> CGFloat { widths.reduce(0, +) + Self.gap * CGFloat(max(0, columns - 1)) }
    private func heights(_ widths: [CGFloat], _ subviews: Subviews) -> [CGFloat] {
        (0..<rows).map { row in
            ((0..<columns).map { subviews[row * columns + $0].sizeThatFits(ProposedViewSize(width: widths[$0], height: nil)).height }.max() ?? 0) + Self.padding * 2
        }
    }
    /// Every column as wide as its words, then the widest ones share what is missing. With no width given, the least the table needs.
    private func widths(_ available: CGFloat?, _ subviews: Subviews) -> [CGFloat] {
        // Rounded up, as text laid out in a fraction less than it asked for wraps.
        func widest(_ column: Int, from row: Int) -> CGFloat { (row..<max(row, rows)).map { subviews[$0 * columns + column].sizeThatFits(.unspecified).width }.max()?.rounded(.up) ?? 0 }
        if isScrolling {
            // A long heading over short cells wraps, or it would push the next column out of sight with nothing left to show there is one.
            return (0..<columns).map { min(max(widest($0, from: 1), min(widest($0, from: 0), Self.narrowest)), Self.widest) }
        }
        let wanted = (0..<columns).map { widest($0, from: 0) }
        let least = wanted.map { min($0, Self.narrowest) }
        guard let available else { return least }
        let room = available - Self.gap * CGFloat(max(0, columns - 1))
        guard wanted.reduce(0, +) > room else { return wanted }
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
