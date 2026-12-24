import Core
import Feedback
import SwiftUI

/// The two taps that settle a proposal. A removal says them in words, where a check could mean either.
struct ProposalActions: View {
    let change: LiveDocument.Row.Change
    let room: Room
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: change.kind == .remove ? 18 : 0) {
            if change.kind == .remove {
                Button("Keep") { turnDown() }.foregroundStyle(theme.dim).frame(minHeight: 40).contentShape(.rect)
                Button("Take off") { accept() }.foregroundStyle(theme.danger).frame(minHeight: 40).contentShape(.rect)
            } else {
                Button(change.kind == .move ? "Move it there" : "Add to the itinerary", systemImage: "checkmark") { accept() }
                    .foregroundStyle(theme.accent).frame(width: 38, height: 44).contentShape(.rect)
                Button("Turn down", systemImage: "xmark") { turnDown() }.foregroundStyle(theme.muted).frame(width: 38, height: 44).contentShape(.rect)
            }
        }
        .labelStyle(.iconOnly).font(.subheadline.weight(.semibold)).buttonStyle(.pressable).fixedSize()
        .feedback("ProposalActions", data: change.name)
    }
    private func accept() { withAnimation(Motion.settle) { room.accept([change.id]) } }
    private func turnDown() { withAnimation(Motion.settle) { room.turnDown([change.id], change.name) } }
}

/// Something someone proposes, on the day it would be.
struct ProposedStop: View {
    let row: LiveDocument.Row
    let change: LiveDocument.Row.Change
    let room: Room
    let leading: CGFloat
    let trailing: CGFloat
    var isTimed = true
    /// Whether a line above already says whose it is.
    var isGrouped = false
    let open: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: 0) {
            Button(action: open) {
                HStack(spacing: 0) {
                    HStack(alignment: .firstTextBaseline, spacing: 0) {
                        if isTimed { Text(row.at ?? "").font(.subheadline.weight(.medium)).monospacedDigit().foregroundStyle(theme.dim).lineLimit(1).fixedSize().frame(width: DayStop.timeWidth(room), alignment: .leading) }
                        words.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 6).padding(.trailing, 8)
                    }
                    if let photo = row.photos?.first {
                        Picture(photo: photo, symbol: "photo", room: room, points: 120).frame(width: 46, height: 46).saturation(0.55)
                            .overlay { Rectangle().strokeBorder(theme.accent, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3])) }
                    }
                }
                .opacity(0.68).contentShape(.rect)
            }
            .buttonStyle(.pressable)
            if !row.warnings.isEmpty { WarningSign(warnings: row.warnings) }
            ProposalActions(change: change, room: room)
        }
        .frame(minHeight: 54)
        .padding(.leading, leading).padding(.trailing, max(0, trailing - 10))
        .feedback("ItineraryProposal", data: (name: change.name, kind: change.kind.rawValue, option: change.option))
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(change.name).font(.body.weight(.semibold)).foregroundStyle(theme.ink).struck(change.kind == .remove, theme.danger)
            if !isGrouped {
                HStack(alignment: .top, spacing: 6) {
                    let member = room.member(change.by)
                    AvatarView(member: member, room: room, size: 17)
                    Text([change.from.map { "from \($0)" } ?? member.name, change.option].compactMap(\.self).joined(separator: " · "))
                }
                .font(.subheadline).foregroundStyle(theme.dim)
            }
            if let note = change.note { Text(note).font(.subheadline).foregroundStyle(theme.dim) }
            else if !row.note.isEmpty { InlineText(items: row.note, room: room, font: .subheadline).foregroundStyle(theme.dim) }
        }
        .multilineTextAlignment(.leading)
    }
}

/// What someone would change about a plan, below it.
struct ChangeLine: View {
    let change: LiveDocument.Row.Change
    let room: Room
    /// Goes to where a move leads.
    var follow: (() -> Void)?
    @Environment(\.theme) private var theme

    var body: some View {
        let member = room.member(change.by)
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 14) { words(member); Spacer(minLength: 0); if change.kind == .remove || follow == nil { ProposalActions(change: change, room: room) } }
            VStack(alignment: .trailing, spacing: 0) { words(member).frame(maxWidth: .infinity, alignment: .leading); if change.kind == .remove || follow == nil { ProposalActions(change: change, room: room) } }
        }
        .font(.subheadline)
        .feedback("ProposedChange", data: (name: change.name, kind: change.kind.rawValue))
    }
    private func words(_ member: Member) -> some View {
        Button { follow?() } label: {
            HStack(spacing: 7) {
                AvatarView(member: member, room: room, size: 18)
                Group {
                    if change.kind == .remove { Text("\(member.name) proposes to skip this\(change.note.map { ": \($0)" } ?? "")") }
                    else { Text("\(member.name) proposes \(Text(change.when).fontWeight(.semibold).foregroundStyle(theme.accent))") }
                }
                .foregroundStyle(theme.dim).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            }
            .frame(minHeight: 32).contentShape(.rect)
        }
        .buttonStyle(.pressable).allowsHitTesting(follow != nil)
    }
}

/// One small sign for whatever may not work about a plan. It says what on a tap, and people can wave it off for everyone.
struct WarningSign: View {
    let warnings: [String]
    var allow: (() -> Void)?
    @State private var isOpen = false
    @Environment(\.theme) private var theme
    var body: some View {
        Button { isOpen = true } label: {
            Image(systemName: "exclamationmark.triangle").font(.subheadline.weight(.medium)).foregroundStyle(theme.warn).frame(width: 34, height: 44).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .popover(isPresented: $isOpen) {
            HStack(alignment: .firstTextBaseline, spacing: 18) {
                Text(warnings.joined(separator: "\n")).foregroundStyle(theme.ink)
                if let allow { Button("That’s fine") { isOpen = false; allow() }.fontWeight(.semibold).foregroundStyle(theme.accent).frame(minHeight: 40).contentShape(.rect).buttonStyle(.pressable) }
            }
            .font(.subheadline).padding(.horizontal, 16).padding(.vertical, 8).frame(minHeight: 44)
            .presentationCompactAdaptation(.popover)
        }
        .accessibilityLabel(warnings.joined(separator: ", "))
        .feedback("PlanWarning", data: warnings.count)
    }
}

/// Everything one person proposes at once, with the taps that settle all of it.
struct ProposedTogether<Words: View>: View {
    let by: String
    let accept: String
    let proposals: [String]
    /// What turning it down covers, when that is more than what accepting takes.
    var all: [String]?
    let room: Room
    @ViewBuilder let words: (Member) -> Words
    @Environment(\.theme) private var theme
    var body: some View {
        let member = room.member(by)
        HStack(spacing: 9) {
            AvatarView(member: member, room: room, size: 22)
            words(member).frame(maxWidth: .infinity, alignment: .leading)
            Button(accept) { withAnimation(Motion.settle) { room.accept(proposals) } }.foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect)
            Button("Turn down", systemImage: "xmark") { withAnimation(Motion.settle) { room.turnDown(all ?? proposals, nil) } }.labelStyle(.iconOnly).fontWeight(.semibold).foregroundStyle(theme.muted).frame(width: 38, height: 44).contentShape(.rect).padding(.trailing, -10)
        }
        .font(.subheadline.weight(.medium)).lineLimit(1).buttonStyle(.pressable)
        .feedback("ProposedTogether", data: (by: member.name, count: proposals.count))
    }
}

// MARK: The pen stroke

extension Text {
    /// Struck out by hand when it appears, as someone would on paper.
    func struck(_ isStruck: Bool, _ color: Color) -> some View { modifier(Struck(isStruck: isStruck, color: color)) }
}
private struct Struck: ViewModifier {
    let isStruck: Bool
    let color: Color
    @State private var drawn = 0.0
    func body(content: Content) -> some View {
        if isStruck {
            content.textRenderer(PenStroke(drawn: drawn, color: color))
                .onAppear { withAnimation(.easeOut(duration: 0.38).delay(0.12)) { drawn = 1 } }
        } else { content }
    }
}
private struct PenStroke: TextRenderer {
    var drawn: Double
    let color: Color
    var animatableData: Double {
        get { drawn }
        set { drawn = newValue }
    }
    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
        let lines = Array(layout), width = lines.reduce(0) { $0 + $1.typographicBounds.width }
        var left = width * drawn
        for line in lines {
            let bounds = line.typographicBounds, rect = bounds.rect
            var words = context
            words.opacity = 1 - 0.4 * drawn
            words.draw(line)
            guard left > 0, bounds.width > 0 else { continue }
            let y = bounds.origin.y - bounds.ascent * 0.32, end = rect.maxX + 4
            var stroke = Path()
            stroke.move(to: CGPoint(x: rect.minX - 3, y: y + 1.5))
            stroke.addCurve(to: CGPoint(x: end, y: y - 1.5), control1: CGPoint(x: rect.minX + rect.width * 0.3, y: y - 3), control2: CGPoint(x: rect.minX + rect.width * 0.62, y: y + 3.5))
            context.stroke(stroke.trimmedPath(from: 0, to: min(1, left / bounds.width)), with: .color(color), style: StrokeStyle(lineWidth: 2, lineCap: .round))
            left -= bounds.width
        }
    }
}

// MARK: Arrows

/// Where the rows are that a move joins: a plan by its id, and a proposal by its own.
struct MoveEnds: PreferenceKey {
    static let defaultValue: [String: Anchor<CGRect>] = [:]
    static func reduce(value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]) { value.merge(nextValue()) { $1 } }
}
extension View {
    func moveEnd(_ id: String, _ isOn: Bool) -> some View { anchorPreference(key: MoveEnds.self, value: .bounds) { isOn ? [id: $0] : [:] } }
}
/// Lines beside the days, from where a plan is to where someone would move it. They run in a gutter of their own, so they cross no words.
struct MoveArrows: View {
    static let gutter = 22.0
    let moves: [LiveDocument.Row.Change]
    let ends: [String: Anchor<CGRect>]
    @Environment(\.theme) private var theme
    var body: some View {
        GeometryReader { area in
            // The longest runs outermost, so lines that go the same way never cross.
            let lines = moves.compactMap { move -> (start: Double, end: Double)? in
                guard let from = move.plan.flatMap({ ends[$0] }), let to = ends[move.id] else { return nil }
                return (area[from].midY, area[to].midY)
            }.sorted { abs($0.end - $0.start) < abs($1.end - $1.start) }
            Canvas { context, size in
                let edge = size.width - Self.gutter + 2, step = min(6, (Self.gutter - 12) / Double(max(1, lines.count)))
                for (i, line) in lines.enumerated() {
                    let x = edge + 8 + step * Double(i), bend = min(8, abs(line.end - line.start) / 2), down = line.end > line.start ? 1.0 : -1
                    var way = Path(), head = Path()
                    way.move(to: CGPoint(x: edge, y: line.start))
                    way.addLine(to: CGPoint(x: x - bend, y: line.start))
                    way.addQuadCurve(to: CGPoint(x: x, y: line.start + bend * down), control: CGPoint(x: x, y: line.start))
                    way.addLine(to: CGPoint(x: x, y: line.end - bend * down))
                    way.addQuadCurve(to: CGPoint(x: x - bend, y: line.end), control: CGPoint(x: x, y: line.end))
                    way.addLine(to: CGPoint(x: edge, y: line.end))
                    head.move(to: CGPoint(x: edge + 6, y: line.end - 5))
                    head.addLine(to: CGPoint(x: edge, y: line.end))
                    head.addLine(to: CGPoint(x: edge + 6, y: line.end + 5))
                    context.stroke(way, with: .color(theme.accent.opacity(0.8)), style: StrokeStyle(lineWidth: 1.6, lineCap: .round, dash: [1, 5]))
                    context.stroke(head, with: .color(theme.accent), style: StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round))
                }
            }
        }
        .allowsHitTesting(false)
    }
}
