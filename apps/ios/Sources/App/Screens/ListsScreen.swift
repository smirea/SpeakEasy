import Core
import Feedback
import SwiftUI

/// The workspace's shared lists, one at a time under their tabs. Pictures run edge to edge, and everything else is type and space.
struct ListsScreen: View {
    let room: Room
    let navigator: Navigator
    @State private var selected: String?
    @State private var isCreating = false
    /// What was new when the screen opened stays marked while the person reads it.
    @State private var since: (seen: Int, looked: [String: Int])
    @State private var highlighted: String?
    @Environment(\.theme) private var theme
    @Environment(\.hasSideBar) private var hasSideBar

    init(room: Room, navigator: Navigator) {
        self.room = room
        self.navigator = navigator
        _selected = State(initialValue: Store.read("list:\(room.space.id)"))
        _since = State(initialValue: (room.trip?.seen ?? 0, room.listsLooked))
    }

    /// The list a link points at, or the one last open.
    private var current: TripList? {
        let lists = room.trip?.lists ?? []
        return lists.first { $0.id == selected } ?? lists.first
    }

    var body: some View {
        let lists = room.trip?.lists ?? [], current = current
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if isCreating || lists.isEmpty {
                        NewList(room: room) { added in
                            withAnimation(Motion.settle) { isCreating = false }
                            choose(added)
                        }
                        .modifier(PagePadding()).padding(.vertical, 20)
                    }
                    if let current {
                        ListPage(list: current, shown: room.lists?.lists.first { $0.id == current.id }, since: max(since.seen, since.looked[current.id] ?? 0),
                                 highlighted: highlighted, room: room, navigator: navigator)
                            .id(current.id)
                            .transition(.opacity)
                    }
                    if let changes = room.lists?.changes, !changes.isEmpty { Changes(changes: changes, of: "lists", room: room).padding(.top, 24) }
                }
                .padding(.bottom, 60)
            }
            .scrollDismissesKeyboard(.interactively)
            .task(id: navigator.listTarget) { await show(navigator.listTarget, proxy) }
        }
        .safeAreaBar(edge: .top, spacing: 0) {
            if let current { ListTabs(lists: lists, current: current, room: room, choose: choose) }
        }
        .scrollEdgeEffectStyle(.soft, for: .top)
        .background(theme.surface)
        // The tabs say where this is. The title still names the screen for the back button and Feedback.
        .modifier(SpokenTitle("Lists"))
        .toolbar {
            if room.lists?.units.any == true { ToolbarItem(placement: .primaryAction) { UnitsMenu(room: room) } }
            ToolbarItem(placement: hasSideBar ? .bottomBar : .primaryAction) {
                Button("New list", systemImage: "plus") { withAnimation(Motion.settle) { isCreating.toggle() } }.disabled(lists.isEmpty)
            }
        }
        .modifier(ListOptions(list: current, room: room))
        .onChange(of: Look(list: current?.id, newest: room.freshItems.first?.item.n, isConnected: room.isConnected), initial: true) {
            if let id = $1.list { room.seeList(id) }
        }
        .feedback(self)
    }
    private struct Look: Equatable {
        var list: String?
        var newest: Int?
        var isConnected: Bool
    }

    private func choose(_ id: String) {
        withAnimation(Motion.quick) { selected = id }
        Store.write("list:\(room.space.id)", id)
    }
    private func show(_ target: String?, _ proxy: ScrollViewProxy) async {
        guard let target, let list = room.trip?.lists.first(where: { $0.id == target || $0.items.contains { $0.id == target } }) else { return }
        choose(list.id)
        guard target != list.id else { return }
        // Unfolds its section, so there is something to scroll to.
        highlighted = target
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        withAnimation(Motion.settle) { proxy.scrollTo(target, anchor: .top) }
        try? await Task.sleep(for: .seconds(1.4))
        if highlighted == target { highlighted = nil }
    }
}

/// Every list in one line, with what is decided in each. A held tab drags to a new place.
private struct ListTabs: View {
    let lists: [TripList]
    let current: TripList
    let room: Room
    let choose: (String) -> Void
    @Namespace private var line
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                HStack(spacing: 24) {
                    ForEach(lists) { tab($0) }.reorderable()
                }
                .reorderContainer(for: TripList.self) { change in withAnimation(Motion.settle) { room.moveLists(moved(lists.map(\.id), change)) } }
                .padding(.horizontal, margin)
            }
            .scrollIndicators(.hidden)
            // Ends with the pane. It would otherwise run on beneath Duo's side bar and clock.
            .clipped()
            .onChange(of: current.id, initial: true) { old, new in
                withAnimation(old == new ? nil : Motion.settle) { proxy.scrollTo(new, anchor: .center) }
            }
        }
        .background(theme.surface, ignoresSafeAreaEdges: .top)
        .overlay(alignment: .bottom) { Hairline() }
        .accessibilityElement(children: .contain).accessibilityLabel("Lists").accessibilityAddTraits(.isTabBar)
        .feedback("ListTabs", data: (count: lists.count, current: current.name))
    }
    private func tab(_ list: TripList) -> some View {
        let status = room.lists?.lists.first { $0.id == list.id }?.status
        let isCurrent = list.id == current.id
        return Button { choose(list.id) } label: {
            HStack(spacing: 7) {
                Text(list.name).fontWeight(isCurrent ? .semibold : .regular).foregroundStyle(isCurrent ? theme.ink : theme.dim)
                if status?.picked != nil { Image(systemName: "checkmark").font(.caption.weight(.bold)).foregroundStyle(theme.accent).accessibilityLabel("Picked") }
                else if let status { Text(status.text).font(.subheadline).foregroundStyle(status.settled ? theme.accent : theme.muted).monospacedDigit().contentTransition(.numericText()) }
                if room.freshItems.contains(where: { $0.list.id == list.id }) { Circle().fill(theme.accent).frame(width: 7, height: 7).accessibilityLabel("New items") }
            }
            .lineLimit(1).fixedSize()
            .frame(height: 46)
            .overlay(alignment: .bottom) {
                if isCurrent { Rectangle().fill(theme.accent).frame(height: 2).matchedGeometryEffect(id: "line", in: line) }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(isCurrent ? .isSelected : [])
        .id(list.id)
    }
}

/// Currency and units, wherever prices or measures show.
struct UnitsMenu: View {
    let room: Room
    var body: some View {
        Menu("Units", systemImage: "arrow.left.arrow.right.circle") { UnitChoices(room: room, units: room.lists?.units) }
    }
}
struct UnitChoices: View {
    let room: Room
    var units: ListsView.Units?
    var body: some View {
        if units?.currency ?? true { choices("Currency", .currency, room.lists?.currencies ?? ["USD", "EUR", "GBP"]) { $0 } }
        if units?.distance ?? true { choices("Distance", .distance, ["mi", "km"]) { $0 == "mi" ? "Miles" : "Kilometers" } }
        if units?.temperature ?? true { choices("Temperature", .temperature, ["F", "C"]) { "°" + $0 } }
    }
    private func choices(_ title: String, _ unit: Room.Unit, _ codes: [String], label: @escaping (String) -> String) -> some View {
        Section(title) {
            Toggle("As written", isOn: Binding { room.preferred(unit).isEmpty } set: { _ in if !room.preferred(unit).isEmpty { room.toggle(unit, room.preferred(unit)) } })
            ForEach(codes, id: \.self) { code in
                Toggle(label(code), isOn: Binding { room.preferred(unit) == code } set: { _ in room.toggle(unit, code) })
            }
        }
    }
}

private struct ListPage: View {
    let list: TripList
    let shown: ListsView.List?
    let since: Int
    let highlighted: String?
    let room: Room
    let navigator: Navigator
    /// The order when the person arrived. Until they come back, only their own votes move anything under their finger.
    @State private var held: ListOrder?
    @State private var folded: Set<String> = []
    @Environment(\.theme) private var theme
    @Environment(\.scenePhase) private var phase

    private enum Part: String { case needed, settled }
    private enum Row: Identifiable {
        case heading(Part, count: Int), item(ListItem, ListsView.Item)
        var id: String {
            switch self {
            case .heading(let part, _): part.rawValue
            case .item(let item, _): item.id
            }
        }
    }
    private func foldKey(_ part: Part) -> String { "\(list.id):\(part.rawValue)" }
    private var foldsKey: String { "list-folds:\(room.space.id)" }
    private func rows(_ order: ListOrder) -> [Row] {
        func items(_ ids: [String]) -> [Row] {
            ids.compactMap { id in
                guard let item = list.items.first(where: { $0.id == id }), let shown = shown?.items.first(where: { $0.id == id }) else { return nil }
                return .item(item, shown)
            }
        }
        func section(_ part: Part, _ ids: [String]) -> [Row] {
            ids.isEmpty ? [] : [.heading(part, count: ids.count)] + (folded.contains(foldKey(part)) ? [] : items(ids))
        }
        return order.needed.isEmpty ? items(order.settled) : section(.needed, order.needed) + section(.settled, order.settled)
    }

    var body: some View {
        let order = room.script.sections(of: list.id, holding: held) ?? ListOrder(needed: [], settled: [])
        VStack(alignment: .leading, spacing: 0) {
            ForEach(rows(order)) { row in
                switch row {
                case .heading(let part, let count): heading(part, count)
                case .item(let item, let shown):
                    ItemRow(item: item, shown: shown, list: list, isFresh: item.n > since && item.author != room.user, isHighlighted: highlighted == item.id, isFirst: item.id == order.needed.first || item.id == order.settled.first, room: room, navigator: navigator)
                        .id(item.id)
                }
            }
            AddItem(list: list, room: room)
        }
        .animation(Motion.settle, value: order)
        .onAppear { folded = Store.read(foldsKey) ?? [] }
        .onChange(of: phase, initial: true) { if $1 == .active { held = room.script.sections(of: list.id) } }
        .onChange(of: highlighted, initial: true) { _, target in
            guard let target else { return }
            for (part, ids) in [(Part.needed, order.needed), (.settled, order.settled)] where ids.contains(target) { fold(part, false) }
        }
        .feedback("List", data: (name: list.name, kind: list.kind, items: list.items.count))
    }

    private func fold(_ part: Part, _ isFolded: Bool) {
        guard folded.contains(foldKey(part)) != isFolded else { return }
        withAnimation(Motion.settle) { if isFolded { folded.insert(foldKey(part)) } else { folded.remove(foldKey(part)) } }
        Store.write(foldsKey, folded)
    }
    /// Centered on a line that runs to both edges.
    private func heading(_ part: Part, _ count: Int) -> some View {
        let isFolded = folded.contains(foldKey(part)), title = part == .needed ? "Your input still needed" : "Voted or settled"
        return Button { fold(part, !isFolded) } label: {
            HStack(spacing: 10) {
                Hairline().frame(minWidth: 10)
                HStack(spacing: 7) {
                    Text(title).fontWeight(.semibold)
                    Text("\(count)").foregroundStyle(theme.muted).monospacedDigit().contentTransition(.numericText())
                    Image(systemName: "chevron.right").font(.footnote.weight(.bold)).rotationEffect(.degrees(isFolded ? 0 : 90)).foregroundStyle(theme.muted).accessibilityHidden(true)
                }
                .layoutPriority(1)
                Hairline().frame(minWidth: 10)
            }
            .font(.title2).foregroundStyle(theme.ink)
            .multilineTextAlignment(.center)
            .frame(minHeight: 64).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(isFolded ? "Folded" : "Open")
        .feedback("ListSection", data: (title: title, count: count, isFolded: isFolded))
    }
}

/// The open list's settings, among the screen's own buttons.
private struct ListOptions: ViewModifier {
    let list: TripList?
    let room: Room
    @State private var isRenaming = false
    @State private var isDeleting = false
    @State private var name = ""

    func body(content: Content) -> some View {
        content
            .toolbar {
                if let list { ToolbarItem(placement: .primaryAction) { menu(list) } }
            }
            .alert("Rename list", isPresented: $isRenaming, presenting: list) { list in
                TextField("List name", text: $name)
                Button("Cancel", role: .cancel) {}
                Button("Rename") {
                    let next = name.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !next.isEmpty, next != list.name { edit(list, ["name": .string(String(next.prefix(60)))]) }
                }
            }
            .confirmationDialog("Delete \(list?.name ?? "list")?", isPresented: $isDeleting, titleVisibility: .visible, presenting: list) { list in
                Button("Delete list", role: .destructive) { room.removeWithUndo(["op": "remove-list", "list": .string(list.id)], text: "Deleted \(list.name)") }
            } message: { list in Text(list.items.isEmpty ? "The list is empty." : "Its \(list.items.count) item\(list.items.count == 1 ? "" : "s") and their votes go with it.") }
    }
    private func menu(_ list: TripList) -> some View {
        Menu("Options for \(list.name)", systemImage: "ellipsis") {
            Picker("How many to pick", selection: Binding { list.kind } set: { edit(list, ["kind": .string($0)]) }) {
                Text("Pick one").tag("one")
                Text("Pick several").tag("several")
            }
            .pickerStyle(.inline).labelsHidden()
            Picker("Holds", systemImage: "square.grid.2x2", selection: Binding { list.type ?? "" } set: { edit(list, ["type": .string($0)]) }) {
                ForEach(room.kinds) { Label($0.label, systemImage: $0.symbol).tag($0.id) }
            }
            .pickerStyle(.menu)
            Toggle("Mark items as done", isOn: Binding { list.trackDone == true } set: { edit(list, ["trackDone": .bool($0)]) })
            let order = room.trip?.lists.map(\.id) ?? [], place = order.firstIndex(of: list.id) ?? 0
            if order.count > 1 {
                Section {
                    Button("Move left", systemImage: "arrow.left") { move(order, place, -1) }.disabled(place == 0)
                    Button("Move right", systemImage: "arrow.right") { move(order, place, 1) }.disabled(place == order.count - 1)
                }
            }
            Section {
                Button("Rename", systemImage: "pencil") { name = list.name; isRenaming = true }
                if room.isAdmin { Button("Delete list", systemImage: "trash", role: .destructive) { isDeleting = true } }
            }
        }
    }
    private func edit(_ list: TripList, _ change: [String: JSON]) {
        room.updateLists(change.merging(["op": "edit-list", "list": .string(list.id)]) { $1 })
    }
    private func move(_ order: [String], _ from: Int, _ by: Int) {
        var next = order
        next.swapAt(from, from + by)
        withAnimation(Motion.settle) { room.moveLists(next) }
    }
}

private struct ItemRow: View {
    let item: ListItem
    let shown: ListsView.Item
    let list: TripList
    let isFresh: Bool
    let isHighlighted: Bool
    /// A line already stands above the first of a section.
    let isFirst: Bool
    let room: Room
    let navigator: Navigator
    @State private var hasNoPhoto = false
    @State private var isRemoving = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.openURL) private var openURL

    private var source: Artifact? { item.source.flatMap { id in room.state.artifacts.first { $0.id == id } } }
    private var hasPhoto: Bool { item.photo != nil && !hasNoPhoto }
    private var isDone: Bool { list.trackDone == true && item.done == true }
    /// The pick is tinted, so it stands out while scrolling.
    private var behind: Color { isHighlighted ? theme.accentSoft : item.state == .pick ? theme.surface.mix(with: theme.accentSoft, by: 0.5) : theme.surface }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let photo = item.photo, !hasNoPhoto { cover(photo) }
            VStack(alignment: .leading, spacing: 12) {
                if !hasPhoto { heading }
                if !shown.facts.isEmpty { facts }
                schedule
                if !shown.note.isEmpty { InlineText(items: shown.note, room: room).foregroundStyle(theme.dim) }
                votes
            }
            .modifier(PagePadding())
        }
        .opacity(isDone ? 0.55 : 1)
        .padding(.top, hasPhoto ? 0 : 18).padding(.bottom, 26)
        .background(behind, ignoresSafeAreaEdges: [])
        .animation(.easeOut(duration: 0.4), value: isHighlighted)
        .animation(Motion.quick, value: item)
        .overlay(alignment: .top) { if !hasPhoto, !isFirst { Hairline().modifier(PagePadding()) } }
        .confirmationDialog("Remove \(item.name)?", isPresented: $isRemoving, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { room.removeWithUndo(["op": "remove-item", "item": .string(item.id)], text: "Removed \(item.name)") }
        }
        .sensoryFeedback(.selection, trigger: item.votes[room.user])
        .sensoryFeedback(.success, trigger: item.done) { $1 == true }
        .feedback(self)
    }

    /// The photo, with what it is and where written over its darkened foot. Grows when large text needs the room.
    private func cover(_ photo: String) -> some View {
        VStack(alignment: .trailing, spacing: 0) {
            StatusButton(item: item, list: list, room: room, isOnPhoto: true)
            Spacer(minLength: 28)
            heading.shadow(color: .black.opacity(0.45), radius: 3, y: 1).modifier(PagePadding()).padding(.bottom, 14)
        }
        .frame(maxWidth: .infinity, minHeight: 230)
        .background {
            Button(action: open) {
                Color.clear.overlay {
                    RemoteImage(path: room.previewImagePath(photo), room: room, points: 760) { failed in
                        theme.soft.onChange(of: failed, initial: true) { if failed { hasNoPhoto = true } }
                    }
                    .scaledToFill()
                }
                .overlay { LinearGradient(stops: [.init(color: .clear, location: 0.3), .init(color: .black.opacity(0.5), location: 0.65), .init(color: .black.opacity(0.82), location: 1)], startPoint: .top, endPoint: .bottom) }
                .clipped().contentShape(.rect)
            }
            .buttonStyle(.pressable).accessibilityLabel("Open \(item.name)")
        }
        .feedback("ItemPhoto", data: item.name)
    }
    /// Its name, price, rating and place.
    private var heading: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .top, spacing: 14) {
                HStack(alignment: .top, spacing: 0) {
                    if list.trackDone == true { done }
                    Button(action: open) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            if isFresh { Circle().fill(theme.accent).frame(width: 8, height: 8).accessibilityLabel("New") }
                            Text(item.name).font(hasPhoto ? .title2.weight(.semibold) : .title3.weight(.semibold)).strikethrough(isDone).multilineTextAlignment(.leading)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.pressable)
                }
                Spacer(minLength: 0)
                // Flush in the row's corner, as it is on a photo.
                if !hasPhoto { StatusButton(item: item, list: list, room: room, isOnPhoto: false).padding(.top, -18).padding(.trailing, -margin) }
            }
            if let price = shown.total ?? shown.perPerson {
                HStack(alignment: .firstTextBaseline, spacing: 7) {
                    Text(price).fontWeight(.semibold).monospacedDigit().contentTransition(.numericText())
                    Text(shown.total == nil ? "per person" : shown.perPerson.map { "\($0) per person" } ?? "total").font(.footnote).foregroundStyle(hasPhoto ? .white : theme.muted)
                }
                .accessibilityElement(children: .combine)
            }
            if item.rating != nil || shown.map != nil {
                FlowLayout(spacing: 14) {
                    if let rating = item.rating {
                        Text("★ \(rating.formatted())\(item.reviews.map { " (\($0.formatted()))" } ?? "")").monospacedDigit().accessibilityLabel("Rated \(rating.formatted())")
                    }
                    if let map = shown.map.flatMap(URL.init) {
                        Link(destination: map) { Label(item.place ?? "Map", systemImage: "mappin.and.ellipse").labelStyle(.titleAndIcon).lineLimit(1) }.foregroundStyle(hasPhoto ? .white : theme.accent)
                    }
                }
                .font(.subheadline).foregroundStyle(hasPhoto ? .white : theme.dim)
            }
        }
        .foregroundStyle(hasPhoto ? .white : theme.ink)
    }
    private var facts: some View {
        FlowLayout(spacing: 14) {
            ForEach(Array(shown.facts.enumerated()), id: \.offset) { InlineText(items: $1, room: room, font: .subheadline) }
        }
        .font(.subheadline).foregroundStyle(theme.dim)
    }
    /// When it is planned. One tap away from changing it, or from putting it on the itinerary.
    private var schedule: some View {
        FlowLayout(spacing: 14) {
            ForEach(shown.when) { when in
                Button { navigator.sheet = .plan(item: item.id, plan: when.plan, date: nil) } label: {
                    Label(when.confirmed ? when.text : "\(when.text), tentative", systemImage: when.confirmed ? "checkmark" : "calendar").labelStyle(.titleAndIcon)
                }
                .foregroundStyle(when.confirmed ? theme.accent : theme.dim)
                .accessibilityLabel("\(when.text), \(when.confirmed ? "confirmed" : "tentative")")
                .feedback("ItemPlan", data: when.text)
            }
            if shown.when.isEmpty {
                Button { navigator.sheet = .plan(item: item.id, plan: nil, date: room.trip?.dates?.start) } label: { Label("Schedule", systemImage: "calendar.badge.plus").labelStyle(.titleAndIcon) }
                    .foregroundStyle(theme.muted).accessibilityLabel("Schedule \(item.name)")
            }
        }
        .font(.subheadline).buttonStyle(.pressable)
    }
    private var votes: some View {
        HStack(alignment: .top, spacing: 8) {
            // The first label, not its tap area, lines up with the text above. A wider line would need another inset.
            VoteScale(item: item, room: room, behind: behind).frame(maxWidth: 304).padding(.leading, -22)
            Spacer(minLength: 0)
            options
        }
    }
    private var options: some View {
        Menu("Options for \(item.name)", systemImage: "ellipsis") {
            Button("Edit", systemImage: "pencil") { navigator.sheet = .item(item.id) }
            // Tapping the item goes to the page it came from, so its own link is here.
            if source != nil, let href = item.href.flatMap(URL.init) { Button("Open link", systemImage: "safari") { openURL(href) } }
            Button("Remove", systemImage: "trash", role: .destructive) { isRemoving = true }
        }
            .labelStyle(.iconOnly).font(.subheadline).foregroundStyle(theme.muted).frame(width: 44, height: 40, alignment: .trailing).contentShape(.rect).buttonStyle(.pressable)
    }
    private var done: some View {
        Button(isDone ? "Mark \(item.name) not done" : "Mark \(item.name) done", systemImage: isDone ? "checkmark.circle.fill" : "circle") { room.setDone(item, !isDone) }
            .labelStyle(.iconOnly).font(.title2).foregroundStyle(isDone ? theme.accent : hasPhoto ? .white : theme.muted).contentTransition(.symbolEffect(.replace))
            .frame(width: 44, height: 44).contentShape(.rect).buttonStyle(.pressable)
            .padding(.leading, -11).padding(.trailing, -4).padding(.vertical, -10)
    }
    /// The page it came from, at the item, or else its own link.
    private func open() {
        if let source {
            navigator.listTarget = item.id
            navigator.openPage(source)
        } else if let href = item.href.flatMap(URL.init) { openURL(href) }
    }
}

/// What the group makes of an item. Each tap turns it to the next choice, and it sits flush in the photo's corner.
private struct StatusButton: View {
    let item: ListItem
    let list: TripList
    let room: Room
    let isOnPhoto: Bool
    /// Where the taps have got to, before it is saved.
    @State private var turned: ItemState?
    @Environment(\.theme) private var theme

    private var state: ItemState { turned ?? item.state }
    private var next: ItemState {
        let states: [ItemState] = list.picksOne ? [.idea, .pick, .backup] : [.idea, .pick]
        return states[((states.firstIndex(of: state) ?? 0) + 1) % states.count]
    }
    private var look: (symbol: String, ink: Color, fill: Color) {
        switch state {
        case .pick: ("checkmark", theme.accentInk, theme.accent)
        case .backup: ("2.circle", theme.surface, theme.warn)
        default: ("lightbulb", isOnPhoto ? .white : theme.dim, isOnPhoto ? .black.opacity(0.55) : theme.soft)
        }
    }

    var body: some View {
        let look = look
        Button(action: turn) {
            HStack(spacing: 6) {
                Image(systemName: look.symbol).contentTransition(.symbolEffect(.replace))
                Text(state.label).contentTransition(.interpolate)
            }
            .font(.subheadline.weight(.semibold)).foregroundStyle(look.ink)
            .fixedSize().padding(.horizontal, 14).frame(minHeight: 44)
            // It would otherwise run on beneath Duo's side bar.
            .background(look.fill, ignoresSafeAreaEdges: []).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .animation(Motion.quick, value: state)
        .sensoryFeedback(.selection, trigger: state)
        .accessibilityLabel("Status of \(item.name)").accessibilityValue(state.label)
        .task(id: turned) {
            guard turned != nil else { return }
            try? await Task.sleep(for: .seconds(1.2))
            if !Task.isCancelled { save() }
        }
        .onDisappear(perform: save)
        .feedback("StatusButton", data: state.rawValue)
    }
    /// A pick or backup takes the place of the last one, so in a list that has only one, passing through a choice doesn't count as making it.
    private func turn() {
        if list.picksOne { turned = next } else { room.setState(item, next) }
    }
    private func save() {
        if let turned, turned != item.state { room.setState(item, turned) }
        turned = nil
    }
}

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

/// One line from "No" to "Must", in the same order as the buttons in cards. Everyone's picture stands where they voted, and
/// the line fills from "No" up to your own vote.
private struct VoteScale: View {
    let item: ListItem
    let room: Room
    /// What the scale is drawn on, for the gaps around dots and faces.
    let behind: Color
    /// How often each stop got this person's vote here, which is what plays its motion.
    @State private var casts: [VoteLevel: Int] = [:]
    @Namespace private var faces
    @Environment(\.theme) private var theme
    private static let levels = VoteLevel.all
    private static let height = 26.0

    var body: some View {
        let mine = item.votes[room.user], tone = mine == "no" ? theme.danger : theme.accent
        let place = mine.flatMap(Self.levels.firstIndex) ?? 0
        HStack(spacing: 0) {
            ForEach(Array(Self.levels.enumerated()), id: \.element) { index, level in stop(level, isMine: mine == level, isReached: index < place, tone) }
        }
        .background(alignment: .top) {
            // Between the centers of the first and last of five equal stops.
            GeometryReader { area in
                let step = area.size.width / Double(Self.levels.count)
                ZStack(alignment: .leading) {
                    theme.line
                    tone.frame(width: step * Double(place))
                }
                .frame(width: step * Double(Self.levels.count - 1), height: 2)
                .offset(x: step / 2, y: Self.height / 2 - 1)
            }
            .accessibilityHidden(true)
        }
        .animation(Motion.settle, value: item.votes)
        .accessibilityElement(children: .contain).accessibilityLabel("Your vote on \(item.name)")
        .feedback("VoteScale", data: item.votes)
    }
    private func stop(_ level: VoteLevel, isMine: Bool, isReached: Bool, _ tone: Color) -> some View {
        let voters = room.members.filter { item.votes[$0.id] == level }.sorted { $0.id == room.user && $1.id != room.user }
        let shown = voters.count > 3 ? Array(voters.prefix(2)) : voters
        return Button {
            if !isMine { casts[level, default: 0] += 1 }
            room.vote(item, isMine ? nil : level)
        } label: {
            VStack(spacing: 5) {
                HStack(spacing: -3) {
                    ForEach(shown) { voter in
                        AvatarView(member: voter, room: room, size: 22, border: voter.id == room.user ? tone : behind)
                            .matchedGeometryEffect(id: voter.id, in: faces)
                            .zIndex(voter.id == room.user ? 1 : 0)
                    }
                    if voters.count > shown.count { Text("+\(voters.count - shown.count)").font(.caption2.weight(.semibold)).padding(.leading, 10) }
                    if voters.isEmpty { Circle().fill(isReached ? tone : theme.edge).frame(width: 9, height: 9).padding(3).background(behind, in: .circle) }
                }
                .frame(height: Self.height)
                .modifier(VoteCast(level: level, count: casts[level] ?? 0, tone: theme.accent))
                Text(level.label).font(.caption.weight(isMine ? .bold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
                    .foregroundStyle(isMine ? tone : voters.isEmpty ? theme.muted : theme.dim)
            }
            .frame(maxWidth: .infinity).frame(minHeight: 50, alignment: .top)
            .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityLabel(voters.isEmpty ? level.label : "\(level.label): \(voters.map(\.name).joined(separator: ", "))")
        .accessibilityAddTraits(isMine ? .isSelected : [])
    }
}

private struct AddItem: View {
    let list: TripList
    let room: Room
    @State private var text = ""
    @State private var isAdding = false
    @FocusState private var isFocused: Bool
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 12) {
            if isAdding { ProgressView().controlSize(.small).frame(width: 20) } else { Image(systemName: "plus").foregroundStyle(theme.accent).frame(width: 20).accessibilityHidden(true) }
            TextField("Add an idea or paste a link", text: $text).submitLabel(.done).focused($isFocused).onSubmit(add).disabled(isAdding).accessibilityLabel("Add to \(list.name)")
        }
        .frame(minHeight: 54)
        .overlay(alignment: .top) { Hairline() }
        .modifier(PagePadding())
        .feedback("AddItem", data: list.name)
    }
    private func add() {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !isAdding else { return }
        isAdding = true
        Task {
            var operation: [String: JSON] = ["op": "add-item", "list": .string(list.id), "name": .string(String(value.prefix(120)))]
            if value.wholeMatch(of: /(?i)https?:\/\/\S+/) != nil, value.utf16.count <= 2048, let url = URL(string: value), let host = url.host() {
                await Previews.shared.load(value, room: room)
                let preview = Previews.shared.preview(value)
                let title = preview?.title.trimmingCharacters(in: .whitespaces) ?? ""
                operation["name"] = .string(String((title.isEmpty ? host.replacing(/^www\./, with: "") : title).prefix(120)))
                operation["href"] = .string(value)
                if let image = preview?.image, image.hasPrefix("http"), image.utf16.count <= 2048 { operation["photo"] = .string(image) }
            }
            if await room.updateLists(operation).value { text = "" }
            isAdding = false
            // Ideas come in bunches.
            isFocused = true
        }
    }
}

private struct NewList: View {
    let room: Room
    /// Takes the new list's id.
    let done: (String) -> Void
    @State private var name = ""
    @State private var kind = "several"
    @State private var type: String?
    @State private var tracksDone = false
    @State private var isSaving = false
    @FocusState private var isFocused: Bool
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            TextField("Where to stay, dinner spots…", text: $name).focused($isFocused).submitLabel(.done).onSubmit(create).modifier(FieldStyle()).accessibilityLabel("List name")
            Picker("How many to pick", selection: $kind) {
                Text("Pick one").tag("one")
                Text("Pick several").tag("several")
            }
            .pickerStyle(.segmented)
            HStack {
                Text("Holds").accessibilityHidden(true)
                Spacer(minLength: 0)
                Picker("Holds", selection: Binding { type ?? room.kinds.first(where: \.isDefault)?.id ?? "" } set: { type = $0 }) {
                    ForEach(room.kinds) { Label($0.label, systemImage: $0.symbol).tag($0.id) }
                }
            }
            Toggle("Mark items as done", isOn: $tracksDone)
            Button("Add list", action: create).buttonStyle(.prominent).disabled(isSaving || name.trimmingCharacters(in: .whitespaces).isEmpty)
        }
        .onAppear { isFocused = true }
        .feedback(self)
    }
    private func create() {
        let value = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !isSaving else { return }
        isSaving = true
        Task {
            var list: [String: JSON] = ["name": .string(String(value.prefix(60))), "kind": .string(kind)]
            if let type { list["type"] = .string(type) }
            if tracksDone { list["trackDone"] = true }
            if let added = await room.addList(list) {
                name = ""
                done(added)
            }
            isSaving = false
        }
    }
}
