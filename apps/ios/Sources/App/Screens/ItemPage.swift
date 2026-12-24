import Core
import Feedback
import SwiftUI

/// Everything known about one place, so nobody has to look it up. It opens over whatever was being read.
struct ItemPage: View {
    let item: ListItem
    /// The one of its times it was opened from.
    @State var plan: String?
    let room: Room
    let navigator: Navigator
    @State private var opened: Int?
    @State private var showsWeek = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.openURL) private var openURL

    /// The way Google writes it, so 4 reads as a rating and not as a count.
    private static let rating = FloatingPointFormatStyle<Double>.number.precision(.fractionLength(1...2))
    private var source: Artifact? { item.source.flatMap { id in item.refs?.contains { $0.page == id } == true ? nil : room.state.artifacts.first { $0.id == id } } }
    private var attached: Set<Int> { Set(item.refs?.compactMap(\.message) ?? []) }
    /// Where it came up last, newest first.
    private var talk: [Message] { room.messages.filter { !$0.deleted && $0.text.contains(item.id) && !attached.contains($0.seq) }.suffix(3).reversed() }

    var body: some View {
        if let about = room.about(item.id, plan: plan) {
            // Once it is booked, nobody needs to vote on it first.
            let isSettled = about.plans.contains(where: \.confirmed) && item.type != "task"
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if !about.photos.isEmpty {
                        PhotoPages(photos: about.photos, room: room, points: 900, setCover: { room.setCover(item, $0) }) { opened = $0 }
                            .frame(height: 300)
                            .modifier(PhotoViewer(photos: about.photos.map { .init(src: $0) }, room: room, opened: $opened))
                            .overlay(alignment: .bottom) { Over(name: item.name, rating: item.rating?.formatted(Self.rating), reviews: about.reviews, price: about.over, size: .large, inset: margin) }
                    }
                    heading(about).padding(.bottom, 14)
                    if !about.plans.isEmpty { plans(about) }
                    if !about.proposals.isEmpty { section { ForEach(about.proposals) { ChangeLine(change: $0, room: room) } } }
                    if !about.plans.isEmpty || item.refs?.isEmpty == false { ItemRefs(item: item, room: room, navigator: navigator, canEdit: true).padding(.vertical, 6) }
                    if item.trashed == true { trashedBanner(about) }
                    else if item.suggested == true { suggestion(about) }
                    if !isSettled { vote }
                    if !about.note.isEmpty || about.summary != nil || !about.quotes.isEmpty { section { words(about) } }
                    if !about.facts.isEmpty { section { facts(about) } }
                    if isSettled { vote }
                    if source != nil || !talk.isEmpty { mentions }
                    ItemHistory(item: item, room: room).padding(.vertical, 4)
                    if item.suggested != true, item.trashed != true {
                        Button(about.list == nil ? "Delete" : "Move to dumpster") {
                            navigator.sheet = nil
                            if about.list != nil { room.setTrashed(item, true) }
                            else { room.removeWithUndo(["op": "remove-item", "item": .string(item.id)], text: "Deleted \(item.name)") }
                        }
                        .font(.subheadline).foregroundStyle(theme.muted).buttonStyle(.pressable).frame(minHeight: 44).modifier(PagePadding()).padding(.bottom, 12)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .ignoresSafeArea(edges: about.photos.isEmpty ? [] : .top)
            .background(theme.surface)
            .modifier(SpokenTitle(item.name))
            .toolbar { actions(about) }
            .toolbarBackgroundVisibility(about.photos.isEmpty ? .automatic : .hidden, for: .navigationBar)
            .animation(Motion.settle, value: item)
            .feedback(self)
        }
    }

    private var vote: some View {
        section { if item.type == "task" { DoneButton(item: item, room: room) } else { ItemVote(item: item, room: room) } }
    }
    private func section(@ViewBuilder _ content: () -> some View) -> some View {
        content().frame(maxWidth: .infinity, alignment: .leading).modifier(PagePadding()).padding(.vertical, 10)
    }

    private func heading(_ about: ItemView) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            if about.photos.isEmpty { Text(item.name).font(theme.title(28)).accessibilityAddTraits(.isHeader) }
            line(about).foregroundStyle(theme.dim)
            if let map = about.map.flatMap(URL.init) {
                Button { openURL(map) } label: { Label(item.place ?? "Map", systemImage: "mappin.and.ellipse").labelStyle(.titleAndIcon).frame(minHeight: 34).contentShape(.rect) }
                    .foregroundStyle(theme.accent).buttonStyle(.pressable)
            } else if let place = item.place { Text(place).foregroundStyle(theme.dim) }
            if let moved = about.moved { Text("\(moved.text) since \(Format.day(Date(timeIntervalSince1970: moved.at / 1000)))").font(.subheadline).foregroundStyle(moved.up ? theme.warn : theme.accent) }
            if let priced = about.pricedFor { Text(priced).font(.subheadline).foregroundStyle(theme.muted) }
            if let today = about.today { hours(today, about.week) }
        }
        .modifier(PagePadding()).padding(.top, 14)
        .feedback("ItemHeading", data: item.name)
    }
    private func line(_ about: ItemView) -> Text {
        var parts: [Text] = []
        // The picture has the name, the rating and one price.
        if !about.photos.isEmpty { if let each = about.each { parts.append(Text(each)) } } else if let price = about.price { parts.append(Text("\(Text(price).fontWeight(.semibold).foregroundStyle(theme.ink))\(about.priceNote.map { $0.first?.isLetter == true ? " \($0)" : ", \($0)" } ?? "")")) }
        if about.photos.isEmpty, let rating = item.rating { parts.append(Text("\(Text("★").foregroundStyle(theme.accent)) \(rating.formatted(Self.rating))\(about.reviews.map { " (\($0))" } ?? "")")) }
        if !about.kind.isEmpty { parts.append(Text(about.kind)) }
        guard var line = parts.first else { return Text("") }
        for part in parts.dropFirst() { line = Text("\(line) · \(part)") }
        return line
    }
    /// Today's hours, which unfold to the week.
    private func hours(_ today: String, _ week: [ItemView.Day]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Button { withAnimation(Motion.settle) { showsWeek.toggle() } } label: {
                HStack(spacing: 8) {
                    Text(today).monospacedDigit()
                    if !week.isEmpty { Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(theme.muted).rotationEffect(.degrees(showsWeek ? 180 : 0)).accessibilityHidden(true) }
                }
                .foregroundStyle(theme.dim).frame(minHeight: 30).contentShape(.rect)
            }
            .buttonStyle(.pressable).disabled(week.isEmpty)
            if showsWeek {
                Grid(alignment: .leading, horizontalSpacing: 18, verticalSpacing: 4) {
                    ForEach(week, id: \.day) { day in GridRow { Text(day.day).foregroundStyle(theme.muted); Text(day.hours).monospacedDigit() } }
                }
                .font(.subheadline).transition(.opacity)
            }
        }
    }
    private func trashedBanner(_ about: ItemView) -> some View {
        section {
            HStack(spacing: 20) {
                Text(about.list.map { "In dumpster on \($0)" } ?? "Deleted").font(.subheadline).foregroundStyle(theme.dim).frame(maxWidth: .infinity, alignment: .leading)
                DumpsterButtons(item: item, room: room, canDelete: about.list != nil) { navigator.sheet = nil }
            }
        }
        .feedback("DumpsterBanner", data: item.name)
    }
    private func suggestion(_ about: ItemView) -> some View {
        section {
            HStack(spacing: 20) {
                Text("Suggested by \(room.member(item.author).name)\(about.list.map { " for \($0)" } ?? "")").font(.subheadline).foregroundStyle(theme.dim).frame(maxWidth: .infinity, alignment: .leading)
                SuggestionButtons(item: item, room: room) { navigator.sheet = nil }
            }
        }
        .feedback("Suggestion", data: item.name)
    }
    private func words(_ about: ItemView) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if !about.note.isEmpty { InlineText(items: about.note, room: room) }
            if let summary = about.summary { Text(summary).foregroundStyle(about.note.isEmpty ? theme.ink : theme.dim) }
            ForEach(Array(about.quotes.enumerated()), id: \.offset) { _, quote in
                Text("“\(quote.text)”\(quote.by.map { Text(" \($0)").font(.footnote).foregroundStyle(theme.muted) } ?? Text(""))").foregroundStyle(theme.dim)
            }
        }
        .lineSpacing(3)
        .feedback("ItemWords", data: about.quotes.count)
    }
    private func facts(_ about: ItemView) -> some View {
        FlowLayout(spacing: 26, lineSpacing: 9) {
            ForEach(Array(about.facts.enumerated()), id: \.offset) { _, fact in
                VStack(alignment: .leading, spacing: 1) {
                    if !fact.label.isEmpty { Text(fact.label).font(.footnote).foregroundStyle(theme.muted) }
                    InlineText(items: fact.value, room: room, font: .subheadline).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .font(.subheadline)
        .feedback("ItemFacts", data: about.facts.count)
    }
    /// The time it was opened from in full, and its other times below.
    private func plans(_ about: ItemView) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if let first = about.plans.first { PlanDetails(plan: first, item: item, room: room).padding(.vertical, 8) }
            ForEach(about.plans.dropFirst()) { other in
                Button { withAnimation(Motion.settle) { plan = other.plan } } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(other.text).fontWeight(.medium).monospacedDigit()
                        Spacer(minLength: 0)
                        Text(other.confirmed ? "Booked" : "Planned").foregroundStyle(other.confirmed ? theme.accent : theme.muted)
                    }
                    .font(.subheadline)
                }
                .buttonStyle(RowStyle())
            }
        }
    }
    /// The page it was first added from, and what was said about it since.
    private var mentions: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let source {
                Button { navigator.sheet = nil; navigator.openPage(source, at: item.id) } label: { Label(source.title, systemImage: "doc.text").labelStyle(.titleAndIcon).fontWeight(.medium) }.buttonStyle(RowStyle())
            }
            ForEach(talk) { message in
                Button { navigator.show(message.seq, thread: message.thread) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(room.member(message.author).name).fontWeight(.medium).layoutPriority(1)
                        Text(room.script.snippet(message)).foregroundStyle(theme.muted).frame(maxWidth: .infinity, alignment: .leading)
                        Text(Format.day(message.date)).font(.footnote).foregroundStyle(theme.muted).layoutPriority(1)
                    }
                    .font(.subheadline).lineLimit(1)
                }
                .buttonStyle(RowStyle())
            }
        }
        .padding(.vertical, 3)
        .feedback("ItemMentions", data: talk.count)
    }

    @ToolbarContentBuilder private func actions(_ about: ItemView) -> some ToolbarContent {
        let isPicked = item.state == .pick
        ToolbarItem(placement: .topBarTrailing) { Button("Close", systemImage: "xmark") { navigator.sheet = nil } }
        ToolbarItemGroup(placement: .bottomBar) {
            NavigationLink(value: Navigator.Sheet.plan(item: item.id, plan: nil, date: room.trip?.dates?.start)) { Label("Plan", systemImage: "calendar.badge.plus") }
            if about.list != nil, item.suggested != true, item.type != "task" {
                Button(isPicked ? "Picked" : "Pick", systemImage: isPicked ? "checkmark.circle.fill" : "checkmark.circle") { room.setState(item, isPicked ? .idea : .pick) }.tint(isPicked ? theme.accent : theme.ink)
                    .sensoryFeedback(.success, trigger: isPicked) { $1 }
                if room.trip?.item(item.id)?.list?.picksOne == true {
                    let isBackup = item.state == .backup
                    Button("Backup", systemImage: isBackup ? "2.circle.fill" : "2.circle") { room.setState(item, isBackup ? .idea : .backup) }.tint(isBackup ? theme.accent : theme.ink)
                }
            }
            Button("Discuss", systemImage: "bubble.left", action: discuss)
            NavigationLink(value: Navigator.Sheet.editItem(item.id)) { Label("Edit", systemImage: "pencil") }
            if let link = about.link, let url = URL(string: link.href) { Button(link.name, systemImage: link.name == "Maps" ? "map" : "safari") { openURL(url) } }
        }
    }
    /// Starts a message about it where the person was reading.
    private func discuss() {
        navigator.discuss("[\(item.name)](?item=\(item.id)) ")
    }
}

/// What to do with something sitting in the dumpster.
struct DumpsterButtons: View {
    let item: ListItem
    let room: Room
    /// An item that is on no list was deleted already.
    var canDelete = true
    var deleted: () -> Void = {}
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 20) {
            Button { withAnimation(Motion.settle) { room.setTrashed(item, false) } } label: { Text("Restore").fontWeight(.semibold).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect) }
            if canDelete { Button { deleted(); room.removeWithUndo(["op": "remove-item", "item": .string(item.id)], text: "Deleted \(item.name)") } label: { Text("Delete").foregroundStyle(theme.danger).frame(minHeight: 44).contentShape(.rect) } }
        }
        .font(.subheadline).buttonStyle(.pressable).fixedSize()
    }
}

/// What to do with something an agent only mentioned.
struct SuggestionButtons: View {
    let item: ListItem
    let room: Room
    var dismissed: () -> Void = {}
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 20) {
            Button { withAnimation(Motion.settle) { room.keep(item) } } label: { Text("Keep").fontWeight(.semibold).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect) }
            Button { dismissed(); room.dismiss(item) } label: { Text("Dismiss").foregroundStyle(theme.muted).frame(minHeight: 44).contentShape(.rect) }
        }
        .font(.subheadline).buttonStyle(.pressable).fixedSize()
        .sensoryFeedback(.success, trigger: item.suggested) { $0 == true && $1 != true }
    }
}
