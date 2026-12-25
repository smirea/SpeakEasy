import Core
import Feedback
import SwiftUI

/// Everything in the workspace, under the theme's scene. Beside a conversation it becomes the sidebar.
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
                channels.padding(.top, isSidebar ? 60 : hasSideBar ? 190 : 110)
                if room.trip != nil { ItineraryPeek(room: room, navigator: navigator, isSidebar: isSidebar) }
                if room.trip != nil { ListsPeek(room: room, navigator: navigator, isSidebar: isSidebar) }
                direct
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
            ToolbarItem(placement: .topBarTrailing) { Button("Settings", systemImage: "gearshape") { navigator.sheet = .settings } }
            if hasSideBar {
                ToolbarItem(placement: .bottomBar) { create.buttonStyle(.glassProminent).tint(theme.accent).foregroundStyle(theme.accentInk) }
            } else { ToolbarItem(placement: .topBarTrailing) { create } }
        }
        .modifier(WorkspaceButtons(account: account, room: room))
        .scrollEdgeEffectStyle(.soft, for: .all)
        .feedback(self)
    }

    // MARK: Sections

    private var channels: some View {
        VStack(alignment: .leading, spacing: 0) {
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
    private var create: some View {
        Menu("New", systemImage: "plus") {
            Button("New channel", systemImage: "number") { navigator.sheet = .newChannel }
            Button("Add an agent", systemImage: "sparkle") { navigator.sheet = .newAgent }
            Button("Invite someone", systemImage: "person.badge.plus") { navigator.sheet = .invite }
        }
    }
}

/// The workspaces in the side bar, where there is one. Elsewhere they are in the settings.
struct WorkspaceButtons: ViewModifier {
    let account: Account
    let room: Room
    var isHidden = false
    /// Counts loads, since a flat image can't wait for its picture itself.
    @State private var loads = 0
    @Environment(\.displayScale) private var scale
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.theme) private var theme
    func body(content: Content) -> some View {
        let spaces = account.session?.spaces ?? []
        content.toolbar {
            if hasSideBar, !isHidden, spaces.count > 1 {
                ToolbarSpacer(placement: .topBarTrailing)
                ToolbarItemGroup(placement: .topBarTrailing) {
                    ForEach(spaces) { space in
                        Button { account.open(space) } label: { Label { Text(space.name) } icon: { SpaceTile(space: space, room: room).image(theme: theme, scale: scale).id(loads) } }
                            .accessibilityAddTraits(space.id == room.space.id ? .isSelected : [])
                    }
                }
                ToolbarSpacer(placement: .topBarTrailing)
            }
        }
        .task(id: spaces) {
            await SpaceIcon.load(spaces, scale: scale, api: room.api)
            loads += 1
        }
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

private struct ItineraryPeek: View {
    let room: Room
    let navigator: Navigator
    let isSidebar: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        let dates = room.itinerary?.dates?.title
        let today = room.itinerary?.today.count ?? 0
        Button { navigator.openItinerary() } label: {
            HStack(spacing: 8) {
                Text(dates.map { "Itinerary: \($0)" } ?? "Itinerary")
                Spacer(minLength: 0)
                if today > 0 {
                    Text("\(today) today").font(.subheadline).foregroundStyle(theme.muted).monospacedDigit()
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(minHeight: 50)
        }
        .buttonStyle(RowStyle(isSelected: isSidebar && navigator.companion == .itinerary))
        .padding(.top, 14)
        .animation(Motion.settle, value: today)
        .feedback(self)
    }
}

/// The lists at a glance: what other people just added, and where each list stands.
private struct ListsPeek: View {
    let room: Room
    let navigator: Navigator
    let isSidebar: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        let fresh = room.freshItems, lists = room.trip?.lists ?? []
        VStack(alignment: .leading, spacing: 0) {
            SectionTitle(title: "Lists") {
                if lists.isEmpty { Button("Make a list") { navigator.openList(nil) }.font(.subheadline.weight(.medium)).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect).buttonStyle(.pressable) }
            }
            .padding(.top, 14)
            ForEach(fresh.prefix(3), id: \.item.id) { entry in
                Button { navigator.openList(entry.item.id) } label: {
                    HStack(spacing: 12) {
                        AvatarView(member: room.member(entry.item.author), room: room, size: 22)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(entry.item.name).fontWeight(.semibold).lineLimit(1)
                            Text("New in \(entry.list.name)").font(.footnote).foregroundStyle(theme.accent).lineLimit(1)
                        }
                    }
                    .frame(minHeight: 48)
                }
                .buttonStyle(RowStyle())
                .accessibilityElement(children: .combine)
                .feedback("FreshItem", data: entry.item.name)
            }
            ForEach(lists) { list in
                let shown = room.lists?.lists.first { $0.id == list.id }, status = shown?.status
                Button { navigator.openList(list.id) } label: {
                    HStack(spacing: 12) {
                        Image(systemName: shown?.symbol ?? "list.bullet").foregroundStyle(theme.muted).frame(width: 22).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(list.name).lineLimit(1)
                            if let picked = status?.picked { Text(picked).font(.footnote).foregroundStyle(theme.muted).lineLimit(1) }
                        }
                        Spacer(minLength: 0)
                        if status?.picked == nil { Text(status?.text ?? "").font(.subheadline).foregroundStyle(theme.muted).monospacedDigit() }
                    }
                    .frame(minHeight: status?.picked == nil ? 44 : 48)
                }
                .buttonStyle(RowStyle(isSelected: isSidebar && navigator.shownPlace == .lists && navigator.shownList?.id == list.id))
                .accessibilityElement(children: .combine)
                .feedback("ListPeek", data: list.name)
            }
            .reorderable()
        }
        .reorderContainer(for: TripList.self) { room.moveLists(moved(lists.map(\.id), $0)) }
        .feedback(self)
    }
}
