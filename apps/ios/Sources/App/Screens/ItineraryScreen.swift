import Core
import CoreTransferable
import Feedback
import SwiftUI

/// Everyone's plan for the trip, day by day: where they are, where they sleep and what is on. What is only planned drags freely
/// between days, and what is booked asks first.
struct ItineraryScreen: View {
    let room: Room
    let navigator: Navigator
    @State private var isEditing = false
    @State private var highlighted: String?
    @State private var hasOpened = false
    /// The day being read, which the map beside the days shows.
    @State private var read: String?
    /// The day whose inline map is open on a narrow screen.
    @State private var mappedDay: String?
    /// The item whose pin was tapped.
    @State private var active: String?
    /// The option being looked at, for each choice between several.
    @State private var options: [String: String] = [:]
    @Environment(\.theme) private var theme
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.paneWidth) private var width
    @Environment(\.pageMargin) private var margin

    var body: some View {
        let beside = width >= 760 ? mapped : nil
        HStack(spacing: 2) {
            let share = beside == nil ? width : max(410, width * 0.46)
            days(hasMapBeside: beside != nil).environment(\.pageMargin, width >= 700 ? 20 : margin).environment(\.paneWidth, share).frame(maxWidth: beside == nil ? .infinity : share)
            if let beside { let places = places(beside); PinMap(pins: DaysBlock.pins(places, theme), active: $active, roams: true, card: DaysBlock.card(places, room, theme)).ignoresSafeArea(edges: .bottom) }
        }
        .background(theme.surface)
        .modifier(SpokenTitle("Itinerary"))
        .toolbar {
            ToolbarItem(placement: hasSideBar ? .bottomBar : .primaryAction) {
                Button("Add to the itinerary", systemImage: "plus") { navigator.sheet = .plan(item: nil, plan: nil, date: room.trip?.dates?.start) }
            }
        }
        .feedback(self)
    }
    /// The day being read, or the closest one with places on it.
    private var mapped: ItineraryView.Day? {
        guard !room.isOffline, let days = room.itinerary?.days, let place = days.firstIndex(where: { $0.date == read }) ?? (days.isEmpty ? nil : 0) else { return nil }
        let isPlaced = { (day: ItineraryView.Day) in places(day).contains { $0.pin != nil } }
        return days[...place].last(where: isPlaced) ?? days[place...].first(where: isPlaced)
    }
    /// What belongs to the options people aren't looking at, also where it would change a plan.
    private var hidden: Set<String> {
        Set((room.itinerary?.days ?? []).flatMap(\.choices).flatMap { choice in choice.options.filter { $0.id != option(choice)?.id }.flatMap(\.proposals) })
    }
    private func places(_ day: ItineraryView.Day) -> [LiveDocument.Row] { day.places(without: hidden, in: room) }
    private func days(hasMapBeside: Bool) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                if let view = room.itinerary {
                    TimelineView(.everyMinute) { _ in
                        let moment = room.moment()
                        let lanes = view.lanes
                        let dayMargin = width >= 700 ? 20.0 : margin
                        let share = hasMapBeside ? max(410, width * 0.46) : width
                        let hidden = hidden
                        let moves = view.days.flatMap(\.rows).compactMap(\.shown.proposed).filter { $0.kind == .move && !hidden.contains($0.id) }, gutter = moves.isEmpty ? 0 : MoveArrows.gutter, shift = moves.isEmpty ? 0 : min(16, margin)
                        let pinnedStay = hasMapBeside ? mapped : view.days.first { $0.date == mappedDay }
                        VStack(alignment: .leading, spacing: 0) {
                            TravelDates(view: view, room: room, isEditing: $isEditing)
                            if !view.days.isEmpty {
                                Ribbon(view: view, open: open, drop: drop) { day in withAnimation(Motion.settle) { proxy.scrollTo(Self.dayScrollID(day), anchor: .top) } }
                            }
                            TimelineLayout(usedLanes: view.days.map(\.usedLanes), margin: dayMargin) {
                                ForEach(Array(lanes.enumerated()), id: \.offset) { laneIndex, lane in
                                    ForEach(lane.bars) { bar in
                                        let stayPin = pinnedStay?.stayPins.first { $0.item == bar.item }?.pin
                                        VerticalBar(bar: bar, pin: stayPin, isHighlighted: highlighted == bar.item, open: open)
                                            .layoutValue(key: TimelineSlotKey.self, value: .bar(lane: laneIndex, from: bar.from, to: bar.to))
                                    }
                                }
                                ForEach(Array(view.days.enumerated()), id: \.element.id) { dayIndex, day in
                                    let railOffset = TimelineLayout.dayOffset(lanes: day.usedLanes, margin: dayMargin)
                                    DaySection(day: day, next: moment?.next, highlighted: highlighted, hasMapBeside: hasMapBeside, hasRail: day.usedLanes > 0, room: room, navigator: navigator, mappedDay: $mappedDay, active: $active, options: $options, hidden: hidden, open: open, drop: drop, follow: { id in withAnimation(Motion.settle) { proxy.scrollTo(id, anchor: .center) } }) {
                                        navigator.sheet = .plan(item: nil, plan: nil, date: day.date)
                                    }
                                    // The lines take the place of the margin, so the rows lose next to nothing to them.
                                    .environment(\.pageMargin, margin - shift)
                                    .padding(.leading, day.usedLanes > 0 ? 0 : shift).padding(.trailing, gutter)
                                    .environment(\.paneWidth, max(0, share - railOffset - gutter))
                                    .onGeometryChange(for: Bool.self) { area in
                                        let frame = area.frame(in: .scrollView)
                                        return frame.minY < 170 && frame.maxY > 170
                                    } action: { if $0 { read = day.date } }
                                    .layoutValue(key: TimelineSlotKey.self, value: .day(dayIndex))
                                }
                            }
                            .overlayPreferenceValue(MoveEnds.self) { ends in if !moves.isEmpty { MoveArrows(moves: moves, ends: ends) } }
                            if !view.waiting.isEmpty { NotScheduled(rows: view.waiting, highlighted: highlighted, room: room) }
                            if !view.changes.isEmpty { Changes(changes: view.changes, of: "itinerary", room: room) }
                        }
                        .padding(.bottom, 60)
                        .animation(Motion.settle, value: view)
                    }
                }
            }
            .task(id: navigator.itineraryTarget) { await show(navigator.itineraryTarget, proxy) }
        }
        .swipeActionsContainer()
        .scrollEdgeEffectStyle(.soft, for: .top)
    }

    private func option(_ choice: ItineraryView.Choice) -> ItineraryView.Choice.Option? { choice.options.first { $0.name == options[choice.id] } ?? choice.options.first }
    private func open(_ item: String, _ plan: String) { navigator.sheet = .item(item, plan: plan) }
    private func drop(_ moved: Moved, _ date: String) {
        guard let item = room.trip?.item(moved.item)?.item else { return }
        let plan = item.plans?.first { $0.id == moved.plan }
        // Someone may have taken it off while it was in the air.
        guard moved.plan == nil || plan != nil, plan?.date != date else { return }
        room.move(item, plan: plan, to: date)
    }
    /// Distinct from the calendar strip's cell IDs so `ScrollViewReader` always scrolls the day list.
    static func dayScrollID(_ date: String) -> String { "day:\(date)" }

    /// Opens at what a link names, or at today while the trip is under way. Once, so a sync never moves the page.
    private func show(_ target: String?, _ proxy: ScrollViewProxy) async {
        guard let view = room.itinerary else { return }
        defer { hasOpened = true }
        guard let target else {
            if !hasOpened, let today = view.days.first(where: \.isToday), today != view.days.first { proxy.scrollTo(Self.dayScrollID(today.date), anchor: .top) }
            return
        }
        highlighted = target
        // Unfolds "Not scheduled" when it is there, so there is something to scroll to.
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        let row = view.days.lazy.flatMap(\.rows).first { $0.item == target || $0.rivals.contains { $0.item == target } }
        let span = view.lanes.lazy.flatMap(\.bars).first { $0.item == target }
        let day = span.flatMap { view.days.indices.contains(Int($0.from)) ? view.days[Int($0.from)] : nil }
        withAnimation(Motion.settle) { proxy.scrollTo(row?.id ?? day.map { Self.dayScrollID($0.date) } ?? target, anchor: row == nil && day != nil ? .top : .center) }
        try? await Task.sleep(for: .seconds(1.4))
        if highlighted == target { highlighted = nil }
        // So a link to the same thing goes there again.
        if navigator.itineraryTarget == target { navigator.itineraryTarget = nil }
    }
}

private extension ItineraryView.Row {
    /// Whether it has a line while some proposals are out of sight.
    func isShown(without hidden: Set<String>) -> Bool {
        if isExtra == true { return shown.changes?.contains { !hidden.contains($0.id) } == true }
        return shown.proposed.map { !hidden.contains($0.id) } ?? true
    }
}
private extension ItineraryView.Day {
    /// What its map has pins for. A card finds its own facts, so it has the description in place of what the line says.
    func places(without hidden: Set<String>, in room: Room) -> [LiveDocument.Row] {
        rows.filter { $0.isShown(without: hidden) }.map { row in
            var place = row.shown
            place.note = []
            let item = place.item.flatMap { room.items[$0] }
            place.summary = item?.summary ?? item?.compactDescription
            return place
        } + stayPins
    }
}

/// What a drag carries: a plan on its way to another day, or something that isn't scheduled yet.
private struct Moved: Codable, Transferable {
    var item: String
    var plan: String?
    static var transferRepresentation: some TransferRepresentation { CodableRepresentation(contentType: .json) }
}

private struct TravelDates: View {
    let view: ItineraryView
    let room: Room
    @Binding var isEditing: Bool
    @State private var start = ""
    @State private var end = ""
    @State private var startTime: String?
    @State private var endTime: String?
    @State private var isSaving = false
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                Text(view.dates?.title ?? (view.total > 0 ? "No travel dates yet" : "When are you going?")).font(theme.title(30, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                Button(isEditing ? "Cancel" : view.dates == nil ? "Set dates" : "Change") {
                    start = view.dates?.start ?? view.days.first?.date ?? Date.now.day
                    end = view.dates?.end ?? view.days.last?.date ?? Date.now.adding(days: 7).day
                    (startTime, endTime) = (view.dates?.startTime, view.dates?.endTime)
                    withAnimation(Motion.settle) { isEditing.toggle() }
                }
                .font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect).buttonStyle(.pressable)
            }
            if !summary.isEmpty { Text(summary).font(.subheadline).foregroundStyle(theme.muted) }
            if isEditing {
                VStack(spacing: 0) {
                    DayField(title: "From", day: $start, time: $startTime, suggestion: "09:00")
                    DayField(title: "To", day: $end, earliest: start, time: $endTime, suggestion: "18:00")
                    Button("Save", action: save).buttonStyle(.prominent).disabled(isSaving || isBackwards).padding(.top, 18)
                }
                .frame(maxWidth: 420)
                .onChange(of: start) { if end < start { end = start } }
                .transition(.opacity)
            }
        }
        .modifier(PagePadding())
        .padding(.bottom, 4)
        .feedback("TravelDates", data: view.dates?.title)
    }
    private var summary: String {
        [view.dates?.length, view.total > 0 ? "\(view.total) planned, \(view.confirmed) booked" : nil]
            .compactMap(\.self).joined(separator: " · ")
    }
    private var isBackwards: Bool {
        if let startTime, let endTime, end == start { return endTime < startTime }
        return end < start
    }
    private func save() {
        isSaving = true
        var dates: [String: JSON] = ["start": .string(start), "end": .string(end)]
        if let startTime { dates["startTime"] = .string(startTime) }
        if let endTime { dates["endTime"] = .string(endTime) }
        Task {
            if await room.updateLists(["op": "set-dates", "dates": .object(dates)]).value { withAnimation(Motion.settle) { isEditing = false } }
            isSaving = false
        }
    }
}

/// The whole trip in one strip: each day with what is on, over the cities and stays that cover it.
private struct Ribbon: View {
    let view: ItineraryView
    let open: (String, String) -> Void
    let drop: (Moved, String) -> Void
    let jump: (String) -> Void
    @State private var over: String?
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    private static let step = 48.0

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 0) { ForEach(view.days, content: cell) }
                    ForEach(Array(view.lanes.enumerated()), id: \.offset) { _, track in lane(track.bars) }
                }
                .padding(.horizontal, margin).padding(.vertical, 6)
            }
            .scrollIndicators(.hidden)
            // Ends with the pane. It would otherwise run on beneath Duo's side bar and clock.
            .clipped()
            .onAppear { if let today = view.days.first(where: \.isToday) { proxy.scrollTo(today.id, anchor: .center) } }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Days")
        .feedback("ItineraryOverview", data: (days: view.days.count, lanes: view.lanes.count))
    }
    private func cell(_ day: ItineraryView.Day) -> some View {
        Button { jump(day.date) } label: {
            VStack(spacing: 2) {
                Text(day.weekday).font(.caption2).foregroundStyle(theme.muted)
                Text("\(day.day)").font(.body.weight(day.isToday ? .bold : .medium)).monospacedDigit().foregroundStyle(day.isToday ? theme.accent : day.outside ? theme.muted : theme.ink)
                HStack(spacing: 3) {
                    ForEach(Array(day.marks.enumerated()), id: \.offset) { _, confirmed in
                        Circle().fill(confirmed ? theme.accent : .clear).stroke(confirmed ? theme.accent : theme.muted, lineWidth: 1).frame(width: 5, height: 5)
                    }
                    if day.isProposed { Circle().fill(theme.accent.opacity(0.5)).frame(width: 5, height: 5) }
                }
                .frame(height: 8)
            }
            .frame(width: Self.step, height: 56)
            .background(over == day.date ? theme.accentSoft : .clear)
            .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityLabel("\(day.weekday) \(day.month) \(day.day), \(day.marks.count) scheduled")
        .id(day.id)
        .dropDestination(for: Moved.self) { moved, _ in
            moved.forEach { drop($0, day.date) }
            return !moved.isEmpty
        } isTargeted: { isOver in withAnimation(Motion.quick) { over = isOver ? day.date : over == day.date ? nil : over } }
    }
    private func lane(_ bars: [ItineraryView.Bar]) -> some View {
        ZStack(alignment: .topLeading) {
            Color.clear.frame(width: Self.step * Double(view.days.count), height: 26)
            ForEach(bars) { bar in
                Button { open(bar.item, bar.plan) } label: {
                    HStack(spacing: 4) {
                        Text(bar.name).lineLimit(1)
                        if bar.others > 0 { Text("+\(bar.others)").foregroundStyle(theme.muted) }
                    }
                    .font(.caption.weight(.medium)).foregroundStyle(bar.confirmed ? theme.accent : theme.dim)
                    .padding(.horizontal, 7)
                    .frame(width: Self.step * (bar.to - bar.from) - 3, height: 26, alignment: .leading)
                    .background(bar.confirmed ? theme.accentSoft : theme.soft)
                    .overlay(alignment: .leading) { Rectangle().fill(bar.confirmed ? theme.accent : theme.edge).frame(width: 2) }
                    .contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .offset(x: Self.step * bar.from)
                .accessibilityLabel("\(bar.label): \(bar.name), \(bar.confirmed ? "booked" : "planned")")
                .feedback("ItineraryBar", data: bar.name)
            }
        }
    }
}

private enum TimelineSlot: Equatable, Sendable {
    case day(Int)
    case bar(lane: Int, from: Double, to: Double)
}

nonisolated private struct TimelineSlotKey: LayoutValueKey {
    static let defaultValue: TimelineSlot? = nil
}

/// Aligns vertical multi-day bars (stays, cities, multi-day plans) along the left edge of the days they span,
/// indenting each day only past the lanes that actually cover it. They start at the edge of the pane, and one fits in the page margin.
nonisolated private struct TimelineLayout: Layout {
    let usedLanes: [Int]
    let margin: CGFloat
    private static let barWidth: CGFloat = 17
    private static let laneGap: CGFloat = 2
    private static let railGap: CGFloat = 3
    private static let barInset: CGFloat = 3

    static func dayOffset(lanes: Int, margin: CGFloat) -> CGFloat {
        lanes > 0 ? max(margin, CGFloat(lanes) * barWidth + CGFloat(lanes - 1) * laneGap + railGap) : 0
    }

    private func dayX(for index: Int) -> CGFloat {
        Self.dayOffset(lanes: usedLanes.indices.contains(index) ? usedLanes[index] : 0, margin: margin)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let totalWidth = proposal.width ?? 0
        var height: CGFloat = 0
        for subview in subviews {
            if case let .day(index) = subview[TimelineSlotKey.self] {
                let contentWidth = max(0, totalWidth - dayX(for: index))
                height += subview.sizeThatFits(ProposedViewSize(width: contentWidth, height: nil)).height
            }
        }
        return CGSize(width: totalWidth, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var frames: [Int: (minY: CGFloat, maxY: CGFloat)] = [:]
        var y = bounds.minY
        for subview in subviews {
            if case let .day(index) = subview[TimelineSlotKey.self] {
                let offset = dayX(for: index)
                let contentWidth = max(0, bounds.width - offset)
                let size = subview.sizeThatFits(ProposedViewSize(width: contentWidth, height: nil))
                subview.place(at: CGPoint(x: bounds.minX + offset, y: y), proposal: ProposedViewSize(width: contentWidth, height: size.height))
                frames[index] = (y, y + size.height)
                y += size.height
            }
        }
        for subview in subviews {
            if case let .bar(lane, from, to) = subview[TimelineSlotKey.self],
               let start = frames[Int(from)], let end = frames[Int(to.rounded(.up)) - 1] {
                let x = bounds.minX + CGFloat(lane) * (Self.barWidth + Self.laneGap)
                // A bar can start or end halfway through a day.
                let top = (from == from.rounded() ? start.minY : (start.minY + start.maxY) / 2) + Self.barInset
                let bottom = (to == to.rounded() ? end.maxY : (end.minY + end.maxY) / 2) - Self.barInset
                let height = max(0, bottom - top)
                subview.place(at: CGPoint(x: x, y: top), proposal: ProposedViewSize(width: Self.barWidth, height: height))
            }
        }
    }
}

private struct VerticalBar: View {
    let bar: ItineraryView.Bar
    let pin: String?
    let isHighlighted: Bool
    let open: (String, String) -> Void
    /// How much of the bar is scrolled out of sight at either end.
    nonisolated private struct Hidden: Equatable, Sendable { var top: CGFloat = 0, bottom: CGFloat = 0 }
    @State private var hidden = Hidden()
    @State private var nameLength: CGFloat = 0
    @Environment(\.theme) private var theme

    var body: some View {
        Button { open(bar.item, bar.plan) } label: {
            GeometryReader { geo in
                let width = geo.size.width, height = geo.size.height, inset = 8.0, pinLength = pin == nil ? 0.0 : 21
                let limit = max(0, height - inset * 2 - pinLength), total = pinLength + nameLength
                // In the middle of its bar, or as close to it as the part in sight allows.
                let top = max(inset, min(height - inset - total, max(hidden.top + inset, min(height - hidden.bottom - inset - total, (height - total) / 2))))
                if let pin {
                    Text(pin).font(.caption2.weight(.bold)).monospacedDigit().foregroundStyle(theme.accentInk)
                        .frame(minWidth: 17, minHeight: 17).background(theme.accent)
                        .position(x: width / 2, y: top + 8.5)
                }
                HStack(spacing: 4) {
                    Text(bar.name).lineLimit(1)
                    if bar.others > 0 { Text("+\(bar.others)").foregroundStyle(theme.muted) }
                }
                .font(.caption.weight(.medium))
                .foregroundStyle(bar.confirmed ? theme.accent : bar.kind == "city" ? theme.muted : theme.dim)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { nameLength = $0 }
                .frame(width: limit, height: width)
                .rotationEffect(.degrees(-90))
                .position(x: width / 2, y: top + pinLength + nameLength / 2)
            }
            .background(bar.confirmed ? theme.accentSoft : theme.soft.opacity(bar.kind == "city" ? 0.65 : 1))
            .overlay(alignment: .leading) { Rectangle().fill(bar.confirmed || isHighlighted ? theme.accent : theme.edge).frame(width: 2) }
            .clipped()
            .contentShape(.rect)
            .onGeometryChange(for: Hidden.self) { proxy in
                Hidden(top: max(0, floor(-proxy.frame(in: .scrollView).minY)), bottom: max(0, floor(proxy.size.height - (proxy.bounds(of: .scrollView)?.maxY ?? proxy.size.height))))
            } action: { hidden = $0 }
        }
        .buttonStyle(.pressable)
        .accessibilityLabel("\(bar.label): \(bar.name), \(bar.confirmed ? "booked" : "planned")")
        .feedback("ItinerarySpan", data: (name: bar.name, kind: bar.kind, confirmed: bar.confirmed))
    }
}

private struct DaySection: View {
    let day: ItineraryView.Day
    let next: ItineraryMoment.Next?
    let highlighted: String?
    let hasMapBeside: Bool
    let hasRail: Bool
    let room: Room
    let navigator: Navigator
    @Binding var mappedDay: String?
    @Binding var active: String?
    @Binding var options: [String: String]
    /// The proposals of the options nobody picked. A choice stands on its first day and can cover several.
    let hidden: Set<String>
    let open: (String, String) -> Void
    let drop: (Moved, String) -> Void
    let follow: (String) -> Void
    let add: () -> Void
    @State private var isOver = false
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var width
    @Environment(\.pageMargin) private var margin

    var body: some View {
        let hasMap = mappedDay == day.date
        let leading = hasRail ? 0.0 : margin
        let places = day.places(without: hidden, in: room), pins = hasMapBeside || room.isOffline ? [] : DaysBlock.pins(places, theme)
        let hasPins = hasMapBeside || hasMap && pins.count > 1
        let isEmpty = day.rows.isEmpty && !(day.isToday && next?.day == day.date)
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 8) {
                // Everything there is to say about the day itself stands in one line, which wraps only when it must.
                FlowLayout(spacing: 8) {
                    Text("\(day.isToday ? "Today" : day.weekday), \(day.month) \(day.day)").fontWeight(.semibold).monospacedDigit().foregroundStyle(day.isToday ? theme.accent : theme.ink).frame(height: 24)
                    Group {
                        if day.outside { Text("Outside the travel dates").foregroundStyle(theme.warn) }
                    }
                    // One height, so words of either size stand on one line.
                    .font(.subheadline).foregroundStyle(theme.muted).frame(height: 24)
                }
                // Its first line stands level with the buttons.
                .padding(.vertical, 8).frame(maxWidth: .infinity, alignment: .leading)
                if pins.count > 1 {
                    Button(hasMap ? "Hide map" : "Map") { withAnimation(Motion.settle) { mappedDay = hasMap ? nil : day.date } }
                        .font(.subheadline.weight(.medium)).foregroundStyle(theme.accent).frame(minWidth: 40, minHeight: 40).contentShape(.rect).buttonStyle(.pressable).fixedSize()
                }
                Button("Add to \(day.month) \(day.day)", systemImage: "plus", action: add)
                    .labelStyle(.iconOnly).font(.body.weight(.medium)).foregroundStyle(theme.muted).frame(width: 36, height: 40, alignment: .trailing).contentShape(.rect).buttonStyle(.pressable)
            }
            .accessibilityElement(children: .contain)
            .padding(.leading, leading).padding(.trailing, margin)
            if hasMap, pins.count > 1 { PinMap(pins: pins, active: $active, card: DaysBlock.card(places, room, theme)).frame(height: min(300, max(210, width * 0.54))).padding(.bottom, 2) }
            VStack(alignment: .leading, spacing: 2) {
                if let next, next.day == day.date, !day.rows.contains(where: { $0.id == next.row }) { lead(next, leading: leading) }
                // What started yesterday and leads the day needs no second line.
                ForEach(day.choices) { choice in
                    if let chosen = option(choice) {
                        HStack(spacing: 9) {
                            ScrollView(.horizontal) { HStack(spacing: 16) { ForEach(choice.options) { way($0, of: choice, isChosen: $0.id == chosen.id) } } }.scrollIndicators(.hidden)
                            Decide { room.accept(chosen.proposals) } reject: { room.turnDown(chosen.proposals, nil) }.padding(.trailing, -10)
                        }
                        .font(.subheadline.weight(.medium)).lineLimit(1).buttonStyle(.pressable)
                        .padding(.leading, leading).padding(.trailing, margin)
                        .feedback("ProposalOptions", data: choice.options.map(\.name))
                    }
                }
                ForEach(day.rows.filter { row in row.isShown(without: hidden) && next.map { $0.day != day.date || $0.row == row.id || !row.quiet || row.plan != $0.plan } ?? true }) { row in
                    if let change = row.shown.proposed {
                        ProposedStop(row: row.shown, change: change, room: room, leading: leading, trailing: margin, showsOption: false, showsPin: hasPins, isActive: active == row.item && row.shown.pin != nil) { open(row.item, "") }
                            .background(highlighted == row.item ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
                            .moveEnd(change.id, change.kind == .move).id(row.id)
                    } else { PlanRow(row: withShownChanges(row), next: next.flatMap { $0.row == row.id ? $0 : nil }, highlighted: highlighted, showsPin: hasPins, leading: leading, active: active, room: room, navigator: navigator, open: open, follow: follow).id(row.id) }
                }
            }
        }
        .padding(.bottom, isEmpty ? 2 : 12)
        .opacity(day.isPast ? 0.6 : 1)
        .background(isOver ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
        .contentShape(.rect)
        .dropDestination(for: Moved.self) { moved, _ in
            moved.forEach { drop($0, day.date) }
            return !moved.isEmpty
        } isTargeted: { over in withAnimation(Motion.quick) { isOver = over } }
        .id(ItineraryScreen.dayScrollID(day.date))
        .feedback("ItineraryDay", data: (date: day.date, rows: day.rows.count))
    }
    private func option(_ choice: ItineraryView.Choice) -> ItineraryView.Choice.Option? { choice.options.first { $0.name == options[choice.id] } ?? choice.options.first }
    private func way(_ option: ItineraryView.Choice.Option, of choice: ItineraryView.Choice, isChosen: Bool) -> some View {
        Button(option.name) { withAnimation(Motion.quick) { options[choice.id] = option.name } }
            .foregroundStyle(isChosen ? theme.ink : theme.muted).frame(minHeight: 44).contentShape(.rect)
            .overlay(alignment: .bottom) { Rectangle().fill(isChosen ? theme.accent : .clear).frame(height: 2).padding(.bottom, 5) }
    }
    private func withShownChanges(_ row: ItineraryView.Row) -> ItineraryView.Row {
        var row = row
        row.shown.changes?.removeAll { hidden.contains($0.id) }
        return row
    }
    private func lead(_ next: ItineraryMoment.Next, leading: CGFloat, pin: String? = nil) -> some View {
        NextUp(next: next, leading: leading, pin: pin, room: room, navigator: navigator) { if let item = next.shown.item { open(item, next.plan) } }
    }
}

/// While people are away: where to be next, and the booking to show at the door.
private struct NextUp: View {
    let next: ItineraryMoment.Next
    let leading: CGFloat
    var pin: String? = nil
    let room: Room
    let navigator: Navigator
    let open: () -> Void
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        let hasPicture = next.shown.photos?.isEmpty == false
        VStack(alignment: .leading, spacing: 0) {
            if hasPicture { ItemCover(row: next.shown, room: room, words: .name, points: 640, inset: margin, showsGroup: false).frame(height: 176) }
            VStack(alignment: .leading, spacing: 1) {
                Button(action: open) {
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text("\(Text(next.soon).foregroundStyle(theme.accent))  \(next.when)\(Text(next.length.map { " (\($0))" } ?? "").italic().fontWeight(.regular))").font(.title3.weight(.semibold)).monospacedDigit().foregroundStyle(theme.ink).contentTransition(.numericText()).fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: 0)
                            if let pin {
                                PinBadge(pin: pin)
                            }
                        }
                        if !hasPicture { Text(next.shown.name).font(.headline).foregroundStyle(theme.ink) }
                        if !next.shown.note.isEmpty { InlineText(items: next.shown.note, room: room, font: .subheadline).foregroundStyle(theme.dim) }
                    }
                    .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(.rect)
                }
                .buttonStyle(.pressable)
                ForEach(next.shown.warnings, id: \.self) { Text($0).foregroundStyle(theme.warn) }
                if let ref = next.ref { BookingNumber(ref: ref, room: room) }
                if let info = next.info { RichText(blocks: info, room: room, scope: next.plan).padding(.bottom, 4) }
            }
            .font(.subheadline).padding(.leading, leading).padding(.trailing, margin).padding(.top, hasPicture ? 8 : 0).padding(.bottom, 4)
            if let item = next.shown.item.flatMap({ room.items[$0] }), item.refs?.isEmpty == false { ItemRefs(item: item, room: room, navigator: navigator) }
        }
        .feedback("NextUp", data: next.when)
    }
}

/// One line of a day. Holding it picks it up, and tapping it opens it.
private struct PlanRow: View {
    let row: ItineraryView.Row
    /// What to say large when it is next.
    var next: ItineraryMoment.Next?
    let highlighted: String?
    var showsPin = false
    let leading: CGFloat
    let active: String?
    let room: Room
    let navigator: Navigator
    let open: (String, String) -> Void
    var follow: (String) -> Void = { _ in }
    var isOption = false
    @State private var showsOthers = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Group { if row.movable && !isOption { line.draggable(Moved(item: row.item, plan: row.plan)) } else { line } }
                .moveEnd(row.plan, !row.shown.moves.isEmpty)
            // What is next keeps its large card, so taking it off is settled below.
            if next != nil, let change = row.shown.settled { ChangeLine(change: change, room: room).padding(.leading, leading).padding(.trailing, margin) }
            ForEach(row.shown.moves) { change in
                ChangeLine(change: change, room: room) { follow(change.id) }.padding(.leading, leading).padding(.trailing, margin)
            }
            if !row.rivals.isEmpty {
                Button("\(row.rivals.count) other option\(row.rivals.count == 1 ? "" : "s")") { withAnimation(Motion.settle) { showsOthers.toggle() } }
                    .font(.subheadline).foregroundStyle(theme.accent).padding(.leading, leading).padding(.trailing, margin).frame(minHeight: 36).contentShape(.rect).buttonStyle(.pressable)
                    .accessibilityValue(isUnfolded ? "Open" : "Folded")
                if isUnfolded { ForEach(row.rivals) { PlanRow(row: $0, highlighted: highlighted, leading: leading, active: active, room: room, navigator: navigator, open: open, isOption: true) } }
            }
        }
    }
    private var isUnfolded: Bool { showsOthers || row.rivals.contains { $0.item == highlighted } }
    @ViewBuilder private var line: some View {
        if let next { NextUp(next: next, leading: leading, pin: showsPin ? row.shown.pin : nil, room: room, navigator: navigator) { open(row.item, row.plan) } }
        else if let change = row.shown.settled {
            ProposedStop(row: row.shown, change: change, room: room, leading: leading, trailing: margin, showsPin: showsPin, isActive: active == row.item, allow: allow) { open(row.item, row.plan) }
                .background(highlighted == row.item ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
        } else { stop }
    }
    private func allow() { withAnimation(Motion.quick) { room.allow(row.item, plan: row.plan, row.unsure) } }
    private var stop: some View {
        DayStop(row: row.shown, room: room, margin: leading + (isOption ? 20 : 0), trailingMargin: margin, showsPin: showsPin, isActive: active == row.item, isQuiet: row.quiet, allow: allow) { open(row.item, row.plan) }
            .background(highlighted == row.item ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
            .animation(.easeOut(duration: 0.4), value: highlighted)
            .feedback("ItineraryPlan", data: (name: row.name, confirmed: row.confirmed, warnings: row.shown.warnings))
    }
}

/// Lists' picks and ideas that have no day yet.
private struct NotScheduled: View {
    let rows: [LiveDocument.Row]
    let highlighted: String?
    let room: Room
    @State private var isOpen: Bool
    @State private var showsAll = false
    /// The order when the screen opened, so a vote moves nothing. What starts waiting later follows at the end.
    @State private var found: [String]
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var width
    @Environment(\.openURL) private var openURL
    private static let limit = 12

    init(rows: [LiveDocument.Row], highlighted: String?, room: Room) {
        (self.rows, self.highlighted, self.room) = (rows, highlighted, room)
        _found = State(initialValue: rows.map(\.id))
        _isOpen = State(initialValue: Store.read("itinerary-waiting:\(room.space.id)") ?? true)
    }
    var body: some View {
        let names = rows.contains { $0.item == highlighted }, order = found + rows.map(\.id).filter { !found.contains($0) }
        VStack(alignment: .leading, spacing: 0) {
            Fold(title: "Not scheduled", count: rows.count, isOpen: isOpen) { fold(!isOpen) }
            if isOpen {
                let isTask = { (row: LiveDocument.Row) in room.items[row.id]?.type == "task" }
                // The same cards as on the lists. A task needs only a line.
                let kept = order.compactMap { id in rows.first { $0.id == id } }
                let shown = showsAll ? kept : Array(kept.prefix(Self.limit))
                Columns(count: max(2, Int(width / 250)), height: width >= 620 ? 260 : 220, below: 2) {
                    ForEach(shown.filter { !isTask($0) }) { row in held(row) { ItemCard(row: row, room: room) } }
                }
                Columns(count: max(1, Int(width / 330))) {
                    ForEach(shown.filter(isTask)) { row in held(row) { line(row) } }
                }
                .padding(.top, 2)
                if rows.count > Self.limit {
                    Button(showsAll ? "Show fewer" : "Show all \(rows.count)") { withAnimation(Motion.settle) { showsAll.toggle() } }.fontWeight(.medium).foregroundStyle(theme.accent).buttonStyle(RowStyle())
                }
            }
        }
        .onChange(of: names, initial: true) { if names { showsAll = true; fold(true) } }
        .onChange(of: order) { found = order }
        .feedback(self)
    }
    private func held(_ row: LiveDocument.Row, @ViewBuilder _ content: () -> some View) -> some View {
        content().background(highlighted == row.item ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
            .overlay { if highlighted == row.item { Rectangle().strokeBorder(theme.accent, lineWidth: 2) } }
            .draggable(Moved(item: row.id))
            .feedback("WaitingItem", data: row.name)
            .id(row.id)
    }
    private func line(_ row: LiveDocument.Row) -> some View {
        HStack(spacing: 12) {
            Button { openURL(AppLink.item(row.id).url) } label: {
                HStack(spacing: 12) {
                    Image(systemName: row.symbol ?? "mappin.and.ellipse").font(.subheadline).foregroundStyle(theme.muted).frame(width: 20).accessibilityHidden(true)
                    Text("\(Text(row.name).fontWeight(.medium).foregroundStyle(theme.ink))  \((Text.facts(row.lead?.facts ?? []) ?? Text("")).font(.footnote))").multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    if let price = row.lead?.price { Text(price).fontWeight(.semibold).monospacedDigit().foregroundStyle(theme.ink) }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.pressable)
            Button("Plan \(row.name)", systemImage: "plus") { openURL(AppLink.plan(row.id).url) }.labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(theme.accent).frame(width: 30, height: 44, alignment: .trailing).contentShape(.rect).buttonStyle(.pressable)
        }
        .font(.subheadline).foregroundStyle(theme.muted).frame(minHeight: 44).modifier(PagePadding())
    }
    private func fold(_ next: Bool) {
        withAnimation(Motion.settle) { isOpen = next }
        Store.write("itinerary-waiting:\(room.space.id)", next)
    }
}

// MARK: One plan

/// When something is, and how sure that is. Without an item it adds something new.
struct PlanSheet: View {
    let itemID: String?
    let planID: String?
    let date: String?
    let room: Room
    let navigator: Navigator
    @State private var hasStarted = false
    /// The plan as it was then. Only what this person changed is saved, so what others wrote meanwhile stays.
    @State private var saved: Plan?
    @State private var name = ""
    @State private var type: String?
    // These start from what is saved and then belong to the person typing.
    @State private var times = PlanTimes(date: Date.now.day)
    @State private var isConfirmed = false
    @State private var ref = ""
    @State private var info = ""
    @State private var zone: String?
    @State private var endZone: String?
    /// Whether saving asks the others first.
    @State private var asks = false
    /// Why, in a few words, when it does.
    @State private var note = ""
    @State private var isBusy = false
    @FocusState private var isFocused: Bool
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    private var found: (item: ListItem, list: TripList?)? { itemID.flatMap { room.trip?.item($0) } }
    private var plan: Plan? { found?.item.plans?.first { $0.id == planID } }
    private var kind: ItemKind? { room.kinds.first { $0.id == type } ?? room.kinds.first(where: \.isDefault) }

    var body: some View {
        let isStay = kind?.span == "nights", isZoned = kind?.id == "travel"
        let own = planID.flatMap { id in itemID.flatMap { room.about($0, plan: id) }?.plans.first }, day = Date(day: times.date) ?? .now
        SheetPage(title: found?.item.name ?? "Add to the itinerary", isNamed: found != nil, navigator: navigator) {
            VStack(alignment: .leading, spacing: 0) {
                if itemID == nil {
                    TextField("Flight home, dinner, a day trip…", text: $name).focused($isFocused).submitLabel(.done).modifier(FieldStyle()).accessibilityLabel("Name")
                        .onChange(of: name) { if name.count > 120 { name = String(name.prefix(120)) } }
                    HStack {
                        Text("Type").accessibilityHidden(true)
                        Spacer(minLength: 0)
                        Picker("Type", selection: Binding { kind?.id ?? "" } set: { type = $0; settle() }) {
                            ForEach(room.kinds) { Label($0.label, systemImage: $0.symbol).tag($0.id) }
                        }
                    }
                    .frame(minHeight: 54).overlay(alignment: .bottom) { Hairline() }
                }
                DayField(title: isStay ? "Check in" : kind?.span == "range" ? "From" : "Date", day: Binding { times.date } set: { day in
                    if let moved = room.script.move(times, to: .init(date: day), type: kind?.id) { times = moved }
                })
                if kind?.span != "day" || times.end != nil {
                    DayField(title: isStay ? "Check out" : "Until", day: Binding { times.end ?? times.date } set: { times.end = $0 == times.date ? nil : $0 },
                             earliest: isStay ? Date(day: times.date)?.adding(days: 1).day : times.date)
                }
                TimeField(title: isStay ? "Check-in time" : "Starts", time: Binding { times.time } set: { times.time = $0; if $0 == nil { times.endTime = nil } }, suggestion: isStay ? "15:00" : "12:00")
                if let start = times.time {
                    TimeField(title: isStay ? "Check-out time" : "Ends", time: $times.endTime, suggestion: isStay ? "11:00" : Date(time: start)?.addingTimeInterval(3600).time ?? start)
                }
                if isZoned {
                    ZoneField(title: "Leaves by", zone: $zone, own: plan?.zone == nil ? own?.zone : nil, day: day)
                    ZoneField(title: "Arrives by", zone: $endZone, own: plan?.endZone == nil ? own?.endZone : nil, day: day)
                }
                if asks {
                    TextField("Why", text: $note).modifier(FieldStyle()).padding(.top, 8)
                        .onChange(of: note) { if note.count > 300 { note = String(note.prefix(300)) } }
                } else {
                    Picker("Status", selection: $isConfirmed.animation(Motion.settle)) {
                        Text("Planned").tag(false)
                        Text("Booked").tag(true)
                    }
                    .pickerStyle(.segmented).padding(.top, 20)
                    TextField("Booking number", text: $ref).modifier(FieldStyle()).autocorrectionDisabled().textInputAutocapitalization(.characters)
                        .onChange(of: ref) { if ref.count > 120 { ref = String(ref.prefix(120)) } }
                    TextField("Where to meet, what is still to pay, what to bring…", text: $info, axis: .vertical).lineLimit(2...10).padding(.vertical, 12).overlay(alignment: .bottom) { Hairline() }.accessibilityLabel("What to know")
                        .onChange(of: info) { if info.count > 2000 { info = String(info.prefix(2000)) } }
                }
                HStack(spacing: 4) {
                    PrimaryButton(title: asks ? "Propose" : plan == nil ? "Add" : "Save", isDisabled: isBusy || (itemID == nil && trimmed(name) == nil) || (asks && plan.map { $0.times == times && $0.zone == zone && $0.endZone == endZone } == true)) { if asks { propose() } else { save() } }.padding(.trailing, 6)
                    icon("Ask the others first", asks ? "hand.raised.fill" : "hand.raised", asks ? theme.accent : theme.dim) { withAnimation(Motion.quick) { asks.toggle() } }
                        .accessibilityAddTraits(asks ? .isSelected : [])
                    if let plan {
                        icon(asks ? "Propose taking it off" : "Take off the itinerary", "calendar.badge.minus", theme.dim) {
                            finish(asks ? why(["op": "propose", "plan": .string(plan.id), "remove": true]) : ["op": "remove-plan", "plan": .string(plan.id)])
                        }
                    }
                }
                .padding(.top, 24)
            }
            .modifier(PagePadding())
            .padding(.bottom, 14)
        }
        .onAppear(perform: start)
        .feedback(self)
    }
    private func icon(_ title: String, _ symbol: String, _ color: Color, action: @escaping () -> Void) -> some View {
        Button(title, systemImage: symbol, action: action).labelStyle(.iconOnly).font(.title3).foregroundStyle(color).frame(width: 48, height: 48).contentShape(.rect).buttonStyle(.pressable).disabled(isBusy)
    }
    private func trimmed(_ text: String) -> String? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
    }
    private func start() {
        // It appears again after someone picks a time zone, with what they changed so far.
        guard !hasStarted else { return }
        hasStarted = true
        saved = plan
        if let item = found?.item {
            type = item.type ?? found?.list?.type
        } else { isFocused = true }
        if let plan { (times, isConfirmed, ref, info, zone, endZone) = (plan.times, plan.confirmed == true, plan.ref ?? "", plan.info ?? "", plan.zone, plan.endZone) }
        else {
            times.date = date ?? times.date
            settle()
        }
    }
    /// A new stay needs a night, which the shared rules add.
    private func settle() {
        guard plan == nil else { return }
        if kind?.span == "day" { times.end = nil }
        if let next = room.script.move(times, to: .init(date: times.date), type: kind?.id) { times = next }
    }
    private func save() {
        guard !isBusy else { return }
        let ref = trimmed(ref), info = trimmed(info)
        guard let plan = saved ?? plan else {
            var operation: [String: JSON] = ["op": "schedule", "date": .string(times.date)]
            if let itemID { operation["item"] = .string(itemID) }
            else if let name = trimmed(name) { operation["add"] = ["name": .string(name), "type": JSON(kind?.id)] }
            if let end = times.end { operation["end"] = .string(end) }
            if let time = times.time { operation["time"] = .string(time) }
            if let endTime = times.endTime { operation["endTime"] = .string(endTime) }
            if isConfirmed { operation["confirmed"] = true }
            for (key, value) in ["ref": ref, "info": info, "zone": zone, "endZone": endZone] { if let value { operation[key] = .string(value) } }
            return finish(operation)
        }
        var patch: [String: JSON] = [:]
        // Someone else may have moved it too. Both ends go along, so the times on screen are the ones that get saved.
        if times.date != plan.date { patch["date"] = .string(times.date) }
        if times.date != plan.date || times.end != plan.end { patch["end"] = JSON(times.end) }
        if times.time != plan.time { patch["time"] = JSON(times.time) }
        if times.time != plan.time || times.endTime != plan.endTime { patch["endTime"] = JSON(times.endTime) }
        if isConfirmed != (plan.confirmed == true) { patch["confirmed"] = .bool(isConfirmed) }
        if ref != plan.ref { patch["ref"] = JSON(ref) }
        if info != plan.info { patch["info"] = JSON(info) }
        if zone != plan.zone { patch["zone"] = JSON(zone) }
        if endZone != plan.endZone { patch["endZone"] = JSON(endZone) }
        guard !patch.isEmpty else { return dismiss() }
        finish(patch.merging(["op": "edit-plan", "plan": .string(plan.id)]) { $1 })
    }
    /// What it would be and why, for the others to accept. It says nothing about a booking, which nobody has yet.
    private func propose() {
        var operation: [String: JSON] = ["op": "propose", "date": .string(times.date)]
        let ends = ["end": times.end, "time": times.time, "endTime": times.endTime, "zone": zone, "endZone": endZone]
        if let plan {
            operation["plan"] = .string(plan.id)
            for (key, value) in ends { operation[key] = JSON(value) }
        } else {
            if let itemID { operation["item"] = .string(itemID) } else if let name = trimmed(name) { operation["add"] = ["name": .string(name), "type": JSON(kind?.id)] }
            for (key, value) in ends { if let value { operation[key] = .string(value) } }
        }
        finish(why(operation))
    }
    private func why(_ operation: [String: JSON]) -> [String: JSON] {
        guard let note = trimmed(note) else { return operation }
        return operation.merging(["note": .string(note)]) { $1 }
    }
    private func finish(_ operation: [String: JSON]) {
        isBusy = true
        Task {
            if await room.updateLists(operation).value { dismiss() }
            isBusy = false
        }
    }
}

/// Changing something confirmed takes a second look, wherever the change came from.
struct SecondLook: ViewModifier {
    let room: Room
    /// Only the front screen asks. A sheet covers the one behind it.
    let isShown: Bool
    func body(content: Content) -> some View {
        let locked = room.locked
        content.alert(locked?.removes == true ? "Remove something booked?" : "Change something booked?", isPresented: Binding { isShown && room.locked != nil } set: { _ in }) {
            Button("Keep", role: .cancel) { room.answerLocked(false) }
            if locked?.proposal != nil { Button("Propose") { room.proposeLocked() } }
            Button(locked?.removes == true ? "Remove" : "Change", role: .destructive) { room.answerLocked(true) }
        } message: {
            Text("\(locked?.notice ?? "") \(locked?.removes == true ? "Removing it here won’t cancel the booking." : "Changing it here won’t change the booking.")")
        }
    }
}
