import Core
import Feedback
import SwiftUI

/// A question everyone answers in place. Each choice fills with its share of the voters.
struct PollBlock: View {
    let poll: LiveDocument.Poll
    let room: Room
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.paneWidth) private var pane

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // On a phone the count has a line of its own, so the question doesn't wrap anew with the first vote.
            let isWide = pane >= 700, layout = isWide ? AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 12)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            layout {
                Text(poll.question).font(.headline).frame(maxWidth: .infinity, alignment: .leading)
                Text((poll.several ? "Pick any" : "Pick one") + (poll.voters > 0 ? " · \(poll.voters) voted" : "")).font(.footnote).foregroundStyle(theme.muted).monospacedDigit().contentTransition(.numericText())
            }
            .modifier(PagePadding()).padding(.bottom, 10)
            // In a wide pane the choices stand beside each other, in even rows.
            let count = poll.choices.count, across = !isWide ? 1 : count < 4 ? count : count % 3 == 0 ? 3 : 2
            VStack(spacing: 2) { ForEach(Array(stride(from: 0, to: count, by: max(1, across))), id: \.self) { start in
                HStack(spacing: 2) {
                    ForEach(start..<min(count, start + across), id: \.self) { index in
                        choice(poll.choices[index], inset: across == 1 ? margin : index == start ? min(margin, 24) : 14)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
            } }
        }
        .animation(Motion.settle, value: poll)
        .sensoryFeedback(.selection, trigger: poll.choices.map(\.mine))
        .feedback("Poll", data: (question: poll.question, voters: poll.voters))
    }
    private func choice(_ choice: LiveDocument.Poll.Choice, inset: CGFloat) -> some View {
        Button { room.vote(poll, choice.text) } label: {
            HStack(spacing: 12) {
                Image(systemName: poll.several ? (choice.mine ? "checkmark.square.fill" : "square") : choice.mine ? "checkmark.circle.fill" : "circle")
                    .font(.title3).foregroundStyle(choice.mine ? theme.accent : theme.muted).contentTransition(.symbolEffect(.replace))
                Text(choice.text).fontWeight(choice.mine ? .semibold : .regular).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                AvatarStack(members: choice.members.prefix(6).map(room.member), room: room)
                Text(choice.members.isEmpty ? "" : "\(choice.members.count)").font(.subheadline.weight(.semibold)).monospacedDigit().foregroundStyle(theme.dim).frame(minWidth: 12, alignment: .trailing).contentTransition(.numericText())
            }
            .padding(.vertical, 11).padding(.leading, inset).padding(.trailing, min(inset, 24))
            .frame(maxWidth: .infinity, minHeight: 52, maxHeight: .infinity)
            .background(alignment: .leading) {
                GeometryReader { (choice.leads ? theme.accentSoft : theme.soft).frame(width: $0.size.width * choice.share) }
                    .background(theme.soft.opacity(0.42), ignoresSafeAreaEdges: [])
            }
            .contentShape(.rect)
        }
        // A message still on its way has no poll to vote on.
        .buttonStyle(.pressable).disabled(poll.id == nil)
        .accessibilityLabel(choice.members.isEmpty ? choice.text : "\(choice.text), \(listNames(choice.members.map { room.member($0).name }))")
        .accessibilityAddTraits(choice.mine ? .isSelected : [])
        .feedback("PollChoice", data: choice.text)
    }
}
