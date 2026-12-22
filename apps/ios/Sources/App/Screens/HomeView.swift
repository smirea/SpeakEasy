import Core
import Feedback
import SwiftUI

/// Everything in the workspace, under its name and the theme's scene. Beside a conversation it becomes the sidebar.
struct HomeView: View {
    let account: Account
    let room: Room
    let navigator: Navigator
    var isSidebar = false
    @State private var scrolled = 0.0
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.theme) private var theme

    private var scene: CGFloat { isSidebar ? 150 : 250 }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                channels
                if room.trip != nil { ItineraryPeek(room: room, navigator: navigator, isSidebar: isSidebar) }
                if room.trip != nil { ListsPeek(room: room, navigator: navigator) }
                direct
                agents
                people
            }
            .padding(.bottom, 32)
        }
        .onScrollGeometryChange(for: Double.self) { $0.contentOffset.y + $0.contentInsets.top } action: { scrolled = $1 }
        .background(alignment: .top) {
            // The scene stretches with a pull and leaves with the page.
            SceneImage(height: scene + max(0, -scrolled)).offset(y: min(0, -scrolled)).ignoresSafeArea()
        }
        .background(isSidebar ? theme.side : theme.surface)
        .environment(\.pageMargin, isSidebar ? 16 : 22)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { navigator.sheet = .account } label: { AvatarImage(member: room.me, room: room, size: 34) }
                    .accessibilityLabel("Account")
            }
            if hasSideBar {
                ToolbarItem(placement: .topBarTrailing) { Button("Members", systemImage: "person.2") { navigator.sheet = .people } }
                ToolbarItem(placement: .topBarTrailing) { Button("Workspace settings", systemImage: "gearshape") { navigator.sheet = .workspace } }
                ToolbarItem(placement: .bottomBar) {
                    Menu("New", systemImage: "plus") {
                        Button("New channel", systemImage: "number") { navigator.sheet = .newChannel }
                        Button("Add an agent", systemImage: "sparkle") { navigator.sheet = .newAgent }
                        Button("Invite someone", systemImage: "person.badge.plus") { navigator.sheet = .invite }
                    }
                    .buttonStyle(.glassProminent).tint(theme.accent).foregroundStyle(theme.accentInk)
                }
            }
        }
        .scrollEdgeEffectStyle(.soft, for: .all)
        .feedback(self)
    }

    private var header: some View {
        HStack(alignment: .bottom, spacing: 12) {
            Menu {
                Section("Workspaces") {
                    ForEach(account.session?.spaces ?? []) { space in
                        Toggle(space.name, isOn: Binding { space.id == room.space.id } set: { _ in account.open(space) })
                    }
                }
                Section {
                    Button("New workspace", systemImage: "plus") { navigator.sheet = .newWorkspace }
                    Button("Invite someone", systemImage: "person.badge.plus") { navigator.sheet = .invite }
                    Button("Members", systemImage: "person.2") { navigator.sheet = .people }
                    Button("Workspace settings", systemImage: "gearshape") { navigator.sheet = .workspace }
                    if account.session?.isOwner == true { Button("Manage workspaces", systemImage: "building.2") { navigator.sheet = .manageWorkspaces } }
                }
            } label: {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(room.space.name).font(theme.title(isSidebar ? 25 : 36, relativeTo: .largeTitle)).lineLimit(2).multilineTextAlignment(.leading)
                    Image(systemName: "chevron.down").font(.footnote.weight(.bold)).foregroundStyle(theme.dim)
                }
                .foregroundStyle(theme.ink)
                .contentShape(.rect)
            }
            .accessibilityLabel(room.space.name).accessibilityHint("Workspace menu").accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
        }
        .modifier(PagePadding())
        .padding(.top, isSidebar ? 26 : hasSideBar ? 112 : 50)
        .padding(.bottom, 14)
        .feedback("WorkspaceHeader", data: room.space.name)
    }

    // MARK: Sections

    private var channels: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionTitle(title: "Channels") { if !hasSideBar { add("New channel") { navigator.sheet = .newChannel } } }
            ForEach(room.orderedChannels) { ChannelRow(channel: $0, room: room, navigator: navigator, isSidebar: isSidebar) }.reorderable()
        }
        .reorderContainer(for: Channel.self) { room.moveChannels(moved(room.orderedChannels.map(\.id), $0)) }
        .feedback("Channels", data: room.orderedChannels.count)
    }
    @ViewBuilder private var direct: some View {
        let direct = room.channels.filter(\.isDirect)
        if !direct.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionTitle("Agents talking").padding(.top, 14)
                ForEach(direct) { ChannelRow(channel: $0, room: room, navigator: navigator, isSidebar: isSidebar) }
            }
            .feedback("AgentDMs", data: direct.count)
        }
    }
    private var agents: some View {
        let agents = room.members.filter(\.isAgent)
        return VStack(alignment: .leading, spacing: 0) {
            SectionTitle(title: "Agents") { if !hasSideBar { add("Add agent") { navigator.sheet = .newAgent } } }.padding(.top, 14)
            ForEach(agents) { MemberRow(member: $0, room: room, navigator: navigator) }
            if agents.isEmpty { invite("Add an agent") { navigator.sheet = .newAgent } }
        }
        .feedback("Agents", data: agents.count)
    }
    private var people: some View {
        let people = room.members.filter { !$0.isAgent }
        return VStack(alignment: .leading, spacing: 0) {
            SectionTitle(title: "People") { if !hasSideBar { add("Invite someone") { navigator.sheet = .invite } } }.padding(.top, 14)
            ForEach(people) { MemberRow(member: $0, room: room, navigator: navigator) }
            if people.count == 1 { invite("Invite people") { navigator.sheet = .invite } }
        }
        .feedback("People", data: people.count)
    }
    private func add(_ label: String, action: @escaping () -> Void) -> some View {
        Button(label, systemImage: "plus", action: action)
            .labelStyle(.iconOnly).font(.body.weight(.medium)).foregroundStyle(theme.muted)
            .frame(width: 44, height: 44, alignment: .trailing).contentShape(.rect).buttonStyle(.pressable)
    }
    private func invite(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action).fontWeight(.medium).foregroundStyle(theme.accent).buttonStyle(RowStyle())
    }
}

/// The order after a drag, from the ids that moved and where they landed.
func moved(_ order: [String], _ change: ReorderDifference<String, ReorderableSingleCollectionIdentifier>) -> [String] {
    var next = order.filter { !change.sources.contains($0) }
    let at = if case .before(let id) = change.destination.position { next.firstIndex(of: id) ?? next.endIndex } else { next.endIndex }
    next.insert(contentsOf: change.sources, at: at)
    return next
}

private struct ChannelRow: View {
    let channel: Channel
    let room: Room
    let navigator: Navigator
    let isSidebar: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        let isUnread = channel.unread > 0
        Button { navigator.go(.channel(channel.id)) } label: {
            HStack(spacing: 12) {
                Image(systemName: channel.isDirect ? "arrow.left.arrow.right" : "number")
                    .font(channel.isDirect ? .footnote : .body.weight(.medium)).foregroundStyle(isUnread ? theme.accent : theme.muted).frame(width: 22).accessibilityHidden(true)
                Text(channel.isDirect ? room.title(channel) : channel.name)
                    .font(isSidebar ? .body : .title3).fontWeight(isUnread ? .semibold : .regular)
                    .foregroundStyle(channel.isDirect ? theme.agent : isUnread ? theme.ink : theme.dim).lineLimit(1)
                Spacer(minLength: 0)
                if let huddle = room.presence.huddles[channel.id] {
                    Label("\(huddle.participants.count)", systemImage: "headphones").labelStyle(.titleAndIcon).font(.footnote.weight(.semibold)).foregroundStyle(theme.accent)
                        .accessibilityLabel("\(huddle.participants.count) in huddle")
                }
                if isUnread {
                    Text(channel.unread > 99 ? "99+" : "\(channel.unread)").fontWeight(.bold).monospacedDigit().contentTransition(.numericText(value: Double(channel.unread)))
                        .foregroundStyle(theme.accent)
                        .accessibilityLabel("\(channel.unread) unread").transition(.scale.combined(with: .opacity))
                }
            }
            .frame(minHeight: isSidebar ? 42 : 50)
            .animation(Motion.quick, value: channel.unread)
        }
        .buttonStyle(RowStyle(isSelected: isSidebar && navigator.shownPlace == .channel(channel.id)))
        .gesture(HoldGesture { navigator.sheet = .details(channel.id) })
        .accessibilityAction(named: "Channel settings") { navigator.sheet = .details(channel.id) }
        .accessibilityElement(children: .combine)
        .feedback(self)
    }
}

/// Holding a row and letting go without moving. The drag that reorders rows starts with the same hold and cancels a
/// SwiftUI long press, so this one recognizes beside it and leaves a hold that moves to the drag.
private struct HoldGesture: UIGestureRecognizerRepresentable {
    let action: () -> Void

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var start = CGPoint.zero
        func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { true }
    }

    func makeCoordinator(converter _: CoordinateSpaceConverter) -> Coordinator { Coordinator() }
    func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer {
        let recognizer = UILongPressGestureRecognizer()
        recognizer.minimumPressDuration = 0.4
        recognizer.delegate = context.coordinator
        return recognizer
    }
    func handleUIGestureRecognizerAction(_ recognizer: UILongPressGestureRecognizer, context: Context) {
        let point = recognizer.location(in: nil)
        switch recognizer.state {
        case .began: context.coordinator.start = point
        case .ended where hypot(point.x - context.coordinator.start.x, point.y - context.coordinator.start.y) < 10: action()
        default: break
        }
    }
}

/// Someone in the workspace, with what an agent is up to.
struct MemberRow: View {
    let member: Member
    let room: Room
    let navigator: Navigator
    @Environment(\.theme) private var theme
    var body: some View {
        Button { navigator.sheet = .member(member.id) } label: { MemberLabel(member: member, room: room) }
            .buttonStyle(RowStyle())
            .accessibilityElement(children: .combine)
            .feedback(self)
    }
}
struct MemberLabel: View {
    let member: Member
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 12) {
            AvatarView(member: member, room: room, size: 32, presence: room.isOnline(member))
            Text(member.name).foregroundStyle(member.isAgent ? theme.agent : theme.ink).lineLimit(1)
            Spacer(minLength: 0)
            if member.isAgent || member.id == room.user {
                Text(member.isAgent ? room.status(ofAgent: member.id).label : "You").font(.footnote).foregroundStyle(theme.muted).lineLimit(1)
            }
        }
        .frame(minHeight: 50)
    }
}

/// What is on today, or how much is planned at all.
private struct ItineraryPeek: View {
    let room: Room
    let navigator: Navigator
    let isSidebar: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        let view = room.itinerary, today = view?.today ?? []
        VStack(alignment: .leading, spacing: 0) {
            SectionTitle(title: "Itinerary") {
                Button(today.isEmpty ? "Open" : "See all") { navigator.openItinerary() }.font(.subheadline.weight(.medium)).foregroundStyle(theme.accent).frame(minHeight: 44).buttonStyle(.pressable)
            }
            .padding(.top, 14)
            ForEach(today) { row in
                Button { navigator.openItinerary(row.item) } label: {
                    HStack(spacing: 12) {
                        Image(systemName: row.symbol).foregroundStyle(row.confirmed ? theme.accent : theme.muted).frame(width: 22).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(row.name).lineLimit(1)
                            Text(row.label.isEmpty ? "Today" : row.label).font(.footnote).foregroundStyle(theme.muted)
                        }
                        Spacer(minLength: 0)
                        Text(row.time).font(.subheadline).foregroundStyle(theme.muted).monospacedDigit()
                    }
                    .frame(minHeight: 54)
                }
                .buttonStyle(RowStyle())
                .accessibilityElement(children: .combine)
                .feedback("TodayRow", data: row.name)
            }
            if today.isEmpty {
                Button { navigator.openItinerary() } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "calendar").foregroundStyle(theme.muted).frame(width: 22).accessibilityHidden(true)
                        Text(view?.dates?.title ?? "No travel dates yet").lineLimit(1)
                        Spacer(minLength: 0)
                        if let total = view?.total, total > 0 { Text("\(total) scheduled").font(.subheadline).foregroundStyle(theme.muted).monospacedDigit() }
                    }
                    .frame(minHeight: 50)
                }
                .buttonStyle(RowStyle(isSelected: isSidebar && navigator.shownPlace == .itinerary))
                .accessibilityElement(children: .combine)
            }
        }
        .animation(Motion.settle, value: today)
        .feedback(self)
    }
}

/// The lists at a glance: what other people just added, and where each list stands.
private struct ListsPeek: View {
    let room: Room
    let navigator: Navigator
    @Environment(\.theme) private var theme

    var body: some View {
        let fresh = room.freshItems, lists = room.trip?.lists ?? []
        VStack(alignment: .leading, spacing: 0) {
            SectionTitle(title: "Lists") {
                Button(lists.isEmpty ? "Make a list" : "See all") { open(nil) }.font(.subheadline.weight(.medium)).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect).buttonStyle(.pressable)
            }
            .padding(.top, 14)
            ForEach(fresh.prefix(3), id: \.item.id) { entry in
                Button { open(entry.item.id) } label: {
                    HStack(spacing: 12) {
                        AvatarView(member: room.member(entry.item.author), room: room, size: 22)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(entry.item.name).fontWeight(.semibold).lineLimit(1)
                            Text("New in \(entry.list.name)").font(.footnote).foregroundStyle(theme.accent).lineLimit(1)
                        }
                    }
                    .frame(minHeight: 54)
                }
                .buttonStyle(RowStyle())
                .accessibilityElement(children: .combine)
                .feedback("FreshItem", data: entry.item.name)
            }
            ForEach(lists) { list in
                let status = room.lists?.lists.first { $0.id == list.id }?.status
                Button { open(list.id) } label: {
                    HStack(spacing: 12) {
                        Image(systemName: status?.settled == true ? "checkmark.circle.fill" : "circle.dotted").foregroundStyle(status?.settled == true ? theme.accent : theme.muted)
                            .frame(width: 22).contentTransition(.symbolEffect(.replace)).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(list.name).lineLimit(1)
                            if let picked = status?.picked { Text(picked).font(.footnote).foregroundStyle(theme.muted).lineLimit(1) }
                        }
                        Spacer(minLength: 0)
                        if status?.picked == nil { Text(status?.text ?? "").font(.subheadline).foregroundStyle(theme.muted).monospacedDigit() }
                    }
                    .frame(minHeight: 54)
                }
                .buttonStyle(RowStyle())
                .accessibilityElement(children: .combine)
                .feedback("ListPeek", data: list.name)
            }
            .reorderable()
        }
        .reorderContainer(for: TripList.self) { room.moveLists(moved(lists.map(\.id), $0)) }
        .feedback(self)
    }
    private func open(_ target: String?) {
        navigator.go(.lists)
        navigator.listTarget = target
    }
}
