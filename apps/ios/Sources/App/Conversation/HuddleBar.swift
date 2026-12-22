import Core
import Feedback
import SwiftUI

/// Who is talking, and this phone's part in it.
struct HuddleBar: View {
    let channel: String
    /// Shown from another channel, so it names where the huddle is.
    var isElsewhere = false
    let room: Room
    let navigator: Navigator
    @State private var confirmsStop = false
    @Environment(\.theme) private var theme

    var body: some View {
        let huddle = room.huddle, call = room.presence.huddles[channel]
        let isHere = huddle.channel == channel
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) { ForEach(call?.participants ?? []) { face($0, isHere: isHere) } }.padding(3)
                }
                .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                if isHere {
                    if huddle.peer.isEmpty { Text(room.isConnected ? "Joining…" : "Reconnecting…").font(.footnote).foregroundStyle(theme.muted) } else {
                        control(huddle.isMuted ? "Unmute" : "Mute", huddle.isMuted ? "mic.slash.fill" : "mic.fill", huddle.isMuted ? theme.danger : theme.ink, theme.hover) { huddle.toggleMute() }
                    }
                    control("Leave huddle", "phone.down.fill", .white, Color(hex: "#c93b37")) { huddle.leave() }.disabled(huddle.isLeaving)
                } else {
                    Button("Join") { huddle.join(channel) }
                        .font(.subheadline.weight(.semibold)).foregroundStyle(theme.accentInk).padding(.horizontal, 20).frame(height: 40)
                        .background(theme.accent, in: .capsule).buttonStyle(.pressable)
                        .disabled(!room.isConnected || huddle.isJoined)
                }
            }
            HStack(spacing: 14) {
                if isElsewhere, let target = room.channel(channel) {
                    Button("Huddle in #\(target.name)") { navigator.go(.channel(channel)) }.fontWeight(.semibold)
                } else { Text("Huddle").fontWeight(.semibold) }
                if isHere && huddle.needsAudioResume { Button("Resume audio") { huddle.resumeAudio() }.foregroundStyle(theme.accent) }
                Spacer(minLength: 0)
                saving(call, isHere: isHere)
            }
            .font(.footnote).foregroundStyle(theme.dim).buttonStyle(.plain)
        }
        .padding(12)
        .glassEffect(.regular.tint(theme.soft.opacity(0.6)), in: .rect(cornerRadius: 24))
        .modifier(PagePadding())
        .sensoryFeedback(.impact(weight: .light), trigger: huddle.isMuted)
        .confirmationDialog("Discard this huddle’s audio?", isPresented: $confirmsStop, titleVisibility: .visible) {
            Button("Discard audio", role: .destructive) { huddle.stopSaving() }
        } message: { Text("Saving turns off for everyone in the huddle.") }
        .feedback(self)
    }

    private func control(_ title: String, _ symbol: String, _ color: Color, _ fill: Color, action: @escaping () -> Void) -> some View {
        Button(title, systemImage: symbol, action: action)
            .labelStyle(.iconOnly).foregroundStyle(color).contentTransition(.symbolEffect(.replace))
            .frame(width: 44, height: 44).background(fill, in: .circle).buttonStyle(.pressable)
    }

    private func face(_ participant: Participant, isHere: Bool) -> some View {
        let huddle = room.huddle, person = room.member(participant.member)
        let isMe = participant.peer == huddle.peer
        let hasFailed = isHere && huddle.hasFailed(participant.peer)
        let isWaiting = isHere && !isMe && !huddle.isConnected(participant.peer)
        let isQuiet = isMe ? huddle.isMuted : participant.muted
        let isSpeaking = isHere && !isQuiet && huddle.isSpeaking(participant.peer)
        let state = hasFailed ? "Audio unavailable" : isWaiting ? "Connecting" : isQuiet ? "Muted" : isSpeaking ? "Speaking" : ""
        return AvatarView(member: person, room: room, size: 38)
            .opacity(isWaiting && !hasFailed ? 0.5 : 1)
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(theme.accent, lineWidth: 2.5).padding(-2).opacity(isSpeaking ? 1 : 0))
            .overlay(alignment: .bottomTrailing) {
                if hasFailed || isQuiet {
                    Image(systemName: hasFailed ? "wifi.slash" : "mic.slash.fill").font(.system(size: 9, weight: .bold))
                        .foregroundStyle(hasFailed ? theme.danger : theme.dim).padding(4).background(theme.surface, in: .circle).offset(x: 4, y: 4)
                }
            }
            .animation(Motion.quick, value: isSpeaking)
            .accessibilityElement()
            .accessibilityLabel(state.isEmpty ? person.name : "\(person.name), \(state)")
            .feedback("Participant", data: state)
    }

    @ViewBuilder private func saving(_ call: Huddle?, isHere: Bool) -> some View {
        if let call {
            if call.saving {
                let label = HStack(spacing: 6) {
                    if call.recorder != nil { Circle().fill(theme.danger).frame(width: 7, height: 7).accessibilityHidden(true) }
                    Text(call.recorder == nil ? "Saving paused" : "Saving audio")
                }
                if isHere && !room.huddle.peer.isEmpty {
                    Button { confirmsStop = true } label: { label.frame(minHeight: 30).contentShape(.rect) }.accessibilityHint("Turns off saving for everyone")
                } else { label }
            } else { Text(call.stoppedBy.map { "\(room.member($0).name) turned off saving" } ?? "Not saving").lineLimit(1) }
        }
    }
}
