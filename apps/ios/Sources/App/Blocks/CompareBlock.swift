import Core
import Feedback
import SwiftUI

/// Places side by side, fact by fact. What the facts are stays in view while the places scroll.
struct CompareBlock: View {
    let items: LiveDocument.Items
    let room: Room
    @State private var width: CGFloat = 0
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        let rows = items.rows, isPhone = margin < 40, edge = isPhone ? 0 : margin
        let label = isPhone ? margin + 84 : 110, space = max(0, width - edge * 2 - label)
        // They share the width when it fits them all. Otherwise the next one peeks in, to say there is more.
        let column = space / CGFloat(max(1, rows.count)) >= 158 ? space / CGFloat(max(1, rows.count)) : max(158, width * 0.4)
        ScrollView(.horizontal) {
            Grid(alignment: .topLeading, horizontalSpacing: 0, verticalSpacing: 0) {
                GridRow {
                    head("", label, isPhone)
                    ForEach(rows) { row in
                        VStack(alignment: .leading, spacing: 8) {
                            ItemCover(row: row, room: room, points: 320).frame(height: 118).padding(.trailing, row.id == rows.last?.id ? 0 : 2)
                            RowName(row: row).padding(.trailing, 12)
                        }
                        .padding(.bottom, 12).frame(width: column, alignment: .topLeading)
                        .feedback("CompareHead", data: row.name)
                    }
                }
                ForEach(items.comparison ?? []) { fact in
                    line
                    GridRow(alignment: .firstTextBaseline) {
                        head(fact.label, label, isPhone)
                        ForEach(Array(zip(rows, fact.cells)), id: \.0.id) { _, cell in
                            Text(cell.text.isEmpty ? "–" : cell.text).font(.subheadline.weight(cell.best ? .semibold : .regular)).monospacedDigit().foregroundStyle(cell.best ? theme.accent : theme.ink)
                                .fixedSize(horizontal: false, vertical: true).modifier(Cell(width: column))
                        }
                    }
                }
                if rows.contains(where: { !$0.note.isEmpty }) {
                    line
                    GridRow(alignment: .firstTextBaseline) {
                        head("Why", label, isPhone)
                        ForEach(rows) { InlineText(items: $0.note, room: room, font: .subheadline).fixedSize(horizontal: false, vertical: true).modifier(Cell(width: column)) }
                    }
                }
                if rows.contains(where: { $0.item != nil }) {
                    line
                    GridRow {
                        head("Votes", label, isPhone)
                        ForEach(rows) { row in Group { if let item = item(row) { ItemVote(item: item, room: room) } else { Color.clear.frame(height: 1) } }.modifier(Cell(width: column)) }
                    }
                    line
                    GridRow {
                        head("", label, isPhone)
                        ForEach(rows) { row in Group { if let item = item(row) { PickButton(item: item, room: room) } else { Color.clear.frame(height: 1) } }.frame(width: column, alignment: .leading) }
                    }
                }
            }
            // The names of the facts stretch to their row, which would otherwise stretch the rows.
            .fixedSize(horizontal: false, vertical: true)
        }
        .contentMargins(.horizontal, edge, for: .scrollContent)
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .clipped()
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .feedback("Compare", data: items.rows.map(\.name))
    }
    private func item(_ row: LiveDocument.Row) -> ListItem? { row.item.flatMap { room.items[$0] } }
    private var line: some View { Rectangle().fill(theme.line).frame(height: 1).gridCellUnsizedAxes(.horizontal) }
    private struct Cell: ViewModifier {
        let width: CGFloat
        func body(content: Content) -> some View { content.padding(.trailing, 12).padding(.vertical, 9).frame(width: width, alignment: .topLeading) }
    }
    /// Slides along with the finger, so it stays at the edge.
    private func head(_ text: String, _ width: CGFloat, _ isPhone: Bool) -> some View {
        Text(text).font(.subheadline).foregroundStyle(theme.muted).lineLimit(2).padding(.leading, isPhone ? margin : 0).padding(.trailing, 8).padding(.vertical, 9)
            .frame(width: width, alignment: .leading).frame(maxHeight: .infinity, alignment: .topLeading).background(theme.surface)
            .visualEffect { [edge = isPhone ? 0 : margin] content, proxy in content.offset(x: max(0, edge - proxy.frame(in: .scrollView(axis: .horizontal)).minX)) }
            .zIndex(1)
    }
}

/// Settles on something for everyone.
private struct PickButton: View {
    let item: ListItem
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        let isPicked = item.state == .pick
        Button { room.setState(item, isPicked ? .idea : .pick) } label: {
            Label(isPicked ? "Picked" : "Pick this one", systemImage: isPicked ? "checkmark" : "circle").labelStyle(.titleAndIcon)
                .font(.subheadline.weight(.semibold)).foregroundStyle(isPicked ? theme.accent : theme.dim).contentTransition(.symbolEffect(.replace))
                .frame(minHeight: 48).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .animation(Motion.quick, value: isPicked)
        .sensoryFeedback(.success, trigger: isPicked) { $1 }
        .accessibilityAddTraits(isPicked ? .isSelected : [])
    }
}
