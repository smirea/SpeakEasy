import SwiftUI

/// Places its children in rows, as many beside each other as there are columns. A row's children share its height, and
/// all of them are the same size, however many the last row has.
struct Columns: Layout {
    struct Spans: LayoutValueKey { static let defaultValue = false }
    let count: Int
    /// The same for every child. Without one each row is as tall as it needs.
    var height: Double?
    /// The space under each row, where pictures touch.
    var below = 0.0
    private let gap = 2.0

    private func rows(_ subviews: Subviews, _ width: Double) -> [(range: Range<Int>, width: Double, height: Double)] {
        var result: [(Range<Int>, Double, Double)] = [], start = 0
        let column = max(0, (width - gap * Double(count - 1)) / Double(count))
        while start < subviews.count {
            var end = start + 1
            if !subviews[start][Spans.self] { while end < subviews.count, end - start < count, !subviews[end][Spans.self] { end += 1 } }
            let each = subviews[start][Spans.self] ? width : column
            result.append((start..<end, each, height ?? subviews[start..<end].map { $0.sizeThatFits(.init(width: each, height: nil)).height }.max() ?? 0))
            start = end
        }
        return result
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions().width, rows = rows(subviews, width)
        return CGSize(width: width, height: rows.map(\.height).reduce(0, +) + below * Double(rows.count))
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(subviews, bounds.width) {
            for (column, index) in row.range.enumerated() {
                subviews[index].place(at: CGPoint(x: bounds.minX + Double(column) * (row.width + gap), y: y), proposal: .init(width: row.width, height: row.height))
            }
            y += row.height + below
        }
    }
}
