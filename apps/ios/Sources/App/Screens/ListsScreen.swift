import Core
import Feedback
import SwiftUI

/// The workspace's shared lists, one at a time under their tabs. Pictures run edge to edge, and everything else is type and space.
struct ListsScreen: View {
    let room: Room
    let navigator: Navigator
    @State private var isCreating = false
    /// What was new when the screen opened stays marked while the person reads it.
    @State private var since: (seen: Int, looked: [String: Int])
    @State private var highlighted: String?
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var width
    @Environment(\.pageMargin) private var margin
    @Environment(\.hasSideBar) private var hasSideBar

    init(room: Room, navigator: Navigator) {
        self.room = room
        self.navigator = navigator
        _since = State(initialValue: (room.trip?.seen ?? 0, room.listsLooked))
    }

    var body: some View {
        let lists = room.trip?.lists ?? [], current = navigator.shownList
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
        // Two columns need the room, and pictures reach the edges either way.
        .environment(\.pageMargin, width >= 700 ? 20 : margin)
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
        .swipeActionsContainer()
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
        withAnimation(Motion.quick) { navigator.list = id }
    }
    private func show(_ target: String?, _ proxy: ScrollViewProxy) async {
        guard let target, let list = room.trip?.lists.first(where: { $0.items.contains { $0.id == target } }) else { return }
        choose(list.id)
        // Unfolds its section, so there is something to scroll to.
        highlighted = target
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        withAnimation(Motion.settle) { proxy.scrollTo(target, anchor: .top) }
        try? await Task.sleep(for: .seconds(1.4))
        if highlighted == target { highlighted = nil }
        // Opening the same one again brings it back into view.
        if navigator.listTarget == target { navigator.listTarget = nil }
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
        if units?.timeFormat ?? true { choices("Time", .timeFormat, ["12h", "24h"]) { $0 == "12h" ? "12-hour" : "24-hour" } }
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
    /// The order when the person opened the list. Nothing moves under their finger, whoever votes.
    @State private var held: ListOrder?
    /// What agents only mentioned stays out of the way until someone looks for it.
    @State private var showsSuggestions = false
    /// What people moved to the dumpster stays folded at the bottom of the list.
    @State private var showsDumpster = false
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var width
    @Environment(\.pageMargin) private var margin

    private enum Row: Identifiable {
        case suggestions(count: Int), item(LiveDocument.Row)
        var id: String {
            switch self {
            case .suggestions: "suggestions"
            case .item(let row): row.id
            }
        }
    }
    /// The open folds of every list in the workspace.
    private var foldsKey: String { "list-folds:\(room.space.id)" }
    private var fold: String { "\(list.id):suggested" }
    private var dumpsterFold: String { "\(list.id):dumpster" }
    private func rows(_ order: ListOrder) -> [Row] {
        let known = Dictionary((shown?.items ?? []).map { ($0.id, $0) }) { $1 }
        func items(_ ids: [String]) -> [Row] { (ids.filter { !isTask($0) } + ids.filter(isTask)).compactMap { known[$0].map(Row.item) } }
        let suggested = items(order.suggested)
        return items(order.items) + (suggested.isEmpty ? [] : [.suggestions(count: order.suggested.count { known[$0] != nil && room.items[$0]?.suggested == true })] + (showsSuggestions ? suggested : []))
    }
    private func trashedRows(_ order: ListOrder) -> [LiveDocument.Row] {
        let known = Dictionary((shown?.items ?? []).map { ($0.id, $0) }) { $1 }
        let ids = order.trashed
        return (ids.filter { !isTask($0) } + ids.filter(isTask)).compactMap { known[$0] }
    }
    /// Everything people choose between is the same card, with a photo or without. Only a task, which nobody votes on, is a line, below them.
    private func isTask(_ id: String) -> Bool { room.items[id]?.type == "task" }

    var body: some View {
        // A suggestion kept while they are folded away joins the list, or it would be out of sight.
        let order = room.script.order(of: list.id, holding: held.map { ListOrder(items: $0.items, suggested: showsSuggestions ? $0.suggested : [], trashed: $0.trashed) }) ?? ListOrder()
        let isWide = width > 620, rows = rows(order), trashed = trashedRows(order), inset = width >= 700 ? margin : 0
        Columns(count: max(2, Int(width / 250))) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                switch row {
                case .suggestions(let count): heading(count).layoutValue(key: Columns.Spans.self, value: true)
                case .item(let row):
                    if let item = room.items[row.id] {
                        let isFresh = item.n > since && item.author != room.user, isTracked = list.trackDone == true
                        if item.type != "task" {
                            // A yes or no needs the whole top of a narrow card.
                            ItemCard(row: row, room: room, tag: item.suggested == true ? nil : order.suggested.contains(item.id) ? "Kept" : isFresh ? "New" : nil, isTracked: isTracked && item.suggested != true, isListed: true)
                                .frame(height: isWide ? 320 : 236).padding(.bottom, 2).modifier(Marked(isOn: highlighted == item.id)).id(item.id)
                        } else {
                            TaskLine(row: row, item: item, isFresh: isFresh, isHighlighted: highlighted == item.id, hasLine: index > 0 && isTask(rows[index - 1].id), room: room, navigator: navigator)
                                .layoutValue(key: Columns.Spans.self, value: true).id(item.id)
                        }
                    }
                }
            }
            AddItem(list: list, room: room).layoutValue(key: Columns.Spans.self, value: true)
            if !trashed.isEmpty {
                dumpsterHeading(trashed.count).layoutValue(key: Columns.Spans.self, value: true)
                if showsDumpster {
                    ForEach(Array(trashed.enumerated()), id: \.element.id) { index, row in
                        if let item = room.items[row.id] {
                            if item.type != "task" {
                                ItemCard(row: row, room: room, isTracked: false, isListed: true)
                                    .frame(height: isWide ? 320 : 236).padding(.bottom, 2).modifier(Marked(isOn: highlighted == item.id)).id(item.id)
                            } else {
                                TaskLine(row: row, item: item, isFresh: false, isHighlighted: highlighted == item.id, hasLine: index > 0 && isTask(trashed[index - 1].id), room: room, navigator: navigator)
                                    .layoutValue(key: Columns.Spans.self, value: true).id(item.id)
                            }
                        }
                    }
                }
            }
        }
        // In a wide pane the cards line up with the words. On a phone they run to both edges.
        .environment(\.pageMargin, margin - inset).padding(.horizontal, inset)
        .animation(Motion.settle, value: order)
        .onAppear {
            let folds: [String] = Store.read(foldsKey) ?? []
            showsSuggestions = folds.contains(fold)
            showsDumpster = folds.contains(dumpsterFold)
        }
        // What arrives while the list is open keeps its place from then on too.
        .onChange(of: order, initial: true) { held = order }
        .onChange(of: highlighted, initial: true) { _, target in
            if let target, order.suggested.contains(target) { showSuggestions(true) }
            if let target, order.trashed.contains(target) { showDumpster(true) }
        }
        .feedback("List", data: (name: list.name, kind: list.kind, items: list.items.count))
    }

    private func showSuggestions(_ shows: Bool) {
        withAnimation(Motion.settle) { showsSuggestions = shows }
        Store.update(foldsKey) { [fold] (folds: inout [String]) in
            folds.removeAll { $0 == fold }
            if shows { folds.append(fold) }
        }
    }
    private func showDumpster(_ shows: Bool) {
        withAnimation(Motion.settle) { showsDumpster = shows }
        Store.update(foldsKey) { [dumpsterFold] (folds: inout [String]) in
            folds.removeAll { $0 == dumpsterFold }
            if shows { folds.append(dumpsterFold) }
        }
    }
    private func heading(_ count: Int) -> some View {
        Button { showSuggestions(!showsSuggestions) } label: {
            HStack(spacing: 7) {
                Text("Suggestions").fontWeight(.semibold)
                if count > 0 { Text("\(count)").foregroundStyle(theme.muted).monospacedDigit().contentTransition(.numericText()) }
                Image(systemName: "chevron.right").font(.footnote.weight(.bold)).rotationEffect(.degrees(showsSuggestions ? 90 : 0)).foregroundStyle(theme.muted).accessibilityHidden(true)
                Spacer(minLength: 0)
            }
            .font(.title3).foregroundStyle(theme.ink)
            .frame(minHeight: 44).modifier(PagePadding()).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(showsSuggestions ? "Open" : "Folded")
        .feedback("ListSuggestions", data: (count: count, isOpen: showsSuggestions))
    }
    private func dumpsterHeading(_ count: Int) -> some View {
        Button { showDumpster(!showsDumpster) } label: {
            HStack(spacing: 7) {
                Image(systemName: "trash").font(.subheadline).foregroundStyle(theme.muted).accessibilityHidden(true)
                Text("Dumpster").fontWeight(.semibold)
                Text("\(count)").foregroundStyle(theme.muted).monospacedDigit().contentTransition(.numericText())
                Image(systemName: "chevron.right").font(.footnote.weight(.bold)).rotationEffect(.degrees(showsDumpster ? 90 : 0)).foregroundStyle(theme.muted).accessibilityHidden(true)
                Spacer(minLength: 0)
            }
            .font(.headline).foregroundStyle(theme.muted)
            .frame(minHeight: 44).padding(.top, 12).modifier(PagePadding()).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(showsDumpster ? "Open" : "Folded")
        .feedback("ListDumpster", data: (count: count, isOpen: showsDumpster))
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
            } message: { list in Text(list.items.isEmpty ? "The list is empty." : "Messages, pages and the itinerary keep showing its \(list.items.count) item\(list.items.count == 1 ? "" : "s").") }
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

/// A task in one line.
private struct TaskLine: View {
    let row: LiveDocument.Row
    let item: ListItem
    let isFresh: Bool
    let isHighlighted: Bool
    let hasLine: Bool
    let room: Room
    let navigator: Navigator
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var width
    @Environment(\.openURL) private var openURL

    var body: some View {
        let isDone = item.done == true, isTrashed = item.trashed == true
        HStack(alignment: .top, spacing: 0) {
            check(isDone, isTrashed: isTrashed)
            words(isDone, isTrashed: isTrashed).frame(maxWidth: .infinity, alignment: .leading)
            if isTrashed { DumpsterButtons(item: item, room: room) }
        }
        .padding(.vertical, 8)
        .modifier(PagePadding())
        .background(isHighlighted || item.state == .pick ? theme.accentSoft.opacity(isHighlighted ? 1 : 0.5) : .clear, ignoresSafeAreaEdges: [])
        .overlay(alignment: .top) { if hasLine { Hairline().modifier(PagePadding()) } }
        .animation(.easeOut(duration: 0.4), value: isHighlighted)
        .animation(Motion.quick, value: item)
        .contentShape(.rect)
        .swipes(item, room: room, isOn: item.suggested == true && !isTrashed)
        .contextMenu { ItemActions(row: row, item: item, room: room) }
        .feedback("TaskLine", data: (name: item.name, state: item.state.rawValue, isDone: isDone))
    }
    private func words(_ isDone: Bool, isTrashed: Bool) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Button { openURL(AppLink.item(item.id).url) } label: {
                Text("\(Text(isFresh && !isTrashed ? "● " : "").font(.caption2).foregroundStyle(theme.accent))\(Text(item.name).fontWeight(.semibold).strikethrough(isDone))\(facts.map { Text("   \($0)").font(.subheadline).foregroundStyle(theme.muted) } ?? Text(""))")
                    .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 28, alignment: .leading).contentShape(.rect)
            }
            .buttonStyle(.pressable)
            ForEach(row.plans ?? []) { plan in
                Button { navigator.sheet = .item(item.id, plan: plan.plan) } label: { Text(plan.text + (plan.confirmed ? ", booked" : ", planned")).foregroundStyle(plan.confirmed ? theme.accent : theme.dim).frame(minHeight: 30).contentShape(.rect) }
                    .font(.subheadline).buttonStyle(.pressable).feedback("ItemPlan", data: plan.text)
            }
            if !row.note.isEmpty { InlineText(items: row.note, room: room, font: .subheadline).foregroundStyle(theme.dim) } else if let summary = row.summary { Text(summary).font(.subheadline).foregroundStyle(theme.muted).lineLimit(2) }
        }
        .opacity(isDone || isTrashed ? 0.6 : 1)
    }
    private var facts: Text? {
        guard let lead = row.lead else { return nil }
        let first = [lead.price.map { Text($0).fontWeight(.semibold).foregroundStyle(theme.ink) }, lead.rating.map { Text("\(Text("★").foregroundStyle(theme.accent)) \($0)") }, Text.facts(lead.facts)].compactMap(\.self)
        guard let start = first.first else { return nil }
        return first.dropFirst().reduce(start) { Text("\($0)   \($1)") }
    }
    private func check(_ isDone: Bool, isTrashed: Bool) -> some View {
        Button(isDone ? "Mark \(item.name) not done" : "Mark \(item.name) done", systemImage: isDone ? "checkmark.square.fill" : "square") { room.setDone(item, !isDone) }
            .labelStyle(.iconOnly).font(.title2).foregroundStyle(isDone ? theme.accent : theme.muted).contentTransition(.symbolEffect(.replace))
            .frame(width: 44, height: 44).contentShape(.rect).buttonStyle(.pressable)
            .padding(.leading, -11).padding(.vertical, -8).opacity(isTrashed ? 0.5 : 1).disabled(isTrashed).sensoryFeedback(.success, trigger: isDone) { $1 }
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
        .modifier(PagePadding())
        .feedback("AddItem", data: list.name)
    }
    private func add() {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !isAdding else { return }
        isAdding = true
        Task {
            var operation: [String: JSON] = ["op": "add-item", "list": .string(list.id), "name": .string(String(value.prefix(120)))]
            // The server looks up what is behind a link: its name, pictures, price and hours.
            if value.wholeMatch(of: /(?i)https?:\/\/\S+/) != nil, value.utf16.count <= 2048, let host = URL(string: value)?.host() {
                operation["name"] = .string(String(host.replacing(/^www\./, with: "").prefix(120)))
                operation["href"] = .string(value)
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
