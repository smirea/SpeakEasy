import Core
import Feedback
import SwiftUI

/// How a stop answers the vote cast on it: "Must" hops and throws sparks, "No" shakes its head and the rest pop. The web moves the same way.
private struct VoteCast: ViewModifier {
    let level: VoteLevel
    let count: Int
    let tone: Color
    private struct Pose { var x = 0.0, y = 0.0, scale = 1.0, burst = 0.0 }

    func body(content: Content) -> some View {
        let hop = level == "must" ? 1.0 : 0, shake = level == "no" ? 1.0 : 0, pop = hop + shake == 0 ? 0.2 : 0
        content.keyframeAnimator(initialValue: Pose(), trigger: count) { stop, pose in
            stop.scaleEffect(1 + (pose.scale - 1) * pop).offset(x: pose.x * shake, y: pose.y * hop)
                .background {
                    if hop > 0 {
                        ForEach(0..<7, id: \.self) { spark in
                            let angle = Double(spark) / 7 * 2 * .pi - .pi / 2
                            Circle().fill(tone).frame(width: 4, height: 4).offset(x: cos(angle) * 24 * pose.burst, y: sin(angle) * 24 * pose.burst)
                        }
                        .opacity(pose.burst == 0 ? 0 : 1 - pow(pose.burst, 4))
                    }
                }
        } keyframes: { _ in
            // Each waits for the picture to slide over from the last vote, so it is the picture that moves.
            KeyframeTrack(\.y) { LinearKeyframe(0, duration: 0.17); CubicKeyframe(-7, duration: 0.14); CubicKeyframe(1.5, duration: 0.13); CubicKeyframe(0, duration: 0.13) }
            KeyframeTrack(\.x) { LinearKeyframe(0, duration: 0.17); CubicKeyframe(-4, duration: 0.07); CubicKeyframe(4, duration: 0.08); CubicKeyframe(-3, duration: 0.08); CubicKeyframe(2, duration: 0.07); CubicKeyframe(0, duration: 0.07) }
            KeyframeTrack(\.scale) { LinearKeyframe(1, duration: 0.17); CubicKeyframe(2, duration: 0.1); CubicKeyframe(1, duration: 0.16) }
            KeyframeTrack(\.burst) { LinearKeyframe(0, duration: 0.24); CubicKeyframe(1, duration: 0.46) }
        }
    }
}

/// One line from "No" to "Must". Everyone's picture stands where they voted, and it fills up to where the votes balance.
struct VoteScale: View {
    let item: ListItem
    let room: Room
    /// What the scale is drawn on, for the gaps around dots and faces.
    let behind: Color
    /// Where there is little room, only the ends and your own vote are named.
    var isCompact = false
    /// How often each stop got this person's vote here, which is what plays its motion.
    @State private var casts: [VoteLevel: Int] = [:]
    @Namespace private var faces
    @Environment(\.theme) private var theme
    private static let levels = VoteLevel.all
    private static let height = 26.0

    var body: some View {
        let mine = item.votes[room.user], tone = mine == "no" ? theme.danger : theme.accent
        let last = Double(Self.levels.count - 1), reach = item.wanted ?? 0
        HStack(spacing: 0) {
            ForEach(Array(Self.levels.enumerated()), id: \.element) { index, level in stop(level, isMine: mine == level, isReached: Double(index) / last < reach, tone) }
        }
        .background(alignment: .top) {
            // Between the centers of the first and last of five equal stops.
            GeometryReader { area in
                let step = area.size.width / Double(Self.levels.count)
                ZStack(alignment: .leading) {
                    theme.line
                    theme.accent.frame(width: step * last * reach)
                }
                .frame(width: step * last, height: 2)
                .offset(x: step / 2, y: Self.height / 2 - 1)
            }
            .accessibilityHidden(true)
        }
        .animation(Motion.settle, value: item.votes)
        .accessibilityElement(children: .contain).accessibilityLabel("Your vote on \(item.name)")
        .feedback("VoteScale", data: item.votes)
    }
    /// Its name would run into that of your own vote.
    private func isBeside(_ level: VoteLevel) -> Bool {
        guard let mine = item.votes[room.user].flatMap(Self.levels.firstIndex), let place = Self.levels.firstIndex(of: level) else { return false }
        return abs(mine - place) == 1
    }
    private func stop(_ level: VoteLevel, isMine: Bool, isReached: Bool, _ tone: Color) -> some View {
        let voters = room.members.filter { item.votes[$0.id] == level }.sorted { $0.id == room.user && $1.id != room.user }
        let most = isCompact ? 2 : 3, shown = voters.count > most ? Array(voters.prefix(most - 1)) : voters
        return Button {
            if !isMine { casts[level, default: 0] += 1 }
            room.vote(item, isMine ? nil : level)
        } label: {
            VStack(spacing: 5) {
                HStack(spacing: isCompact ? -5 : -3) {
                    ForEach(shown) { voter in
                        AvatarView(member: voter, room: room, size: isCompact ? 18 : 22, border: voter.id == room.user ? tone : behind)
                            .matchedGeometryEffect(id: voter.id, in: faces)
                            .zIndex(voter.id == room.user ? 1 : 0)
                    }
                    if voters.count > shown.count { Text("+\(voters.count - shown.count)").font(.caption2.weight(.semibold)).padding(.leading, isCompact ? 7 : 10) }
                    if voters.isEmpty { Circle().fill(isReached ? theme.accent : theme.edge).frame(width: 9, height: 9).padding(3).background(behind, in: .circle) }
                }
                .frame(height: Self.height)
                .modifier(VoteCast(level: level, count: casts[level] ?? 0, tone: theme.accent))
                Text(level.label).font(.caption.weight(isMine ? .bold : .regular)).lineLimit(1).minimumScaleFactor(isCompact ? 1 : 0.8).fixedSize(horizontal: isCompact, vertical: false)
                    .opacity(!isCompact || isMine || (level == Self.levels.first || level == Self.levels.last) && !isBeside(level) ? 1 : 0)
                    .foregroundStyle(isMine ? tone : voters.isEmpty ? theme.muted : theme.dim)
            }
            .frame(minWidth: 0, maxWidth: .infinity).frame(minHeight: 50, alignment: .top)
            .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityLabel(voters.isEmpty ? level.label : "\(level.label): \(voters.map(\.name).joined(separator: ", "))")
        .accessibilityAddTraits(isMine ? .isSelected : [])
    }
}
