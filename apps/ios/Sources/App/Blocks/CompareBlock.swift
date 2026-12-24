import Core
import Feedback
import SwiftUI

/// The same facts side by side. A phone writes each label above its row, so the places get the whole width. Where there is
/// room the labels have a column of their own, which stays while the places scroll.
struct CompareBlock: View {
    let items: LiveDocument.Items
    let room: Room
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var pane
    @Environment(\.pageMargin) private var margin
    @Environment(\.bleed) private var bleed

    private var isNarrow: Bool { pane < 640 }
    private var rows: [LiveDocument.Row] { items.rows }
    private var labels: CGFloat { isNarrow ? 0 : min(margin, 28) + 104 }
    private var column: CGFloat {
        let share = (pane - labels) / CGFloat(max(1, rows.count))
        return rows.count < 3 ? share : max(share, isNarrow ? max(164, pane * 0.46) : 210)
    }

    var body: some View {
        let hasPicture = rows.contains { $0.photos?.isEmpty == false }, height: CGFloat = !hasPicture ? 104 : isNarrow ? 164 : min(250, max(176, pane * 0.2))
        ScrollView(.horizontal) {
            VStack(alignment: .leading, spacing: 0) {
                line { index in
                    ItemCover(row: rows[index], room: room, words: .name, points: 420, inset: inset(index)).frame(height: height).padding(.leading, index > 0 ? 2 : 0)
                }
                ForEach(Array((items.comparison ?? []).enumerated()), id: \.element.id) { place, fact in
                    line(fact.label, isBand: place % 2 == 1) { index in
                        let cell = fact.cells[index]
                        Text(cell.text.isEmpty ? "–" : cell.text).fontWeight(cell.best ? .semibold : .regular).monospacedDigit().foregroundStyle(cell.best ? theme.accent : cell.text.isEmpty ? theme.muted : theme.ink)
                            .modifier(Cell(inset: inset(index), isNarrow: isNarrow))
                    }
                }
                if rows.contains(where: { !$0.note.isEmpty }) {
                    line("Why") { index in
                        let note = rows[index].note
                        InlineText(items: note.isEmpty ? [Inline(kind: .text, text: "–")] : note, room: room, font: .subheadline).foregroundStyle(note.isEmpty ? theme.muted : theme.dim).modifier(Cell(inset: inset(index), isNarrow: isNarrow))
                    }
                }
                if rows.contains(where: { $0.item != nil }) {
                    line("Votes") { index in
                        Group { if let item = item(rows[index]) { ItemVote(item: item, room: room) } else { Color.clear.frame(height: 1) } }.padding(.top, isNarrow ? 4 : 0).modifier(Cell(inset: inset(index), isNarrow: isNarrow))
                    }
                    line { index in if let item = item(rows[index]) { PickButton(item: item, room: room).padding(.leading, index > 0 ? 2 : 0) } else { Color.clear.frame(height: 1) } }
                }
            }
            .font(.subheadline)
        }
        .contentMargins(.horizontal, bleed, for: .scrollContent)
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .clipped().padding(.horizontal, -bleed)
        .feedback("Compare", data: rows.map(\.name))
    }
    private func item(_ row: LiveDocument.Row) -> ListItem? { row.item.flatMap { room.items[$0] } }
    /// Where pictures run to the edge of the screen, the first place's words line up with the text around the block.
    private func inset(_ index: Int) -> CGFloat { isNarrow && index == 0 && margin > 0 ? min(margin, 20) : 14 }

    private struct Cell: ViewModifier {
        let inset: CGFloat
        let isNarrow: Bool
        func body(content: Content) -> some View {
            content.fixedSize(horizontal: false, vertical: true).padding(.leading, inset).padding(.trailing, 10).padding(.top, isNarrow ? 0 : 7).padding(.bottom, isNarrow ? 4 : 7).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    /// One fact across all the places.
    private func line(_ label: String = "", isBand: Bool = false, @ViewBuilder _ cell: @escaping (Int) -> some View) -> some View {
        // Every other row is a shade lighter, so the eye stays on it.
        let band = isBand ? theme.surface.mix(with: theme.soft, by: 0.45) : theme.surface
        return VStack(alignment: .leading, spacing: 0) {
            if isNarrow, !label.isEmpty { pinned(Text(label).font(.caption).foregroundStyle(theme.muted).padding(.leading, inset(0)).padding(.top, 4)) }
            HStack(alignment: .top, spacing: 0) {
                if !isNarrow {
                    pinned(Text(label).foregroundStyle(theme.muted).lineLimit(2).padding(.leading, min(margin, 28)).padding(.trailing, 8).padding(.vertical, 7)
                        .frame(width: labels, alignment: .leading).frame(maxHeight: .infinity, alignment: .topLeading).background(band, ignoresSafeAreaEdges: [])).zIndex(1)
                }
                ForEach(rows.indices, id: \.self) { index in
                    cell(index).frame(width: column, alignment: .leading)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .background(band, ignoresSafeAreaEdges: [])
    }
    /// Slides along with the finger, so it stays at the edge.
    private func pinned(_ content: some View) -> some View {
        content.visualEffect { content, proxy in content.offset(x: max(0, -proxy.frame(in: .scrollView(axis: .horizontal)).minX)) }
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
            Text(isPicked ? "\(Image(systemName: "checkmark")) Picked" : "Pick this one").fontWeight(.semibold).foregroundStyle(theme.accent)
                .frame(maxWidth: .infinity, minHeight: 44).background(isPicked ? theme.accentSoft : theme.soft, ignoresSafeAreaEdges: []).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .animation(Motion.quick, value: isPicked)
        .sensoryFeedback(.success, trigger: isPicked) { $1 }
        .accessibilityAddTraits(isPicked ? .isSelected : [])
        .feedback("PickButton", data: isPicked)
    }
}
