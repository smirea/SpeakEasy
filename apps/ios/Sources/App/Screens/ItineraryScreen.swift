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
    @Environment(\.theme) private var theme
    @Environment(\.hasSideBar) private var hasSideBar

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                if let view = room.itinerary {
                    VStack(alignment: .leading, spacing: 0) {
                        TravelDates(view: view, room: room, isEditing: $isEditing)
                        if !view.days.isEmpty {
                            Ribbon(view: view, open: open, drop: drop) { day in withAnimation(Motion.settle) { proxy.scrollTo(day, anchor: .top) } }
                        }
                        ForEach(view.days) { day in
                            DaySection(day: day, highlighted: highlighted, open: open, drop: drop) { navigator.sheet = .plan(item: nil, plan: nil, date: day.date) }.id(day.date)
                        }
                        if !view.waiting.isEmpty { NotScheduled(items: view.waiting, highlighted: highlighted, room: room, navigator: navigator) }
                        if !view.changes.isEmpty { Changes(changes: view.changes, room: room) }
                    }
                    .padding(.bottom, 60)
                    .animation(Motion.settle, value: view)
                }
            }
            .task(id: navigator.listTarget) { await show(navigator.listTarget, proxy) }
        }
        .scrollEdgeEffectStyle(.soft, for: .top)
        .background(theme.surface)
        .navigationTitle("Itinerary")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: hasSideBar ? .bottomBar : .primaryAction) {
                Button("Add to the itinerary", systemImage: "plus") { navigator.sheet = .plan(item: nil, plan: nil, date: room.trip?.dates?.start) }
            }
        }
        .feedback(self)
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
        VStack(alignment: .leading, spacing: 6) {
            Text(view.dates?.title ?? (view.total > 0 ? "No travel dates yet" : "When are you going?")).font(theme.title(32, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
            Text(summary).foregroundStyle(theme.muted)
            Button(isEditing ? "Cancel" : view.dates == nil ? "Set dates" : "Change dates") {
                start = view.dates?.start ?? view.days.first?.date ?? Date.now.day
                end = view.dates?.end ?? view.days.last?.date ?? Date.now.adding(days: 7).day
                (startTime, endTime) = (view.dates?.startTime, view.dates?.endTime)
                withAnimation(Motion.settle) { isEditing.toggle() }
            }
            .fontWeight(.semibold).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect).buttonStyle(.pressable)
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
        .padding(.top, 8).padding(.bottom, 16)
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
                .padding(.horizontal, margin).padding(.vertical, 10)
            }
            .scrollIndicators(.hidden)
            // Ends with the pane. It would otherwise run on beneath Duo's side bar and clock.
            .clipped()
            .onAppear { if let today = view.days.first(where: \.isToday) { proxy.scrollTo(today.id, anchor: .center) } }
        }
        .overlay(alignment: .top) { Hairline() }
        .overlay(alignment: .bottom) { Hairline() }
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
    let highlighted: String?
    let open: (String, String) -> Void
    let drop: (Moved, String) -> Void
    let add: () -> Void
    @State private var isOver = false
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text("\(day.day)").font(theme.title(28)).monospacedDigit().foregroundStyle(day.isToday ? theme.accent : theme.ink)
                Text(day.isToday ? "Today" : day.weekday).foregroundStyle(day.isToday ? theme.accent : theme.dim)
                Text(day.month).font(.footnote).foregroundStyle(theme.muted)
                Spacer(minLength: 0)
                Button("Add to \(day.month) \(day.day)", systemImage: "plus", action: add)
                    .labelStyle(.iconOnly).font(.body.weight(.medium)).foregroundStyle(theme.muted).frame(width: 44, height: 44, alignment: .trailing).contentShape(.rect).buttonStyle(.pressable)
            }
            .accessibilityElement(children: .contain)
            .modifier(PagePadding())
            if !day.cities.isEmpty {
                FlowLayout(spacing: 6) {
                    ForEach(Array(day.cities.enumerated()), id: \.element.id) { index, city in
                        if index > 0 { Text("→").foregroundStyle(theme.muted).accessibilityHidden(true) }
                        Button(city.name) { open(city.item, city.plan) }.fontWeight(.medium).foregroundStyle(city.confirmed ? theme.accent : theme.dim).buttonStyle(.pressable)
                    }
                }
                .font(.subheadline).modifier(PagePadding()).padding(.bottom, 6)
            }
            if day.outside { Text("Outside the travel dates").font(.subheadline).foregroundStyle(theme.warn).modifier(PagePadding()).padding(.bottom, 6) }
            ForEach(day.rows) { PlanRow(row: $0, highlighted: highlighted, open: open).id($0.id) }
            if day.noStay || day.rows.isEmpty {
                Text(day.noStay ? "Nowhere to stay yet" : "Nothing scheduled").font(.subheadline).foregroundStyle(theme.muted).modifier(PagePadding()).padding(.vertical, 6)
            }
        }
        .padding(.top, 10).padding(.bottom, 14)
        .opacity(day.isPast ? 0.6 : 1)
        .background(isOver ? theme.accentSoft : .clear)
        .overlay(alignment: .bottom) { Hairline() }
        .contentShape(.rect)
        .dropDestination(for: Moved.self) { moved, _ in
            moved.forEach { drop($0, day.date) }
            return !moved.isEmpty
        } isTargeted: { over in withAnimation(Motion.quick) { isOver = over } }
        .feedback("ItineraryDay", data: (date: day.date, rows: day.rows.count))
    }
}

/// One line of a day. Holding it picks it up, and tapping it opens it.
private struct PlanRow: View {
    let row: ItineraryView.Row
    let highlighted: String?
    let open: (String, String) -> Void
    var isOption = false
    @State private var showsOthers = false
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if row.movable && !isOption { line.draggable(Moved(item: row.item, plan: row.plan)) } else { line }
            if !row.rivals.isEmpty {
                Button("\(row.rivals.count) other option\(row.rivals.count == 1 ? "" : "s")") { withAnimation(Motion.settle) { showsOthers.toggle() } }
                    .font(.subheadline).foregroundStyle(theme.accent).padding(.leading, 34).frame(minHeight: 40).contentShape(.rect).buttonStyle(.pressable)
                    .accessibilityValue(isUnfolded ? "Open" : "Folded")
                    .modifier(PagePadding())
                if isUnfolded { ForEach(row.rivals) { PlanRow(row: $0, highlighted: highlighted, open: open, isOption: true) } }
            }
        }
    }
    private var isUnfolded: Bool { showsOthers || row.rivals.contains { $0.item == highlighted } }
    private var line: some View {
        Button { open(row.item, row.plan) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image(systemName: row.symbol).font(.subheadline).foregroundStyle(row.confirmed ? theme.accent : theme.muted).frame(width: 22).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    let kind = [row.label, row.time].filter { !$0.isEmpty }.joined(separator: " · ")
                    if !kind.isEmpty { Text(kind).font(.footnote).foregroundStyle(theme.muted).monospacedDigit() }
                    Text(row.name).fontWeight(row.quiet ? .regular : .semibold).foregroundStyle(row.quiet ? theme.dim : theme.ink)
                    let about = ([row.place].compactMap(\.self) + row.facts).joined(separator: " · ")
                    if !about.isEmpty { Text(about).font(.footnote).foregroundStyle(theme.dim) }
                    ForEach(row.warnings, id: \.self) { Text($0).font(.footnote).foregroundStyle(theme.warn) }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if !row.quiet { PlanStatus(isConfirmed: row.confirmed) }
            }
            .padding(.vertical, 8).padding(.leading, isOption ? 22 : 0)
        }
        .buttonStyle(RowStyle())
        .background(highlighted == row.item ? theme.accentSoft : .clear)
        .animation(.easeOut(duration: 0.4), value: highlighted)
        .accessibilityElement(children: .combine)
        .feedback("ItineraryPlan", data: (name: row.name, confirmed: row.confirmed, warnings: row.warnings))
    }
}

private struct PlanStatus: View {
    let isConfirmed: Bool
    @Environment(\.theme) private var theme
    var body: some View {
        Text(isConfirmed ? "Confirmed" : "Tentative").font(.footnote.weight(isConfirmed ? .semibold : .regular)).foregroundStyle(isConfirmed ? theme.accent : theme.muted)
            .fixedSize().contentTransition(.opacity)
    }
}

/// A heading that folds what is under it.
private struct Fold: View {
    let title: String
    var count: Int?
    let isOpen: Bool
    let toggle: () -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 8) {
                Image(systemName: "chevron.right").font(.caption.weight(.bold)).rotationEffect(.degrees(isOpen ? 90 : 0)).foregroundStyle(theme.muted).accessibilityHidden(true)
                Text(title).fontWeight(.semibold)
                if let count { Text("\(count)").foregroundStyle(theme.muted).monospacedDigit().contentTransition(.numericText()) }
                Spacer(minLength: 0)
            }
            .font(.subheadline).foregroundStyle(theme.dim)
            .frame(minHeight: 52).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .modifier(PagePadding())
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(isOpen ? "Open" : "Folded")
    }
}

/// Lists' picks and ideas that have no day yet.
private struct NotScheduled: View {
    let items: [ItineraryView.Waiting]
    let highlighted: String?
    let room: Room
    let navigator: Navigator
    @State private var isOpen: Bool
    @State private var showsAll = false
    @Environment(\.theme) private var theme
    private static let limit = 8

    init(items: [ItineraryView.Waiting], highlighted: String?, room: Room, navigator: Navigator) {
        (self.items, self.highlighted, self.room, self.navigator) = (items, highlighted, room, navigator)
        _isOpen = State(initialValue: Store.read("itinerary-waiting:\(room.space.id)") ?? true)
    }
    var body: some View {
        let names = items.contains { $0.item == highlighted }
        VStack(alignment: .leading, spacing: 0) {
            Fold(title: "Not scheduled", count: items.count, isOpen: isOpen) { fold(!isOpen) }
            if isOpen {
                ForEach(showsAll ? items : Array(items.prefix(Self.limit))) { item in
                    Button { navigator.sheet = .plan(item: item.item, plan: nil, date: room.trip?.dates?.start) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: item.symbol).font(.subheadline).foregroundStyle(item.picked ? theme.accent : theme.muted).frame(width: 22).accessibilityHidden(true)
                            Text(item.name).lineLimit(2).multilineTextAlignment(.leading)
                            Spacer(minLength: 0)
                            Text([item.picked ? "Picked" : "", item.list].filter { !$0.isEmpty }.joined(separator: " · ")).font(.footnote).foregroundStyle(item.picked ? theme.accent : theme.muted).lineLimit(1)
                        }
                        .frame(minHeight: 50)
                    }
                    .buttonStyle(RowStyle())
                    .background(highlighted == item.item ? theme.accentSoft : .clear)
                    .draggable(Moved(item: item.item))
                    .accessibilityElement(children: .combine).accessibilityHint("Schedules it")
                    .feedback("WaitingItem", data: item.name)
                    .id(item.item)
                }
                if items.count > Self.limit {
                    Button(showsAll ? "Show fewer" : "Show all \(items.count)") { withAnimation(Motion.settle) { showsAll.toggle() } }.fontWeight(.medium).foregroundStyle(theme.accent).buttonStyle(RowStyle())
                }
            }
        }
        .onChange(of: names, initial: true) { if names { showsAll = true; fold(true) } }
        .feedback(self)
    }
    private func fold(_ next: Bool) {
        withAnimation(Motion.settle) { isOpen = next }
        Store.write("itinerary-waiting:\(room.space.id)", next)
    }
}

/// Who changed what, for when a plan isn't where someone left it.
private struct Changes: View {
    let changes: [ItineraryView.Change]
    let room: Room
    @State private var isOpen: Bool
    @State private var unfolded: Set<Int> = []
    @Environment(\.theme) private var theme

    init(changes: [ItineraryView.Change], room: Room) {
        (self.changes, self.room) = (changes, room)
        _isOpen = State(initialValue: Store.read("itinerary-log:\(room.space.id)") ?? false)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Fold(title: "Changes", isOpen: isOpen) {
                withAnimation(Motion.settle) { isOpen.toggle() }
                Store.write("itinerary-log:\(room.space.id)", isOpen)
            }
            if isOpen { ForEach(changes, content: row) }
        }
        .overlay(alignment: .top) { Hairline() }
        .feedback("ItineraryChanges", data: changes.count)
    }
    private func row(_ change: ItineraryView.Change) -> some View {
        let member = room.member(change.by), isOne = change.lines.count == 1
        return HStack(alignment: .top, spacing: 12) {
            AvatarView(member: member, room: room, size: 22)
            VStack(alignment: .leading, spacing: 3) {
                Text("\(Text(member.name).fontWeight(.semibold)) \(isOne ? change.lines[0] : "made \(change.lines.count) changes")")
                if !isOne {
                    if unfolded.contains(change.id) { ForEach(Array(change.lines.enumerated()), id: \.offset) { Text($1).foregroundStyle(theme.dim) } }
                    Button(unfolded.contains(change.id) ? "Show less" : "Show them") { withAnimation(Motion.settle) { _ = unfolded.formSymmetricDifference([change.id]) } }
                        .foregroundStyle(theme.accent).frame(minHeight: 32).contentShape(.rect).buttonStyle(.pressable)
                }
                Text(Date(timeIntervalSince1970: change.at / 1000), format: .dateTime.month().day().hour().minute()).font(.footnote).foregroundStyle(theme.muted)
            }
            .font(.subheadline)
            Spacer(minLength: 0)
        }
        .modifier(PagePadding()).padding(.vertical, 8)
        .feedback("ItineraryChange", data: change.lines)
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
    @State private var name = ""
    @State private var type: String?
    // These start from what is saved and then belong to the person typing.
    @State private var times = PlanTimes(date: Date.now.day)
    @State private var isConfirmed = false
    @State private var ref = ""
    @State private var history: [ItineraryView.Change] = []
    @State private var isBusy = false
    @State private var isDeleting = false
    @FocusState private var isFocused: Bool
    @Environment(\.theme) private var theme

    private var found: (item: ListItem, list: TripList?)? { itemID.flatMap { room.trip?.item($0) } }
    private var plan: Plan? { found?.item.plans?.first { $0.id == planID } }
    private var kind: ItemKind? { room.kinds.first { $0.id == type } ?? room.kinds.first(where: \.isDefault) }

    var body: some View {
        let isStay = kind?.span == "nights"
        SheetPage(title: found?.item.name ?? "Add to the itinerary", navigator: navigator) {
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
            if !history.isEmpty {
                SectionTitle("Recent changes").padding(.top, 10)
                ForEach(history) { change in
                    Text("\(Text(room.member(change.by).name).fontWeight(.semibold)) \(change.lines.joined(separator: ", "))").font(.subheadline).foregroundStyle(theme.dim)
                        .modifier(PagePadding()).padding(.vertical, 5)
                }
            }
        }
        .onAppear(perform: start)
        .confirmationDialog("Delete \(found?.item.name ?? "this") for everyone?", isPresented: $isDeleting, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { if let itemID { finish(["op": "remove-item", "item": .string(itemID)]) } }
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
            history = room.script.history(of: item.id)
        } else { isFocused = true }
        if let plan { (times, isConfirmed, ref) = (plan.times, plan.confirmed == true, plan.ref ?? "") }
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
        guard !patch.isEmpty else { return navigator.sheet = nil }
        finish(patch.merging(["op": "edit-plan", "plan": .string(plan.id)]) { $1 })
    }
    private func finish(_ operation: [String: JSON]) {
        isBusy = true
        Task {
            if await room.updateLists(operation).value { navigator.sheet = nil }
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
