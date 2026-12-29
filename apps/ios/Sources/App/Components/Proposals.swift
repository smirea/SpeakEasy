import Core
import Feedback
import SwiftUI

/// No or yes to anything someone else put forward. It looks the same and stands last in its row wherever that is, with yes at the very end.
struct Decide: View {
    let accept: () -> Void
    let reject: () -> Void
    @State private var accepted = 0
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: 0) {
            Button("Turn down", systemImage: "xmark") { withAnimation(Motion.settle) { reject() } }
                .opacity(0.7).frame(width: 38, height: 44).contentShape(.rect)
            Button("Accept", systemImage: "checkmark") { accepted += 1; withAnimation(Motion.settle) { accept() } }
                .foregroundStyle(theme.accent).frame(width: 38, height: 44).contentShape(.rect)
        }
        .labelStyle(.iconOnly).font(.subheadline.weight(.semibold)).buttonStyle(.pressable).fixedSize()
        .sensoryFeedback(.success, trigger: accepted)
        .feedback("Decide")
    }
}
extension Decide {
    init(_ change: LiveDocument.Row.Change, room: Room) { self.init { room.accept([change.id]) } reject: { room.turnDown([change.id], change.name) } }
    init(_ item: ListItem, room: Room, rejected: @escaping () -> Void = {}) { self.init { room.keep(item) } reject: { rejected(); room.dismiss(item) } }
}

/// Yes and no for a row of a list, by the system's own swipes: right accepts, left turns down.
private struct Swipes: ViewModifier {
    let accept: () -> Void
    let reject: () -> Void
    @State private var accepted = 0
    @Environment(\.theme) private var theme
    func body(content: Content) -> some View {
        content
            .swipeActions(edge: .leading) { Button("Accept", systemImage: "checkmark") { accepted += 1; withAnimation(Motion.settle) { accept() } }.tint(theme.accent) }
            .swipeActions(edge: .trailing) { Button("Decline", systemImage: "xmark") { withAnimation(Motion.settle) { reject() } }.tint(theme.danger) }
            .sensoryFeedback(.success, trigger: accepted)
    }
}
extension View {
    func swipes(_ change: LiveDocument.Row.Change, room: Room) -> some View { modifier(Swipes { room.accept([change.id]) } reject: { room.turnDown([change.id], change.name) }) }
    @ViewBuilder func swipes(_ item: ListItem, room: Room, isOn: Bool) -> some View { if isOn { modifier(Swipes { room.keep(item) } reject: { room.dismiss(item) }) } else { self } }
}

/// The end of every suggestion's row: no or yes, and under it whose it is. A row that is swiped has only the name. A tap on the name shows the message it came from, which leads there.
struct Settle: View {
    let change: LiveDocument.Row.Change
    let room: Room
    var isSwiped = false
    @State private var isOpen = false
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .trailing, spacing: 0) {
            if !isSwiped { Decide(change, room: room) }
            if let source = change.source {
                Button { isOpen = true } label: { name }.buttonStyle(.pressable)
                    .popover(isPresented: $isOpen) { message(source) }
                    .accessibilityHint("Shows the message it came from")
            } else { name }
        }
        .feedback("Settle", data: (by: change.by, message: change.source?.seq))
    }
    private var name: some View {
        HStack(spacing: 4) {
            Text(room.member(change.by).name).lineLimit(1).truncationMode(.tail).frame(maxWidth: 84, alignment: .trailing).fixedSize(horizontal: true, vertical: false)
            AvatarView(member: room.member(change.by), room: room, size: 16)
        }
        .font(.caption.weight(.medium)).foregroundStyle(theme.dim)
        .padding(.trailing, 10).frame(minHeight: isSwiped ? 44 : 28, alignment: isSwiped ? .center : .top).contentShape(.rect).padding(.top, isSwiped ? 0 : -6)
        .accessibilityElement(children: .ignore).accessibilityLabel("Suggested by \(room.member(change.by).name)")
    }
    private func message(_ source: LiveDocument.Row.Change.Source) -> some View {
        Button { isOpen = false; openURL(AppLink.message(source.seq, thread: source.thread).url) } label: {
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 7) {
                    AvatarView(member: room.member(source.by), room: room, size: 18)
                    Text(source.from).fontWeight(.semibold)
                }
                Text(source.text).lineLimit(6)
            }
            .font(.subheadline).foregroundStyle(theme.ink).multilineTextAlignment(.leading)
            // A popover asks for its size before it knows its width.
            .frame(width: 270, alignment: .leading).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 16).padding(.vertical, 12).contentShape(.rect)
        }
        .buttonStyle(.pressable).presentationCompactAdaptation(.popover)
        .feedback("SuggestionSource", data: source.seq)
    }
}

/// Something someone proposes on the day it would be, or a plan someone would take off.
struct ProposedStop: View {
    let row: LiveDocument.Row
    let change: LiveDocument.Row.Change
    let room: Room
    let leading: CGFloat
    let trailing: CGFloat
    /// Unless tabs above already say which of several ways it belongs to.
    var showsOption = true
    /// Its number, where a map beside it has its pin.
    var showsPin = false
    /// Its pin was tapped.
    var isActive = false
    /// What to do about its warnings, once it is a plan.
    var allow: (() -> Void)?
    let open: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        let isLeaving = change.kind == .remove
        VStack(alignment: .leading, spacing: 0) {
            Button(action: open) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 10) {
                        words.frame(maxWidth: .infinity, alignment: .leading)
                        if let photo = row.photos?.first {
                            Picture(photo: photo, symbol: "photo", room: room, points: 120)
                                .frame(width: 100, height: 76).saturation(isLeaving ? 0 : 1)
                                .overlay { if !isLeaving { Dashes(color: theme.accent) } }
                                .overlay(alignment: .topTrailing) { badge?.background(tint) }
                                .feedback("ProposalPhoto", data: change.name)
                        } else { badge }
                    }
                    if let note = change.note { Text(note).font(.subheadline).foregroundStyle(theme.dim) }
                }
                .multilineTextAlignment(.leading).padding(.top, 8).contentShape(.rect)
            }
            .buttonStyle(.pressable)
            HStack(spacing: 6) {
                if let item = row.item.flatMap({ room.items[$0] }), item.type != "task" {
                    ItemVote(item: item, room: room, behind: tint)
                }
                Spacer(minLength: 0)
                if !row.warnings.isEmpty { WarningSign(warnings: row.warnings, allow: allow) }
                Settle(change: change, room: room, isSwiped: true).padding(.trailing, -10)
            }
        }
        .frame(minHeight: 54)
        .padding(.leading, leading).padding(.trailing, trailing)
        .background(tint, ignoresSafeAreaEdges: [])
        .swipes(change, room: room)
        .animation(Motion.quick, value: isActive)
        .feedback("ItineraryProposal", data: (name: change.name, kind: change.kind.rawValue, option: change.option))
    }
    private var badge: PinBadge? { showsPin ? row.pin.map { PinBadge(pin: $0, isProposed: row.proposed != nil) } : nil }
    /// Tells it from what is on the plan.
    private var tint: Color { theme.surface.mix(with: theme.accent, by: isActive ? 0.14 : 0.07) }
    private var words: some View {
        let more = [change.from.map { "from \($0)" }, showsOption ? change.option : nil].compactMap(\.self).map { [Inline(kind: .text, text: $0)] }
        let facts = DayStop.facts([row.times] + more + [row.note])
        return VStack(alignment: .leading, spacing: 1) {
            Text(change.name).font(.body.weight(.semibold)).foregroundStyle(theme.ink).struck(change.kind == .remove, theme.danger)
            if !facts.isEmpty { InlineText(items: facts, room: room, font: .footnote).foregroundStyle(theme.dim) }
        }
    }
}

/// What someone would change about a plan, next to who, and why.
struct ChangeLine: View {
    let change: LiveDocument.Row.Change
    let room: Room
    /// Goes to where a move leads, which is where people settle it. Without it they do so here.
    var follow: (() -> Void)?
    /// Away from its day a move says where it comes from too.
    var showsFrom = false
    var isSwiped = false
    @Environment(\.theme) private var theme

    var body: some View {
        let origin = showsFrom ? change.from : nil, arrow = Text(Image(systemName: "arrow.right")).font(.caption.weight(.semibold)).foregroundStyle(theme.accent)
        HStack(spacing: 7) {
            Button { follow?() } label: {
                HStack(spacing: 7) {
                    if follow != nil { AvatarView(member: room.member(change.by), room: room, size: 18) }
                    if change.kind == .move, origin == nil { arrow.accessibilityHidden(true) }
                    VStack(alignment: .leading, spacing: 0) {
                        (origin.map { Text("\(Text($0).fontWeight(.regular).foregroundStyle(theme.dim))  \(arrow)  \(change.when)") } ?? Text(change.when)).fontWeight(.semibold).foregroundStyle(follow == nil ? theme.ink : theme.accent).struck(change.kind == .remove, theme.danger)
                        if follow == nil, let note = change.note { Text(note).foregroundStyle(theme.dim) }
                    }
                    .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: follow == nil ? .infinity : nil, minHeight: 32, alignment: .leading).contentShape(.rect)
            }
            .buttonStyle(.pressable).allowsHitTesting(follow != nil)
            if follow == nil { Settle(change: change, room: room, isSwiped: isSwiped).padding(.trailing, -10) }
        }
        .font(.subheadline)
        .feedback("ProposedChange", data: (name: change.name, kind: change.kind.rawValue))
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
            HStack(spacing: 10) {
                Text(warnings.joined(separator: "\n")).foregroundStyle(theme.ink)
                if let allow { Button("Fine, hide this", systemImage: "checkmark") { isOpen = false; allow() }.labelStyle(.iconOnly).fontWeight(.semibold).foregroundStyle(theme.accent).frame(width: 38, height: 40).contentShape(.rect).buttonStyle(.pressable) }
            }
            .font(.subheadline).padding(.horizontal, 16).padding(.vertical, 8).frame(minHeight: 44)
            .presentationCompactAdaptation(.popover)
        }
        .accessibilityLabel(warnings.joined(separator: ", "))
        .feedback("PlanWarning", data: warnings.count)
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
