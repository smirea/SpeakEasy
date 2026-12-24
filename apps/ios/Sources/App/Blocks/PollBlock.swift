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
            .modifier(PagePadding()).frame(maxWidth: isWide ? margin * 2 + 616 : .infinity).padding(.bottom, 8)
            // Lines a person can read across. Beside the text their marks still stand clear of the edge.
            VStack(spacing: 2) { ForEach(poll.choices, id: \.text) { choice($0, inset: max(margin, 14)) } }.frame(maxWidth: isWide ? margin + 640 : .infinity)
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
                Text(choice.text).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                AvatarStack(members: choice.members.prefix(6).map(room.member), room: room)
                Text(choice.members.isEmpty ? "" : "\(choice.members.count)").font(.subheadline.weight(.semibold)).monospacedDigit().foregroundStyle(theme.dim).frame(minWidth: 12, alignment: .trailing).contentTransition(.numericText())
            }
            .padding(.vertical, 8).padding(.leading, inset).padding(.trailing, min(inset, 24))
            .frame(maxWidth: .infinity, minHeight: 46, maxHeight: .infinity)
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
