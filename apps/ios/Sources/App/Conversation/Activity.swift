import Core
import Feedback
import SwiftUI

/// An agent working on an answer, or why it hasn't started.
struct AgentProgressRow: View {
    let progress: AgentProgress
    let room: Room
    let navigator: Navigator
    @State private var showsSteps = false
    @Environment(\.theme) private var theme

    private var agent: Member { room.member(progress.agent) }

    var body: some View {
        TimelineView(.periodic(from: .now, by: progress.startedAt == nil ? 60 : 1)) { context in
            let now = context.date.timeIntervalSince1970 * 1000 + room.clockOffset
            let isStale = progress.updatedAt.map { now - $0 >= 300_000 } ?? false
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 9) {
                    if progress.startedAt != nil && !isStale { Pulse() } else {
                        Image(systemName: isPaused ? "pause.circle" : progress.phase == "retrying" ? "arrow.clockwise" : "clock")
                            .font(.footnote).foregroundStyle(theme.muted).frame(width: 14).accessibilityHidden(true)
                    }
                    Button(agent.name) { navigator.sheet = .member(agent.id) }.fontWeight(.medium).foregroundStyle(theme.agent).lineLimit(1)
                    if isPaused {
                        Button("Resume") { room.perform("pause", ["agent": .string(agent.id), "paused": false]) }.foregroundStyle(theme.accent)
                    } else if let start = progress.startedAt {
                        Button { showsSteps = true } label: {
                            Text(isStale ? "\(Int((now - (progress.updatedAt ?? now)) / 60000))m ago" : Format.elapsed(milliseconds: now - start))
                                .monospacedDigit().foregroundStyle(theme.muted).frame(minHeight: 32).contentShape(.rect)
                        }
                        .accessibilityHint("Shows the steps so far")
                        .popover(isPresented: $showsSteps) {
                            ProgressSteps(startedAt: start, steps: progress.timeline, room: room).presentationCompactAdaptation(.popover)
                        }
                    }
                }
                InlineText(items: room.line(label), room: room, font: .subheadline, isPlain: true)
                    .foregroundStyle(theme.muted).lineLimit(2)
                    .contentTransition(.opacity).animation(Motion.quick, value: label)
                    .padding(.leading, 23)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .font(.subheadline)
            .buttonStyle(.plain)
        }
        .feedback(self)
    }

    private var isPaused: Bool { progress.startedAt == nil && room.integration(progress.agent)?.paused == true }
    private var label: String {
        if progress.startedAt != nil { return progress.text.isEmpty ? "Replying" : progress.text }
        let info = room.integration(progress.agent)
        if isPaused || room.channel(progress.channel)?.stopped == true { return "Paused" }
        if progress.phase == "retrying" { return "Retrying delivery" }
        guard let info, !info.needsToken else { return "Waiting for connection" }
        if !info.connected && room.presence.machines[progress.agent] == nil { return "On demand" }
        return info.used >= info.budget ? "Daily wake limit reached" : "Queued"
    }
}

private struct Pulse: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isOn = false
    var body: some View {
        Circle().fill(theme.accent).frame(width: 8, height: 8)
            .opacity(isOn ? 0.35 : 1)
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.9).repeatForever(), value: isOn)
            .onAppear { isOn = !reduceMotion }
            .frame(width: 14)
            .accessibilityHidden(true)
    }
}

/// What an agent did, with the time each step began.
struct ProgressSteps: View {
    let startedAt: Double
    let steps: [Step]
    var completedAt: Double?
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        ScrollView {
            Grid(alignment: .topLeading, horizontalSpacing: 14, verticalSpacing: 11) {
                row(0, "Started replying")
                ForEach(Array(steps.enumerated()), id: \.offset) { _, step in row(step.at - startedAt, step.text) }
                if let completedAt {
                    row(completedAt - startedAt, "Replied, " + Date(timeIntervalSince1970: completedAt / 1000).formatted(date: .abbreviated, time: .shortened))
                }
            }
            .font(.subheadline)
            .padding(18)
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(minWidth: 240, idealWidth: 320, maxHeight: 380)
        .themed()
        .feedback(self)
    }
    private func row(_ elapsed: Double, _ text: String) -> some View {
        GridRow {
            Text(Format.elapsed(milliseconds: elapsed)).monospacedDigit().foregroundStyle(theme.muted).gridColumnAlignment(.trailing)
            InlineText(items: room.line(text), room: room, font: .subheadline, isPlain: true).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Who is writing, and to which message.
struct TypingLine: View {
    let entries: [Typing]
    var verb = "typing"
    let room: Room
    var jump: ((Int) -> Void)?
    @Environment(\.theme) private var theme

    private var groups: [(reply: Int?, members: [String])] {
        var groups: [(reply: Int?, members: [String])] = []
        for entry in entries {
            if let i = groups.firstIndex(where: { $0.reply == entry.reply }) { groups[i].members.append(entry.member) } else { groups.append((entry.reply, [entry.member])) }
        }
        return groups
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(groups, id: \.reply) { group in
                Button { if let reply = group.reply { jump?(reply) } } label: {
                    HStack(spacing: 8) {
                        TypingDots()
                        AvatarStack(members: group.members.prefix(3).map(room.member), room: room, size: 18)
                        Text(phrase(group)).lineLimit(1)
                    }
                    .font(.footnote).foregroundStyle(theme.muted)
                }
                .buttonStyle(.plain)
                .disabled(group.reply == nil || jump == nil)
                .task { if let reply = group.reply { await room.fetch(reply) } }
            }
        }
        .transition(.opacity.combined(with: .move(edge: .bottom)))
        .feedback(self)
    }
    private func phrase(_ group: (reply: Int?, members: [String])) -> String {
        let names = listNames(group.members.map { room.member($0).name })
        let are = group.members.count > 1 ? "are" : "is"
        guard let reply = group.reply else { return "\(names) \(are) \(verb)" }
        guard let message = room.resolve(reply) ?? nil else { return "\(names) \(are) replying to a message" }
        let author = message.author == room.user ? "you" : group.members == [message.author] ? "their own message" : room.member(message.author).name
        return "\(names) \(are) replying to \(author): \(room.script.snippet(message, limit: 72))"
    }
}

private struct TypingDots: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 20, paused: reduceMotion)) { context in
            let time = context.date.timeIntervalSinceReferenceDate
            HStack(spacing: 3) {
                ForEach(0..<3) { i in
                    Circle().fill(theme.accent).frame(width: 5, height: 5)
                        .opacity(reduceMotion ? 0.8 : 0.35 + 0.65 * max(0, sin((time - Double(i) * 0.16) * 6)))
                }
            }
        }
        .accessibilityHidden(true)
    }
}
