import Core
import Feedback
import SwiftUI

/// Messages from oldest to newest, resting at the bottom. New ones push up only while the end is in view.
struct MessageList<Top: View>: View {
    let messages: [Message]
    let outgoing: [Outgoing]
    /// Where unread messages begin.
    var unreadAfter: Int?
    var isThread = false
    let hasEarlier: Bool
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
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static var end: String { "end" }
    private struct Extent: Equatable {
        var isAtEnd: Bool
        var height: CGFloat
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                top
                if hasEarlier {
                    ProgressView().frame(maxWidth: .infinity).padding(.vertical, 18)
                        .onAppear { earlier() }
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
            if next.isAtEnd || isScrolling {
                if isAtEnd != next.isAtEnd { withAnimation(Motion.quick) { isAtEnd = next.isAtEnd } }
            // Rows that settle into their real size must not leave the end behind. Only the person does.
            } else if isAtEnd { position.scrollTo(id: Self.end, anchor: .bottom) }
        }
        .overlay(alignment: .bottom) {
            if !isAtEnd {
                Button("Go to the latest", systemImage: "arrow.down", action: toEnd)
                    .labelStyle(.iconOnly).font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                    .frame(width: 44, height: 44).glassEffect(.regular.interactive(), in: .circle)
                    .buttonStyle(.plain)
                    .padding(.bottom, 10)
                    .transition(.scale(scale: 0.7).combined(with: .opacity))
            }
        }
        .onChange(of: sends) { toEnd() }
        .task(id: target) { if let target { await go(to: target.message) } }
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
        for message in messages {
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
        withAnimation(reduceMotion ? nil : Motion.settle) { position.scrollTo(id: Self.end, anchor: .bottom) }
        isAtEnd = true
    }
    private func earlier() {
        guard !isLoading else { return }
        Task { await load() }
    }
    private func load() async {
        isLoading = true
        do { try await loadEarlier() } catch { room.report(error) }
        // The anchor has to hold until the new rows are laid out.
        try? await Task.sleep(for: .milliseconds(80))
        isLoading = false
    }
    private func jump(_ seq: Int) {
        if messages.contains(where: { $0.seq == seq }) { Task { await go(to: seq) } } else { navigator.show(seq) }
    }
    private func go(to seq: Int) async {
        // Loads back to the message, a page at a time.
        while !messages.contains(where: { $0.seq == seq }) {
            guard !Task.isCancelled else { return }
            if isLoading { try? await Task.sleep(for: .milliseconds(60)); continue }
            guard hasEarlier, let oldest = messages.first?.seq, oldest > seq else { return room.say("Message unavailable.") }
            await load()
            if messages.first?.seq == oldest { return }
        }
        isAtEnd = false
        try? await Task.sleep(for: .milliseconds(60))
        withAnimation(reduceMotion ? nil : Motion.settle) { position.scrollTo(id: "\(seq)", anchor: .center) }
        highlighted = seq
        try? await Task.sleep(for: .seconds(1.3))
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
