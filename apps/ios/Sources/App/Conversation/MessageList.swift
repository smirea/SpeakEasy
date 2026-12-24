import Core
import Feedback
import SwiftUI

/// Messages from oldest to newest, resting at the bottom. New ones push up only while the end is in view.
struct MessageList<Top: View>: View {
    /// Read again on every use: a jump keeps loading history long after the view that started it was replaced.
    let messages: () -> [Message]
    let outgoing: [Outgoing]
    /// Where unread messages begin.
    var unreadAfter: Int?
    var isThread = false
    let hasEarlier: () -> Bool
    let loadEarlier: () async throws -> Void
    let room: Room
    let navigator: Navigator
    let target: Navigator.Jump?
    @Binding var isAtEnd: Bool
    /// Changes when something was sent, which always brings the end into view.
    let sends: Int
    var reply: (Message) -> Void = { _ in }
    var edit: (Message) -> Void = { _ in }
    let draft: (String) -> Void
    @ViewBuilder let top: Top

    @State private var position = ScrollPosition()
    @State private var isLoading = false
    @State private var highlighted: Int?
    @State private var isScrolling = false
    /// On the way to a message. The layout can still be settling, and passing the end then doesn't mean staying there.
    @State private var isJumping = false
    @State private var isEndInView = false
    @State private var isReturning = false
    @State private var isTopVisible = false
    @Environment(\.theme) private var theme

    private static var end: String { "end" }
    private struct Extent: Equatable {
        var isAtEnd: Bool
        var height: CGFloat
    }

    var body: some View {
        ScrollView {
            // Eager stack: SwiftUI's LazyVStack with `.defaultScrollAnchor(.bottom)` mis-estimates contentSize when a
            // row is taller than the viewport and width or insets settle, stranding the viewport on blank space below the end.
            VStack(alignment: .leading, spacing: 0) {
                top
                if hasEarlier() && room.isOffline {
                    Text("Earlier messages show once you’re back online.").font(.footnote).foregroundStyle(theme.muted).frame(maxWidth: .infinity).padding(.vertical, 18)
                } else if hasEarlier() {
                    ProgressView().frame(maxWidth: .infinity).padding(.vertical, 18)
                        .onScrollVisibilityChange { visible in
                            isTopVisible = visible
                            if visible { earlier() }
                        }
                        .accessibilityLabel("Loading earlier messages")
                }
                ForEach(rows) { row in
                    VStack(alignment: .leading, spacing: 0) {
                        if let day = row.day { DayDivider(text: day) }
                        if row.isFirstUnread { DayDivider(text: "New", isNew: true) }
                        MessageRow(message: row.message, item: row.item, isGrouped: row.isGrouped, isThread: isThread, isHighlighted: highlighted == row.message.seq,
                                   room: room, navigator: navigator, reply: reply, edit: edit, draft: draft, jump: jump)
                    }
                    .id(row.id)
                }
                Color.clear.frame(height: 18).id(Self.end)
            }
            .scrollTargetLayout()
        }
        .scrollPosition($position)
        .defaultScrollAnchor(.bottom)
        .defaultScrollAnchor(isThread ? .top : .bottom, for: .alignment)
        .defaultScrollAnchor(isAtEnd || isLoading ? .bottom : .top, for: .sizeChanges)
        .scrollDismissesKeyboard(.interactively)
        .scrollEdgeEffectStyle(.soft, for: .all)
        .onScrollPhaseChange { _, next in isScrolling = next == .interacting || next == .tracking || next == .decelerating }
        .onScrollGeometryChange(for: Extent.self) { geometry in
            Extent(isAtEnd: geometry.contentSize.height + geometry.contentInsets.bottom - geometry.visibleRect.maxY < 60, height: geometry.contentSize.height)
        } action: { _, next in
            if isEndInView != next.isAtEnd { isEndInView = next.isAtEnd }
            guard !isJumping else { return }
            if next.isAtEnd || isScrolling {
                if isAtEnd != next.isAtEnd { withAnimation(Motion.quick) { isAtEnd = next.isAtEnd } }
            // Rows that settle into their real size must not leave the end behind. Only the person does.
            } else if isAtEnd { stayAtEnd() }
        }
        // The bar below can get its height after the first layout, and the scroll view then doesn't always say that it moved.
        .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.bottom } action: { _ in if isAtEnd, !isScrolling, !isJumping { isEndInView = false; stayAtEnd() } }
        .overlay(alignment: .bottomTrailing) {
            if !isAtEnd {
                Button("Go to the latest", systemImage: "arrow.down", action: toEnd)
                    .labelStyle(.iconOnly).font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                    .frame(width: 44, height: 44).glassEffect(.regular.interactive(), in: .circle)
                    .buttonStyle(.plain)
                    .padding(.bottom, 10).padding(.trailing, 14)
                    .transition(.scale(scale: 0.7).combined(with: .opacity))
            }
        }
        .onChange(of: sends) { toEnd() }
        .task(id: target) {
            guard let target else { return }
            await go(to: target.message)
            if !Task.isCancelled { navigator.arrived(target) }
        }
    }

    // MARK: Rows

    private struct Row: Identifiable {
        var id: String
        var message: Message
        var item: Outgoing?
        var isGrouped = false
        var day: String?
        var isFirstUnread = false
    }
    private var rows: [Row] {
        var rows: [Row] = [], previous: Message?
        for message in messages() {
            var row = Row(id: "\(message.seq)", message: message)
            if previous.map({ !Calendar.current.isDate($0.date, inSameDayAs: message.date) }) ?? !isThread { row.day = Format.day(message.date) }
            if let unreadAfter, message.seq > unreadAfter, previous.map({ $0.seq <= unreadAfter }) ?? true { row.isFirstUnread = true }
            row.isGrouped = row.day == nil && !row.isFirstUnread && message.continues(previous)
            rows.append(row)
            previous = message
        }
        for item in outgoing {
            rows.append(Row(id: item.id, message: item.message, item: item, isGrouped: item.message.continues(previous)))
            previous = item.message
        }
        return rows
    }

    // MARK: Moving

    private func toEnd() {
        // By id: scrolling to the edge counts the composer's inset twice.
        withAnimation(Motion.settle) { position.scrollTo(id: Self.end, anchor: .bottom) }
        isAtEnd = true
    }
    /// Scrolls in a later frame, never from the geometry callback itself. Scrolling lays rows out again, which calls back
    /// within the same frame, and a card whose height was still changing kept that going until the app froze.
    private func stayAtEnd() {
        guard !isReturning else { return }
        isReturning = true
        Task {
            try? await Task.sleep(for: .milliseconds(30))
            isReturning = false
            guard isAtEnd, !isEndInView, !isScrolling, !isJumping else { return }
            // Asking for the same place twice does nothing, even when rows grew since. Letting go of it first makes it count.
            position = ScrollPosition()
            await Task.yield()
            position.scrollTo(id: Self.end, anchor: .bottom)
        }
    }
    private func earlier() {
        guard !isLoading else { return }
        Task {
            if await load(), isTopVisible, hasEarlier() { earlier() }
        }
    }
    @discardableResult private func load() async -> Bool {
        isLoading = true
        defer { isLoading = false }
        do { try await loadEarlier() } catch {
            room.report(error)
            return false
        }
        // The anchor has to hold until the new rows are laid out.
        try? await Task.sleep(for: .milliseconds(80))
        return true
    }
    private func jump(_ seq: Int) {
        if messages().contains(where: { $0.seq == seq }) { Task { await go(to: seq) } } else { navigator.show(seq) }
    }
    private func go(to seq: Int) async {
        // Loads back to the message, a page at a time.
        while !messages().contains(where: { $0.seq == seq }) {
            guard !Task.isCancelled else { return }
            if isLoading { try? await Task.sleep(for: .milliseconds(60)); continue }
            guard hasEarlier(), messages().first.map({ $0.seq > seq }) ?? true else { return room.say("Message unavailable.") }
            guard await load() else { return }
        }
        isJumping = true
        isAtEnd = false
        try? await Task.sleep(for: .milliseconds(60))
        withAnimation(Motion.settle) { position.scrollTo(id: "\(seq)", anchor: .center) }
        highlighted = seq
        try? await Task.sleep(for: .milliseconds(400))
        isJumping = false
        if isAtEnd != isEndInView { withAnimation(Motion.quick) { isAtEnd = isEndInView } }
        try? await Task.sleep(for: .seconds(0.9))
        if highlighted == seq { highlighted = nil }
    }
}

private struct DayDivider: View {
    let text: String
    var isNew = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    var body: some View {
        HStack(spacing: 12) {
            Text(text).font(.footnote.weight(.semibold)).foregroundStyle(isNew ? theme.accent : theme.muted)
            Rectangle().fill(isNew ? theme.accent.opacity(0.6) : theme.line).frame(height: 1)
        }
        .padding(.horizontal, margin)
        .padding(.top, 22).padding(.bottom, 6)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        .feedback(self)
    }
}
