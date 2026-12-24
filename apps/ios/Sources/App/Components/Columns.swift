import SwiftUI

/// Places its children in rows, as many beside each other as there are columns. A row's children share its height, and
/// one with fewer of them shares out its whole width, so it never ends in a hole.
struct Columns: Layout {
    struct Spans: LayoutValueKey { static let defaultValue = false }
    let count: Int
    /// The same for every child. Without one each row is as tall as it needs.
    var height: Double?
    /// The space under each row, where pictures touch.
    var below = 0.0
    /// No child is wider, so one alone doesn't stretch into a banner.
    var widest = Double.infinity
    /// How many children two sections beside each other take at the start: each title, then its cards, all in one row.
    var beside = 0
    private let gap = 2.0

    private func rows(_ subviews: Subviews, _ width: Double) -> [(range: Range<Int>, width: Double, height: Double)] {
        var result: [(Range<Int>, Double, Double)] = [], start = 0
        func share(_ count: Int) -> Double { max(0, min(widest, (width - gap * Double(count - 1)) / Double(max(1, count)))) }
        while start < subviews.count {
            if start < beside, beside <= subviews.count {
                // Every title spans its cards, and the row is as tall as a title and a card.
                let cards = subviews[..<beside].filter { !$0[Spans.self] }, each = share(cards.count)
                result.append((0..<beside, each, title(subviews) + (cards.map { $0.sizeThatFits(.init(width: each, height: nil)).height }.max() ?? 0)))
                start = beside
                continue
            }
            var end = start + 1
            if !subviews[start][Spans.self] { while end < subviews.count, end - start < count, !subviews[end][Spans.self] { end += 1 } }
            let each = subviews[start][Spans.self] ? width : share(end - start)
            result.append((start..<end, each, height ?? subviews[start..<end].map { $0.sizeThatFits(.init(width: each, height: nil)).height }.max() ?? 0))
            start = end
        }
        return result
    }
    private func title(_ subviews: Subviews) -> Double { subviews.first.map { $0.sizeThatFits(.unspecified).height } ?? 0 }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions().width, rows = rows(subviews, width)
        return CGSize(width: width, height: rows.map(\.height).reduce(0, +) + below * Double(rows.count))
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(subviews, bounds.width) {
            if row.range.upperBound <= beside {
                let top = title(subviews)
                var column = 0.0
                for index in row.range {
                    let x = bounds.minX + column * (row.width + gap)
                    if subviews[index][Spans.self] {
                        let span = Double(row.range.dropFirst(index - row.range.lowerBound + 1).prefix { !subviews[$0][Spans.self] }.count)
                        subviews[index].place(at: CGPoint(x: x, y: y), proposal: .init(width: span * row.width + (span - 1) * gap, height: top))
                    } else {
                        subviews[index].place(at: CGPoint(x: x, y: y + top), proposal: .init(width: row.width, height: row.height - top))
                        column += 1
                    }
                }
                y += row.height + below
                continue
            }
            for (column, index) in row.range.enumerated() {
                subviews[index].place(at: CGPoint(x: bounds.minX + Double(column) * (row.width + gap), y: y), proposal: .init(width: row.width, height: row.height))
            }
            y += row.height + below
        }
    }
}
