import Core
import CoreTransferable
import Feedback
import SwiftUI

/// Everyone's plan for the trip, day by day: where they are, where they sleep and what is on. Tentative plans drag freely
/// between days, and confirmed ones ask first.
struct ItineraryScreen: View {
    let room: Room
    let navigator: Navigator
    @State private var isEditing = false
    @State private var highlighted: String?
    @State private var hasOpened = false
    /// The day being read, which the map beside the days shows.
    @State private var read: String?
    /// The item whose pin was tapped.
    @State private var active: String?
    @Environment(\.theme) private var theme
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.paneWidth) private var width
    @Environment(\.pageMargin) private var margin

    var body: some View {
        let beside = width >= 760 ? mapped : nil
        HStack(spacing: 2) {
            let share = beside == nil ? width : max(410, width * 0.46)
            days(hasMapBeside: beside != nil).environment(\.pageMargin, width >= 700 ? 20 : margin).environment(\.paneWidth, share).frame(maxWidth: beside == nil ? .infinity : share)
            if let beside { PinMap(pins: DaysBlock.pins(beside.rows.map(\.shown), theme), active: $active, roams: true).ignoresSafeArea(edges: .bottom) }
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
        let isPlaced = { (day: ItineraryView.Day) in day.rows.contains { $0.shown.pin != nil } }
        return days[...place].last(where: isPlaced) ?? days[place...].first(where: isPlaced)
    }
    private func days(hasMapBeside: Bool) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                if let view = room.itinerary {
                    TimelineView(.everyMinute) { clock in
                        let moment = room.moment(at: clock.date.time)
                        VStack(alignment: .leading, spacing: 0) {
                            TravelDates(view: view, room: room, isEditing: $isEditing)
                            if !view.days.isEmpty {
                                Ribbon(view: view, open: open, drop: drop) { day in withAnimation(Motion.settle) { proxy.scrollTo(day, anchor: .top) } }
                            }
                            ForEach(view.days) { day in
                                DaySection(day: day, next: moment?.next, free: moment?.free[day.date], highlighted: highlighted, hasMapBeside: hasMapBeside, room: room, active: $active, open: open, drop: drop) {
                                    navigator.sheet = .plan(item: $0, plan: nil, date: day.date, time: $1)
                                }
                                .id(day.date)
                                .onGeometryChange(for: Bool.self) { area in
                                    let frame = area.frame(in: .scrollView)
                                    return frame.minY < 170 && frame.maxY > 170
                                } action: { if $0 { read = day.date } }
                            }
                            if let costs = view.costs { TripCosts(costs: costs, room: room) }
                            if !view.waiting.isEmpty { NotScheduled(rows: view.waiting, highlighted: highlighted, room: room) }
                            if !view.changes.isEmpty { Changes(changes: view.changes, of: "itinerary", room: room) }
                        }
                        .padding(.bottom, 60)
                        .animation(Motion.settle, value: view)
                    }
                }
            }
            .task(id: navigator.listTarget) { await show(navigator.listTarget, proxy) }
        }
        .scrollEdgeEffectStyle(.soft, for: .top)
    }

    private func open(_ item: String, _ plan: String) { navigator.sheet = .plan(item: item, plan: plan, date: nil) }
    private func drop(_ moved: Moved, _ date: String) {
        guard let item = room.trip?.item(moved.item)?.item else { return }
        let plan = item.plans?.first { $0.id == moved.plan }
        // Someone may have taken it off while it was in the air.
        guard moved.plan == nil || plan != nil, plan?.date != date else { return }
        room.move(item, plan: plan, to: date)
    }
    /// Opens at what a link names, or at today while the trip is under way. Once, so a sync never moves the page.
    private func show(_ target: String?, _ proxy: ScrollViewProxy) async {
        guard let view = room.itinerary else { return }
        defer { hasOpened = true }
        guard let target else {
            if !hasOpened, let today = view.days.first(where: \.isToday), today != view.days.first { proxy.scrollTo(today.id, anchor: .top) }
            return
        }
        highlighted = target
        // Unfolds "Not scheduled" when it is there, so there is something to scroll to.
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        let row = view.days.lazy.flatMap(\.rows).first { $0.item == target || $0.rivals.contains { $0.item == target } }
        let day = view.days.first { $0.cities.contains { $0.item == target } }
        withAnimation(Motion.settle) { proxy.scrollTo(row?.id ?? day?.id ?? target, anchor: row == nil && day != nil ? .top : .center) }
        try? await Task.sleep(for: .seconds(1.4))
        if highlighted == target { highlighted = nil }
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
            Text(summary).font(.subheadline).foregroundStyle(theme.muted)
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
        [view.dates?.length ?? "Everyone here plans on the same dates.", view.total > 0 ? "\(view.total) scheduled, \(view.confirmed) confirmed" : nil]
            .compactMap(\.self).joined(separator: view.dates == nil ? " " : " · ")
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
                    if !view.cities.isEmpty { lane(view.cities, "City") }
                    if !view.stays.isEmpty { lane(view.stays, "Stay") }
                }
                .padding(.horizontal, margin).padding(.vertical, 6)
            }
            .scrollIndicators(.hidden)
            // Ends with the pane. It would otherwise run on beneath Duo's side bar and clock.
            .clipped()
            .onAppear { if let today = view.days.first(where: \.isToday) { proxy.scrollTo(today.id, anchor: .center) } }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Days")
        .feedback("ItineraryOverview", data: (days: view.days.count, cities: view.cities.count, stays: view.stays.count))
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
    private func lane(_ bars: [ItineraryView.Bar], _ label: String) -> some View {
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
                    .frame(width: Self.step * Double(bar.to - bar.from) - 3, height: 26, alignment: .leading)
                    .background(bar.confirmed ? theme.accentSoft : theme.soft)
                    .overlay(alignment: .leading) { Rectangle().fill(bar.confirmed ? theme.accent : theme.edge).frame(width: 2) }
                    .contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .offset(x: Self.step * Double(bar.from))
                .accessibilityLabel("\(label): \(bar.name), \(bar.confirmed ? "confirmed" : "tentative")")
                .feedback("ItineraryBar", data: bar.name)
            }
        }
    }
}

private struct DaySection: View {
    let day: ItineraryView.Day
    let next: ItineraryMoment.Next?
    let free: ItineraryMoment.Free?
    let highlighted: String?
    let hasMapBeside: Bool
    let room: Room
    @Binding var active: String?
    let open: (String, String) -> Void
    let drop: (Moved, String) -> Void
    /// Something for this day: an item or something new, and when.
    let add: (String?, String?) -> Void
    @State private var isOver = false
    @State private var hasMap = false
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var width

    var body: some View {
        let hasPins = hasMapBeside || hasMap, pins = hasMapBeside || room.isOffline ? [] : DaysBlock.pins(day.rows.map(\.shown), theme)
        let isEmpty = day.rows.isEmpty && free == nil && !(day.isToday && next?.day == day.date)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                // Everything there is to say about the day itself stands in one line, which wraps only when it must.
                FlowLayout(spacing: 8) {
                    Text("\(day.weekday), \(day.month) \(day.day)").fontWeight(.semibold).monospacedDigit().foregroundStyle(day.isToday ? theme.accent : theme.ink).frame(height: 24)
                    Group {
                        ForEach(Array(day.cities.enumerated()), id: \.element.id) { index, city in
                            if index > 0 { Text("→").foregroundStyle(theme.muted).accessibilityHidden(true) }
                            Button(city.name) { open(city.item, city.plan) }.fontWeight(.medium).foregroundStyle(theme.dim).buttonStyle(.pressable)
                        }
                        if day.isToday { Text("Today").fontWeight(.semibold).foregroundStyle(theme.accent) }
                        if day.outside { Text("Outside the travel dates").foregroundStyle(theme.warn) }
                        if day.nightsWithoutStay > 0 { Text("Nowhere to stay\(day.nightsWithoutStay > 1 ? " for \(day.nightsWithoutStay) nights" : "")") } else if isEmpty { Text("Nothing yet") }
                    }
                    // One height, so words of either size stand on one line.
                    .font(.subheadline).foregroundStyle(theme.muted).frame(height: 24)
                }
                Spacer(minLength: 0)
                if pins.count > 1 {
                    Button(hasMap ? "Hide map" : "Map") { withAnimation(Motion.settle) { hasMap.toggle() } }
                        .font(.subheadline.weight(.medium)).foregroundStyle(theme.accent).frame(minWidth: 40, minHeight: 44).contentShape(.rect).buttonStyle(.pressable).fixedSize()
                }
                Button("Add to \(day.month) \(day.day)", systemImage: "plus") { add(nil, nil) }
                    .labelStyle(.iconOnly).font(.body.weight(.medium)).foregroundStyle(theme.muted).frame(width: 36, height: 44, alignment: .trailing).contentShape(.rect).buttonStyle(.pressable)
            }
            .accessibilityElement(children: .contain)
            .modifier(PagePadding())
            if hasMap, pins.count > 1 { PinMap(pins: pins, active: $active).frame(height: min(300, max(210, width * 0.54))).padding(.bottom, 2) }
            VStack(alignment: .leading, spacing: 2) {
                if let next, next.day == day.date, !day.rows.contains(where: { $0.id == next.row }) { lead(next) }
                ForEach(day.rows) { row in
                    if let free, free.before == row.id { ideas(free) }
                    Group {
                        if let next, next.row == row.id { lead(next) } else { PlanRow(row: row, highlighted: highlighted, showsPin: hasPins, active: active, room: room, open: open) }
                    }
                    .id(row.id)
                }
                if let free, free.before == nil { ideas(free) }
            }
        }
        .padding(.bottom, isEmpty || day.rows.isEmpty && free == nil ? 0 : 8)
        .opacity(day.isPast ? 0.6 : 1)
        .background(isOver ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
        .overlay(alignment: .bottom) { Hairline() }
        .contentShape(.rect)
        .dropDestination(for: Moved.self) { moved, _ in
            moved.forEach { drop($0, day.date) }
            return !moved.isEmpty
        } isTargeted: { over in withAnimation(Motion.quick) { isOver = over } }
        .feedback("ItineraryDay", data: (date: day.date, rows: day.rows.count))
    }
    private func lead(_ next: ItineraryMoment.Next) -> some View {
        NextUp(next: next, room: room) { if let item = next.shown.item { open(item, next.plan) } }
    }
    /// Saved places that would fit in the time nobody has plans for.
    private func ideas(_ free: ItineraryMoment.Free) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                Text(free.from).fontWeight(.medium).monospacedDigit().frame(width: 56, alignment: .leading)
                Text("Free until \(free.to)")
            }
            .font(.subheadline).foregroundStyle(theme.muted).padding(.top, 6).padding(.bottom, 2).modifier(PagePadding())
            ForEach(free.ideas, id: \.shown.id) { idea in
                Button { add(idea.shown.item, idea.at) } label: {
                    HStack(spacing: 10) {
                        Picture(photo: idea.shown.photos?.first, symbol: idea.shown.symbol ?? "mappin.and.ellipse", room: room, points: 48).frame(width: 38, height: 38)
                        Text("\(Text(idea.shown.name).fontWeight(.medium).foregroundStyle(theme.ink))  \(Text(idea.about).font(.footnote))").lineLimit(2).multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                        Image(systemName: "plus").font(.footnote.weight(.semibold)).foregroundStyle(theme.accent)
                    }
                    .font(.subheadline).foregroundStyle(theme.muted).frame(minHeight: 44).padding(.leading, 56).modifier(PagePadding()).contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .feedback("FreeTimeIdea", data: idea.shown.name)
            }
        }
        .feedback("FreeTime", data: (from: free.from, to: free.to))
    }
}

/// While people are away: where to be next, and the booking to show at the door.
private struct NextUp: View {
    let next: ItineraryMoment.Next
    let room: Room
    let open: () -> Void
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        let hasPicture = next.shown.photos?.isEmpty == false
        VStack(alignment: .leading, spacing: 0) {
            if hasPicture { ItemCover(row: next.shown, room: room, words: .name, points: 640, inset: margin, showsPick: false).frame(height: 176) }
            VStack(alignment: .leading, spacing: 1) {
                Button(action: open) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("\(Text(next.soon).foregroundStyle(theme.accent))  \(next.when)").font(.title3.weight(.semibold)).monospacedDigit().foregroundStyle(theme.ink).contentTransition(.numericText())
                        if !hasPicture { Text(next.shown.name).font(.headline).foregroundStyle(theme.ink) }
                        if !next.shown.note.isEmpty { InlineText(items: next.shown.note, room: room, font: .subheadline).foregroundStyle(theme.dim) }
                    }
                    .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(.rect)
                }
                .buttonStyle(.pressable)
                ForEach(next.shown.warnings, id: \.self) { Text($0).foregroundStyle(theme.warn) }
                if let ref = next.ref {
                    Button { UIPasteboard.general.string = ref; room.say("Copied the booking number") } label: { Text("Booking \(Text(ref).fontWeight(.semibold))").monospacedDigit().foregroundStyle(theme.ink).frame(minHeight: 34).contentShape(.rect) }.buttonStyle(.pressable)
                }
            }
            .font(.subheadline).modifier(PagePadding()).padding(.top, hasPicture ? 8 : 0).padding(.bottom, 4)
        }
        .feedback("NextUp", data: next.when)
    }
}

/// One line of a day. Holding it picks it up, and tapping it opens it.
private struct PlanRow: View {
    let row: ItineraryView.Row
    let highlighted: String?
    var showsPin = false
    let active: String?
    let room: Room
    let open: (String, String) -> Void
    var isOption = false
    @State private var showsOthers = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if row.movable && !isOption { line.draggable(Moved(item: row.item, plan: row.plan)) } else { line }
            if !row.rivals.isEmpty {
                Button("\(row.rivals.count) other option\(row.rivals.count == 1 ? "" : "s")") { withAnimation(Motion.settle) { showsOthers.toggle() } }
                    .font(.subheadline).foregroundStyle(theme.accent).padding(.leading, 56).frame(minHeight: 36).contentShape(.rect).buttonStyle(.pressable)
                    .accessibilityValue(isUnfolded ? "Open" : "Folded")
                    .modifier(PagePadding())
                if isUnfolded { ForEach(row.rivals) { PlanRow(row: $0, highlighted: highlighted, active: active, room: room, open: open, isOption: true) } }
            }
        }
    }
    private var isUnfolded: Bool { showsOthers || row.rivals.contains { $0.item == highlighted } }
    private var line: some View {
        DayStop(row: row.shown, room: room, margin: margin + (isOption ? 20 : 0), showsPin: showsPin, isActive: active == row.item, isQuiet: row.quiet) { open(row.item, row.plan) }
            .background(highlighted == row.item ? theme.accentSoft : .clear, ignoresSafeAreaEdges: [])
            .animation(.easeOut(duration: 0.4), value: highlighted)
            .feedback("ItineraryPlan", data: (name: row.name, confirmed: row.confirmed, warnings: row.shown.warnings))
    }
}

/// What the trip comes to, and who still owes whom. Who paid is set on the item itself.
private struct TripCosts: View {
    let costs: ItineraryView.Costs
    let room: Room
    @State private var isOpen: Bool
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    private var key: String { "itinerary-costs:\(room.space.id)" }

    init(costs: ItineraryView.Costs, room: Room) {
        (self.costs, self.room) = (costs, room)
        _isOpen = State(initialValue: Store.read("itinerary-costs:\(room.space.id)") ?? true)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Fold(title: "Costs", sum: costs.total, isOpen: isOpen) {
                withAnimation(Motion.settle) { isOpen.toggle() }
                Store.write(key, isOpen)
            }
            if isOpen {
                ForEach(costs.owed, id: \.self) { debt in
                    let from = room.member(debt.from), to = room.member(debt.to)
                    HStack(spacing: 10) {
                        AvatarView(member: from, room: room, size: 24)
                        Text("\(Text(from.name).fontWeight(.semibold)) owes \(Text(to.name).fontWeight(.semibold))")
                        Spacer(minLength: 0)
                        Text(debt.amount).fontWeight(.semibold).monospacedDigit().foregroundStyle(theme.accent)
                    }
                    .modifier(PagePadding()).padding(.vertical, 5)
                }
                ForEach(costs.lines) { line in
                    Button { openURL(AppLink.item(line.item).url) } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text("\(Text(line.name).foregroundStyle(theme.ink))  \(Text(line.paid).font(.footnote).foregroundStyle(theme.muted))").multilineTextAlignment(.leading)
                            Spacer(minLength: 0)
                            Text(line.amount).monospacedDigit().foregroundStyle(theme.dim)
                        }
                        .padding(.vertical, 5)
                    }
                    .buttonStyle(RowStyle())
                }
                ForEach(costs.notes, id: \.self) { Text($0).font(.footnote).foregroundStyle(theme.muted).modifier(PagePadding()).padding(.top, 6) }
            }
        }
        .font(.subheadline)
        .padding(.bottom, isOpen ? 10 : 0)
        .feedback("Costs", data: (total: costs.total, owed: costs.owed.count))
    }
}

/// Lists' picks and ideas that have no day yet.
private struct NotScheduled: View {
    let rows: [LiveDocument.Row]
    let highlighted: String?
    let room: Room
    @State private var isOpen: Bool
    @State private var showsAll = false
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var width
    @Environment(\.openURL) private var openURL
    private static let limit = 12

    init(rows: [LiveDocument.Row], highlighted: String?, room: Room) {
        (self.rows, self.highlighted, self.room) = (rows, highlighted, room)
        _isOpen = State(initialValue: Store.read("itinerary-waiting:\(room.space.id)") ?? true)
    }
    var body: some View {
        let names = rows.contains { $0.item == highlighted }
        VStack(alignment: .leading, spacing: 0) {
            Fold(title: "Not scheduled", count: rows.count, isOpen: isOpen) { fold(!isOpen) }
            if isOpen {
                let isPictured = { (row: LiveDocument.Row) in row.photos?.isEmpty == false }
                // Pictures first. A place without one needs only a line.
                let all = rows.filter(isPictured) + rows.filter { !isPictured($0) }, shown = showsAll ? all : Array(all.prefix(Self.limit))
                Columns(count: max(2, Int(width / 210)), height: 128, below: 2) {
                    ForEach(shown.filter(isPictured)) { row in held(row) { ItemCover(row: row, room: room, points: 260) } }
                }
                Columns(count: max(1, Int(width / 330))) {
                    ForEach(shown.filter { !isPictured($0) }) { row in held(row) { line(row) } }
                }
                .padding(.top, 2)
                if rows.count > Self.limit {
                    Button(showsAll ? "Show fewer" : "Show all \(rows.count)") { withAnimation(Motion.settle) { showsAll.toggle() } }.fontWeight(.medium).foregroundStyle(theme.accent).buttonStyle(RowStyle())
                }
            }
        }
        .onChange(of: names, initial: true) { if names { showsAll = true; fold(true) } }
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
                    Text("\(Text(row.name).fontWeight(.medium).foregroundStyle(theme.ink))  \(Text((row.lead?.facts ?? []).joined(separator: " · ")).font(.footnote))").multilineTextAlignment(.leading)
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
    var time: String?
    let room: Room
    let navigator: Navigator
    @State private var name = ""
    @State private var type: String?
    // These start from what is saved and then belong to the person typing.
    @State private var times = PlanTimes(date: Date.now.day)
    @State private var isConfirmed = false
    @State private var ref = ""
    @State private var isBusy = false
    @State private var isDeleting = false
    @FocusState private var isFocused: Bool
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    private var found: (item: ListItem, list: TripList?)? { itemID.flatMap { room.trip?.item($0) } }
    private var plan: Plan? { found?.item.plans?.first { $0.id == planID } }
    private var kind: ItemKind? { room.kinds.first { $0.id == type } ?? room.kinds.first(where: \.isDefault) }

    var body: some View {
        let isStay = kind?.span == "nights"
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
                Picker("Status", selection: $isConfirmed.animation(Motion.settle)) {
                    Text("Tentative").tag(false)
                    Text("Confirmed").tag(true)
                }
                .pickerStyle(.segmented).padding(.top, 20)
                Text(isConfirmed ? "Changing it later asks first." : "Anyone can move it freely.").font(.footnote).foregroundStyle(theme.muted).padding(.top, 8)
                if isConfirmed || !ref.isEmpty {
                    TextField("Booking number (optional)", text: $ref).modifier(FieldStyle()).autocorrectionDisabled().textInputAutocapitalization(.characters).accessibilityLabel("Booking number")
                        .onChange(of: ref) { if ref.count > 120 { ref = String(ref.prefix(120)) } }
                }
                PrimaryButton(title: plan == nil ? "Add to itinerary" : "Save", isDisabled: isBusy || (itemID == nil && trimmed(name) == nil), action: save).padding(.top, 24)
            }
            .modifier(PagePadding())
            .padding(.bottom, 14)
            if let plan { row("Take off itinerary", "calendar.badge.minus") { finish(["op": "remove-plan", "plan": .string(plan.id)]) } }
            if let list = found?.list { row("Show in \(list.name)", "checklist") { navigator.sheet = nil; navigator.openList(itemID) } }
            if let found, found.list == nil { row("Delete", "trash", tint: theme.danger) { isDeleting = true } }
            if let found { ItemHistory(item: found.item, room: room).padding(.top, 18) }
        }
        .onAppear(perform: start)
        .confirmationDialog("Delete \(found?.item.name ?? "this") for everyone?", isPresented: $isDeleting, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                if let itemID, let name = found?.item.name {
                    isBusy = true
                    Task {
                        if await room.removeWithUndo(["op": "remove-item", "item": .string(itemID)], text: "Deleted \(name)").value { navigator.sheet = nil }
                        isBusy = false
                    }
                }
            }
        }
        .feedback(self)
    }
    private func row(_ title: String, _ symbol: String, tint: Color? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) { Label(title, systemImage: symbol).labelStyle(.titleAndIcon).foregroundStyle(tint ?? theme.ink).frame(minHeight: 50) }.buttonStyle(RowStyle()).disabled(isBusy)
    }
    private func trimmed(_ text: String) -> String? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
    }
    private func start() {
        if let item = found?.item {
            type = item.type ?? found?.list?.type
        } else { isFocused = true }
        if let plan { (times, isConfirmed, ref) = (plan.times, plan.confirmed == true, plan.ref ?? "") }
        else {
            (times.date, times.time) = (date ?? times.date, time)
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
        let ref = trimmed(ref)
        guard let plan else {
            var operation: [String: JSON] = ["op": "schedule", "date": .string(times.date)]
            if let itemID { operation["item"] = .string(itemID) }
            else if let name = trimmed(name) { operation["add"] = ["name": .string(name), "type": JSON(kind?.id)] }
            if let end = times.end { operation["end"] = .string(end) }
            if let time = times.time { operation["time"] = .string(time) }
            if let endTime = times.endTime { operation["endTime"] = .string(endTime) }
            if isConfirmed { operation["confirmed"] = true }
            if let ref { operation["ref"] = .string(ref) }
            return finish(operation)
        }
        var patch: [String: JSON] = [:]
        // Someone else may have moved it meanwhile. Both ends go along, so what is on screen is what gets saved.
        if times.date != plan.date { patch["date"] = .string(times.date) }
        if times.date != plan.date || times.end != plan.end { patch["end"] = JSON(times.end) }
        if times.time != plan.time { patch["time"] = JSON(times.time) }
        if times.time != plan.time || times.endTime != plan.endTime { patch["endTime"] = JSON(times.endTime) }
        if isConfirmed != (plan.confirmed == true) { patch["confirmed"] = .bool(isConfirmed) }
        if ref != plan.ref { patch["ref"] = JSON(ref) }
        guard !patch.isEmpty else { return dismiss() }
        finish(patch.merging(["op": "edit-plan", "plan": .string(plan.id)]) { $1 })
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
        content.alert(locked?.removes == true ? "Remove something confirmed?" : "Change something confirmed?", isPresented: Binding { isShown && room.locked != nil } set: { _ in }) {
            Button("Keep as it is", role: .cancel) { room.answerLocked(false) }
            Button(locked?.removes == true ? "Remove anyway" : "Change anyway", role: .destructive) { room.answerLocked(true) }
        } message: {
            Text("\(locked?.notice ?? "") \(locked?.removes == true ? "Removing it here won’t cancel the booking." : "Changing it here won’t change the booking.")")
        }
    }
}
