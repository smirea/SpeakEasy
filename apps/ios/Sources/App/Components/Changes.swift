import Core
import Feedback
import SwiftUI

/// A heading that folds what is under it.
struct Fold: View {
    let title: String
    var count: Int?
    let isOpen: Bool
    let toggle: () -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 8) {
                Image(systemName: "chevron.right").font(.caption.weight(.bold)).rotationEffect(.degrees(isOpen ? 90 : 0)).foregroundStyle(theme.muted).accessibilityHidden(true)
                Text(title).fontWeight(.semibold)
                if let count { Text("\(count)").foregroundStyle(theme.muted).monospacedDigit().contentTransition(.numericText()) }
                Spacer(minLength: 0)
            }
            .font(.subheadline).foregroundStyle(theme.dim)
            .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .modifier(PagePadding())
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(isOpen ? "Open" : "Folded")
    }
}

/// Who changed what on the itinerary or the lists, for when something isn't where someone left it.
struct Changes: View {
    let changes: [Change]
    let of: String
    let room: Room
    @State private var isOpen: Bool
    @State private var unfolded: Set<Int> = []
    @Environment(\.theme) private var theme

    init(changes: [Change], of: String, room: Room) {
        (self.changes, self.of, self.room) = (changes, of, room)
        _isOpen = State(initialValue: Store.read("\(of)-log:\(room.space.id)") ?? false)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Fold(title: "Changes", isOpen: isOpen) {
                withAnimation(Motion.settle) { isOpen.toggle() }
                Store.write("\(of)-log:\(room.space.id)", isOpen)
            }
            if isOpen { ForEach(changes, content: row) }
        }
        .feedback("Changes", data: (of: of, count: changes.count))
    }
    private func row(_ change: Change) -> some View {
        let member = room.member(change.by), isOne = change.lines.count == 1
        return HStack(alignment: .top, spacing: 12) {
            AvatarView(member: member, room: room, size: 22)
            VStack(alignment: .leading, spacing: 3) {
                Text("\(Text(member.name).fontWeight(.semibold)) \(isOne ? change.lines[0] : "made \(change.lines.count) changes")")
                if !isOne {
                    if unfolded.contains(change.id) { ForEach(Array(change.lines.enumerated()), id: \.offset) { Text($1).foregroundStyle(theme.dim) } }
                    Button(unfolded.contains(change.id) ? "Show less" : "Show them") { withAnimation(Motion.settle) { unfolded.formSymmetricDifference([change.id]) } }
                        .foregroundStyle(theme.accent).frame(minHeight: 32).contentShape(.rect).buttonStyle(.pressable)
                }
                Text(Format.dayTime(Date(timeIntervalSince1970: change.at / 1000), format: room.preferred(.timeFormat))).font(.footnote).foregroundStyle(theme.muted)
            }
            .font(.subheadline)
            Spacer(minLength: 0)
        }
        .modifier(PagePadding()).padding(.vertical, 8)
        .feedback("Change", data: change.lines)
    }
}

/// Who put something here and what changed since. It starts folded and stays the way the person left it.
struct ItemHistory: View {
    let item: ListItem
    let room: Room
    @State private var isOpen: Bool
    @Environment(\.theme) private var theme

    init(item: ListItem, room: Room) {
        (self.item, self.room) = (item, room)
        _isOpen = State(initialValue: Store.read("item-history:\(room.space.id)") ?? false)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Fold(title: "History", isOpen: isOpen) {
                withAnimation(Motion.settle) { isOpen.toggle() }
                Store.write("item-history:\(room.space.id)", isOpen)
            }
            if isOpen {
                ForEach(Array(room.script.history(of: item.id).enumerated()), id: \.offset) { _, change in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        AvatarView(member: room.member(change.by), room: room, size: 20).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 5 }
                        Text("\(Text(room.member(change.by).name).fontWeight(.semibold).foregroundStyle(theme.ink)) \(change.text)").frame(maxWidth: .infinity, alignment: .leading)
                        Text(Format.day(Date(timeIntervalSince1970: change.at / 1000))).font(.footnote).foregroundStyle(theme.muted)
                    }
                    .font(.subheadline).foregroundStyle(theme.dim).padding(.vertical, 6).modifier(PagePadding())
                }
            }
        }
        .feedback(self)
    }
}
