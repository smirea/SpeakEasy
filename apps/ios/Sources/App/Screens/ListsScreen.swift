import Core
import Feedback
import SwiftUI

/// The workspace's shared lists. Pictures run edge to edge, and everything else is type and space.
struct ListsScreen: View {
    let room: Room
    let navigator: Navigator
    @State private var folded: Set<String>
    @State private var isCreating = false
    /// What was new when the screen opened stays marked while the person reads it.
    @State private var since: Int
    @State private var highlighted: String?
    @Environment(\.theme) private var theme
    @Environment(\.hasSideBar) private var hasSideBar

    init(room: Room, navigator: Navigator) {
        self.room = room
        self.navigator = navigator
        _folded = State(initialValue: Store.read("lists-folded:\(room.space.id)") ?? [])
        _since = State(initialValue: room.trip?.seen ?? 0)
    }

    var body: some View {
        let lists = room.trip?.lists ?? []
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if isCreating || lists.isEmpty { NewList(room: room) { withAnimation(Motion.settle) { isCreating = false } }.modifier(PagePadding()).padding(.bottom, 24) }
                    ForEach(lists) { list in
                        ListSection(list: list, shown: room.lists?.lists.first { $0.id == list.id }, since: since, highlighted: highlighted,
                                    isFolded: folded.contains(list.id), room: room, navigator: navigator) { fold(list.id) }
                            .id(list.id)
                    }
                }
                .padding(.top, 8).padding(.bottom, 60)
            }
            .scrollDismissesKeyboard(.interactively)
            .task(id: navigator.listTarget) { await show(navigator.listTarget, proxy) }
        }
        .background(theme.surface)
        .navigationTitle("Lists")
        .navigationBarTitleDisplayMode(navigator.isCompact ? .large : .inline)
        .toolbar {
            if room.lists?.units.any == true { ToolbarItem(placement: .primaryAction) { UnitsMenu(room: room) } }
            ToolbarItem(placement: hasSideBar ? .bottomBar : .primaryAction) {
                Button("New list", systemImage: "plus") { withAnimation(Motion.settle) { isCreating.toggle() } }.disabled(lists.isEmpty)
            }
        }
        .onAppear { room.markListsSeen() }
        .onChange(of: room.freshItems.first?.item.n) { room.markListsSeen() }
        .onChange(of: room.isConnected) { room.markListsSeen() }
        .feedback(self)
    }
    private func fold(_ id: String) {
        withAnimation(Motion.settle) { _ = folded.contains(id) ? folded.remove(id) : folded.insert(id).memberAfterInsert }
        Store.write("lists-folded:\(room.space.id)", folded)
    }
    private func show(_ target: String?, _ proxy: ScrollViewProxy) async {
        guard let target, let list = room.trip?.lists.first(where: { $0.id == target || $0.items.contains { $0.id == target } }) else { return }
        if folded.contains(list.id) { fold(list.id) }
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        withAnimation(Motion.settle) { proxy.scrollTo(target, anchor: .top) }
        guard target != list.id else { return }
        highlighted = target
        try? await Task.sleep(for: .seconds(1.4))
        if highlighted == target { highlighted = nil }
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

private struct ListSection: View {
    let list: TripList
    let shown: ListsView.List?
    let since: Int
    let highlighted: String?
    let isFolded: Bool
    let room: Room
    let navigator: Navigator
    let fold: () -> Void
    @State private var isRenaming = false
    @State private var isDeleting = false
    @State private var name = ""
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Button(action: fold) {
                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .firstTextBaseline, spacing: 12) { title.lineLimit(1).fixedSize(); status.lineLimit(1).fixedSize() }
                        VStack(alignment: .leading, spacing: 3) { title; status }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .accessibilityAddTraits(.isHeader).accessibilityValue(isFolded ? "Collapsed" : "Expanded")
                options
            }
            .modifier(PagePadding())
            .padding(.top, 26).padding(.bottom, 12)
            if !isFolded {
                ForEach(shown?.items ?? []) { shown in
                    if let item = list.items.first(where: { $0.id == shown.id }) {
                        ItemRow(item: item, shown: shown, list: list, isFresh: item.n > since && item.author != room.user, isHighlighted: highlighted == item.id, room: room, navigator: navigator)
                            .id(item.id)
                    }
                }
                AddItem(list: list, room: room)
            }
        }
        .alert("Rename list", isPresented: $isRenaming) {
            TextField("List name", text: $name)
            Button("Cancel", role: .cancel) {}
            Button("Rename") {
                let next = name.trimmingCharacters(in: .whitespacesAndNewlines)
                if !next.isEmpty, next != list.name { edit(["name": .string(String(next.prefix(60)))]) }
            }
        }
        .confirmationDialog("Delete \(list.name)?", isPresented: $isDeleting, titleVisibility: .visible) {
            Button("Delete list", role: .destructive) { room.updateLists(["op": "remove-list", "list": .string(list.id)]) }
        } message: { Text(list.items.isEmpty ? "The list is empty." : "Its \(list.items.count) item\(list.items.count == 1 ? "" : "s") and their votes go with it.") }
        .feedback("List", data: (name: list.name, kind: list.kind, items: list.items.count, folded: isFolded))
    }

    private var title: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(list.name).font(theme.title(27)).multilineTextAlignment(.leading)
            Image(systemName: "chevron.down").font(.footnote.weight(.bold)).foregroundStyle(theme.muted).rotationEffect(.degrees(isFolded ? -90 : 0))
        }
    }
    private var status: some View {
        HStack(spacing: 5) {
            if shown?.status.settled == true { Image(systemName: "checkmark").font(.caption.weight(.bold)) }
            Text(shown?.status.text ?? "").contentTransition(.numericText())
        }
        .font(.subheadline).foregroundStyle(shown?.status.settled == true ? theme.accent : theme.muted)
    }
    private var options: some View {
        Menu("Options for \(list.name)", systemImage: "ellipsis") {
            Picker("How many to pick", selection: Binding { list.kind } set: { edit(["kind": .string($0)]) }) {
                Text("Pick one").tag("one")
                Text("Pick several").tag("several")
            }
            .pickerStyle(.inline).labelsHidden()
            Toggle("Mark items as done", isOn: Binding { list.trackDone == true } set: { edit(["trackDone": .bool($0)]) })
            let order = room.trip?.lists.map(\.id) ?? [], place = order.firstIndex(of: list.id) ?? 0
            if order.count > 1 {
                Section {
                    Button("Move up", systemImage: "arrow.up") { move(order, place, -1) }.disabled(place == 0)
                    Button("Move down", systemImage: "arrow.down") { move(order, place, 1) }.disabled(place == order.count - 1)
                }
            }
            Section {
                Button("Rename", systemImage: "pencil") { name = list.name; isRenaming = true }
                Button("Delete list", systemImage: "trash", role: .destructive) { isDeleting = true }
            }
        }
        .labelStyle(.iconOnly).font(.title3).foregroundStyle(theme.muted).frame(width: 44, height: 44, alignment: .trailing).contentShape(.rect)
    }
    private func edit(_ change: [String: JSON]) {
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
    let room: Room
    let navigator: Navigator
    @State private var hasNoPhoto = false
    @State private var isRemoving = false
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    private var source: Artifact? { item.source.flatMap { id in room.state.artifacts.first { $0.id == id } } }
    private var isDone: Bool { list.trackDone == true && item.done == true }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let photo = item.photo, !hasNoPhoto {
                Button(action: open) {
                    Color.clear.frame(height: 230).overlay {
                        RemoteImage(path: room.previewImagePath(photo), room: room, points: 760) { failed in
                            theme.soft.onChange(of: failed, initial: true) { if failed { hasNoPhoto = true } }
                        }
                        .scaledToFill()
                    }
                    .clipped().contentShape(.rect)
                }
                .buttonStyle(.pressable).accessibilityLabel("Open \(item.name)")
                .feedback("ItemPhoto", data: item.name)
            }
            VStack(alignment: .leading, spacing: 12) {
                heading
                if item.rating != nil || shown.map != nil || !shown.facts.isEmpty { facts }
                if !shown.note.isEmpty { InlineText(items: shown.note, room: room).foregroundStyle(theme.dim) }
                votes
            }
            .modifier(PagePadding())
        }
        .opacity(isDone ? 0.55 : 1)
        .padding(.top, item.photo == nil || hasNoPhoto ? 18 : 0).padding(.bottom, 26)
        .background(isHighlighted ? theme.accentSoft : .clear)
        .animation(.easeOut(duration: 0.4), value: isHighlighted)
        .animation(Motion.quick, value: item)
        .overlay(alignment: .top) { if item.photo == nil || hasNoPhoto { Hairline().modifier(PagePadding()) } }
        .confirmationDialog("Remove \(item.name)?", isPresented: $isRemoving, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { room.updateLists(["op": "remove-item", "item": .string(item.id)]) }
        }
        .sensoryFeedback(.selection, trigger: item.votes[room.user])
        .sensoryFeedback(.success, trigger: item.done) { $1 == true }
        .feedback(self)
    }

    private var heading: some View {
        HStack(alignment: .top, spacing: 14) {
            HStack(alignment: .top, spacing: 0) {
            if list.trackDone == true { done }
            Button(action: open) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    if isFresh { Circle().fill(theme.accent).frame(width: 8, height: 8).accessibilityLabel("New") }
                    Text(item.name).font(.title3.weight(.semibold)).strikethrough(isDone).multilineTextAlignment(.leading)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.pressable)
            }
            Spacer(minLength: 0)
            if let price = shown.total ?? shown.perPerson {
                VStack(alignment: .trailing, spacing: 0) {
                    Text(price).font(.title3.weight(.semibold)).monospacedDigit().contentTransition(.numericText())
                    Text(shown.total == nil ? "per person" : shown.perPerson.map { "\($0) per person" } ?? "total").font(.footnote).foregroundStyle(theme.muted)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
    private var facts: some View {
        FlowLayout(spacing: 14) {
            if let rating = item.rating {
                Text("★ \(rating.formatted())\(item.reviews.map { " (\($0.formatted()))" } ?? "")").monospacedDigit().accessibilityLabel("Rated \(rating.formatted())")
            }
            if let map = shown.map.flatMap(URL.init) {
                Link(destination: map) { Label(item.place ?? "Map", systemImage: "mappin.and.ellipse").labelStyle(.titleAndIcon).lineLimit(1) }.foregroundStyle(theme.accent)
            }
            ForEach(Array(shown.facts.enumerated()), id: \.offset) { InlineText(items: $1, room: room, font: .subheadline) }
        }
        .font(.subheadline).foregroundStyle(theme.dim)
    }
    /// One line wherever it fits. A narrow screen shortens the status to its symbol, then scrolls the votes, so voting never changes the row's height.
    private var votes: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 4) { voteButtons; Spacer(minLength: 8); state(isShort: false) }
            HStack(spacing: 2) { voteButtons; Spacer(minLength: 0); state(isShort: true) }
            HStack(spacing: 8) {
                ScrollView(.horizontal) { HStack(spacing: 2) { voteButtons } }.scrollIndicators(.hidden)
                state(isShort: true)
            }
        }
        .padding(.leading, -10)
    }
    private var voteButtons: some View {
        ForEach(VoteLevel.all, id: \.self) { level in
            let voters = room.members.filter { item.votes[$0.id] == level }, isMine = item.votes[room.user] == level
            Button { room.vote(item, isMine ? nil : level) } label: {
                HStack(spacing: 6) {
                    Text(level.label)
                    if !voters.isEmpty { AvatarStack(members: voters, room: room, size: 18) }
                }
                .font(.subheadline.weight(isMine ? .semibold : .regular))
                .foregroundStyle(isMine ? theme.accentStrong : voters.isEmpty ? theme.muted : theme.ink)
                .fixedSize()
                .padding(.horizontal, 10).frame(height: 36)
                .background(isMine ? theme.accentSoft : .clear, in: .capsule)
                .contentShape(.capsule)
            }
            .buttonStyle(.pressable)
            .accessibilityLabel(voters.isEmpty ? level.label : "\(level.label): \(voters.map(\.name).joined(separator: ", "))")
            .accessibilityAddTraits(isMine ? .isSelected : [])
        }
    }
    private var done: some View {
        Button(isDone ? "Mark \(item.name) not done" : "Mark \(item.name) done", systemImage: isDone ? "checkmark.circle.fill" : "circle") { room.setDone(item, !isDone) }
            .labelStyle(.iconOnly).font(.title2).foregroundStyle(isDone ? theme.accent : theme.muted).contentTransition(.symbolEffect(.replace))
            .frame(width: 44, height: 44).contentShape(.rect).buttonStyle(.pressable)
            .padding(.leading, -11).padding(.trailing, -4).padding(.vertical, -10)
    }
    private func state(isShort: Bool) -> some View {
        Menu {
            Picker("Status", selection: Binding { item.state } set: { room.setState(item, $0) }) {
                ForEach(list.picksOne ? [ItemState.pick, .backup, .idea] : [.pick, .idea], id: \.self) { Label($0.label, systemImage: symbol($0)).tag($0) }
            }
            .pickerStyle(.inline).labelsHidden()
            if let href = item.href.flatMap(URL.init) { Button("Open link", systemImage: "safari") { openURL(href) } }
            Button("Remove", systemImage: "trash", role: .destructive) { isRemoving = true }
        } label: {
            HStack(spacing: 5) {
                Image(systemName: symbol(item.state)).contentTransition(.symbolEffect(.replace))
                if !isShort { Text(item.state.label) }
            }
            .font(.subheadline.weight(.semibold)).foregroundStyle(item.state == .pick ? theme.accent : item.state == .backup ? theme.warn : theme.muted)
            .fixedSize().frame(minWidth: 28, minHeight: 36, alignment: .trailing).contentShape(.rect)
        }
        .accessibilityLabel("Status of \(item.name)").accessibilityValue(item.state.label)
        .feedback("ItemState", data: item.state.rawValue)
    }
    private func symbol(_ state: ItemState) -> String {
        state == .pick ? "checkmark.seal.fill" : state == .backup ? "bookmark.fill" : "lightbulb"
    }
    /// The page it came from, at the item, or else its own link.
    private func open() {
        if let source {
            navigator.listTarget = item.id
            navigator.openPage(source)
        } else if let href = item.href.flatMap(URL.init) { openURL(href) }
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
    let done: () -> Void
    @State private var name = ""
    @State private var kind = "several"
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
            var operation: [String: JSON] = ["op": "add-list", "name": .string(String(value.prefix(60))), "kind": .string(kind)]
            if tracksDone { operation["trackDone"] = true }
            if await room.updateLists(operation).value {
                name = ""
                done()
            }
            isSaving = false
        }
    }
}
