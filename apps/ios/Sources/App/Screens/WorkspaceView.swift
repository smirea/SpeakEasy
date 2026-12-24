import Core
import Feedback
import SwiftUI

/// Lays a workspace out for the space it has. One column on phones and on iPhone Duo's cover, two or three wherever they
/// fit. Everything about where the person is lives in `Navigator`, so unfolding carries on in the same place.
struct WorkspaceView: View {
    let account: Account
    let room: Room
    @Bindable var navigator: Navigator
    @State private var hasSideBar = false
    /// How far a finger has moved the edge of the side panel.
    @State private var pull = 0.0
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    private enum Shape { case compact, two, half, three }
    private func shape(_ width: CGFloat) -> Shape { width < 600 ? .compact : width < 840 ? .two : width < 1100 ? .half : .three }

    var body: some View {
        // Offline can last, so its line takes its own space: over the screen it would cover the way back.
        VStack(spacing: 0) {
            if room.isOffline { OfflineLine(room: room) }
            GeometryReader { geometry in
                let shape = shape(geometry.size.width)
                Group {
                    if shape == .compact { stack } else { columns(shape, width: geometry.size.width, bars: geometry.safeAreaInsets) }
                }
                .onChange(of: shape == .compact, initial: true) { navigator.isCompact = shape == .compact }
                .onChange(of: shape, initial: true) {
                    Telemetry.breadcrumb("nav", "layout", data: [
                        "shape": "\(shape)", "width": Int(geometry.size.width), "compact": shape == .compact,
                        "hasSideBar": hasSideBar, "place": navigator.place.map { "\($0)" } ?? "none",
                        "shownPlace": navigator.shownPlace.map { "\($0)" } ?? "none", "channels": room.channels.count,
                    ])
                }
            }
        }
        .animation(Motion.settle, value: room.isOffline)
        .background(theme.surface)
        .readsSideBar { hasSideBar = $0 }
        .overlay(alignment: .top) { Notices(room: room, navigator: navigator) }
        .overlay(alignment: .bottom) { if navigator.sheet == nil { UndoStrip(room: room) } }
        .sheet(item: Binding { navigator.map == nil ? navigator.sheet : nil } set: { if navigator.map == nil { navigator.sheet = $0 } }, content: sheet)
        .fullScreenCover(item: $navigator.map) { map in
            MapCover(map: map, room: room, navigator: navigator)
                .sheet(item: $navigator.sheet, content: sheet)
                .environment(\.openURL, OpenURLAction(handler: open))
                .themed()
        }
        .modifier(SecondLook(room: room, isShown: navigator.sheet == nil && navigator.map == nil))
        .environment(\.hasSideBar, hasSideBar)
        .environment(\.openURL, OpenURLAction(handler: open))
        .feedback(self)
    }

    private func sheet(_ root: Navigator.Sheet) -> some View {
        SheetRoot(root: root, account: account, room: room, navigator: navigator, barListsWorkspaces: hasSideBar && (navigator.isCompact || navigator.companion == nil))
    }

    private var stack: some View {
        NavigationStack(path: $navigator.path) {
            HomeView(account: account, room: room, navigator: navigator)
                .navigationDestination(for: Navigator.Step.self) { step in
                    Group {
                        switch step {
                        case .place(let place): self.place(place)
                        case .companion(let companion): self.companion(companion)
                        }
                    }
                    .modifier(MeasuredPane())
                }
        }
    }

    private func columns(_ shape: Shape, width: CGFloat, bars: EdgeInsets) -> some View {
        let isOpen = navigator.companion != nil
        // On iPhone Duo's inner screen both halves meet at the fold, so nothing is read across it. The fold is in the middle
        // of the screen, not of what the side bar leaves.
        let half = (width + bars.leading + bars.trailing) / 2 - bars.trailing
        let hasPanel = !(shape == .half && isOpen)
        let showsPlace = !(shape == .two && isOpen)
        let panel: CGFloat = shape == .two ? 250 : 310
        let shown = hasPanel ? min(panel, max(0, (navigator.isPanelHidden ? 0 : panel) + pull)) : 0
        return HStack(spacing: 0) {
            if shown > 0 {
                NavigationStack { HomeView(account: account, room: room, navigator: navigator, isSidebar: true) }
                    .frame(width: panel)
                    .overlay(alignment: .trailing) { edge }
                    // Runs off the edge of the screen while it slides.
                    .padding(.leading, shown - panel)
                    // The side bar takes the buttons of the pane beside it. The others keep their own.
                    .environment(\.hasSideBar, false)
                    .transition(.move(edge: .leading).combined(with: .opacity))
            }
            if showsPlace {
                Column { isBarFull in
                    Group { if let place = navigator.shownPlace { self.place(place) } else { WaitingView(room: room) } }
                        .modifier(WorkspaceButtons(account: account, room: room, isHidden: isBarFull))
                        .toolbar { if hasPanel, !isBarFull { panelButton } }
                }
                .environment(\.hasSideBar, hasSideBar && !isOpen)
            }
            if let companion = navigator.companion {
                Column { isBarFull in
                    self.companion(companion).toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Close", systemImage: showsPlace ? "xmark" : "chevron.backward") { navigator.close() }
                        }
                        if hasPanel, !showsPlace, !isBarFull { panelButton }
                    }
                }
                .frame(width: shape == .three ? min(460, width * 0.36) : shape == .half ? half : nil)
                .overlay(alignment: .leading) { if showsPlace { edge } }
                .transition(.move(edge: .trailing).combined(with: .opacity))
            }
        }
        .gesture(slide(hasPanel ? panel : 0))
        .animation(Motion.settle, value: isOpen)
    }
    /// In the side bar on iPhone Duo and at the top right elsewhere.
    private var panelButton: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button(navigator.isPanelHidden ? "Show side panel" : "Hide side panel", systemImage: "sidebar.leading") {
                withAnimation(Motion.settle) { navigator.hidePanel(!navigator.isPanelHidden) }
            }
        }
    }
    /// Swiping the panel away, or back in from the edge.
    private func slide(_ panel: CGFloat) -> SlideGesture {
        let isHidden = navigator.isPanelHidden
        return SlideGesture(isRightward: isHidden, reach: isHidden ? min(24, panel) : panel) { pull = $0 } ended: { distance in
            withAnimation(Motion.settle) {
                pull = 0
                if isHidden ? distance > panel / 2 : distance < -panel / 2 { navigator.hidePanel(!isHidden) }
            }
        }
    }
    private var edge: some View { Rectangle().fill(theme.line).frame(width: 1).ignoresSafeArea() }

    @ViewBuilder private func place(_ place: Navigator.Place) -> some View {
        switch place {
        case .channel(let id):
            if let channel = room.channel(id) { ConversationView(channel: channel, room: room, navigator: navigator).id(id) } else { WaitingView(room: room) }
        case .lists: ListsScreen(room: room, navigator: navigator)
        case .itinerary: ItineraryScreen(room: room, navigator: navigator)
        }
    }
    @ViewBuilder private func companion(_ companion: Navigator.Companion) -> some View {
        switch companion {
        case .thread(let root): ThreadView(root: root, room: room, navigator: navigator).id(root)
        case .page(let id):
            if let page = room.state.artifacts.first(where: { $0.id == id }) { PageView(current: page, room: room, navigator: navigator).id(id) } else {
                ContentUnavailableView("Page unavailable", systemImage: "doc")
            }
        }
    }

    private func open(_ url: URL) -> OpenURLAction.Result {
        switch AppLink(url) {
        case .member(let id): navigator.sheet = .member(id)
        case .channel(let id): navigator.go(.channel(id))
        case .message(let seq, let thread): navigator.show(seq, thread: thread)
        case .page(let id):
            if let page = room.state.artifacts.first(where: { $0.id == id }) { navigator.openPage(page) } else { room.say("Page unavailable in this channel.") }
        case .list(let id): navigator.openList(id)
        case .item(let id): if room.items[id] == nil { room.say("That was removed.") } else { navigator.sheet = .item(id) }
        case .plan(let item): navigator.sheet = .plan(item: item, plan: nil, date: room.trip?.dates?.start)
        case .itinerary: navigator.openItinerary()
        case .unit: break
        case nil:
            if let link = RoomLink(url, origin: AppEnvironment.webURL) {
                if room.space.hasSlug(link.slug) { navigator.open(link) } else { account.open(url) }
                break
            }
            return .systemAction
        }
        return .handled
    }
}

/// A sideways swipe one way. It takes over from the rows and the scrolling beneath it, which a SwiftUI drag either blocks
/// or taps along with.
private struct SlideGesture: UIGestureRecognizerRepresentable {
    let isRightward: Bool
    /// How far from the left edge it may start, so everything else keeps its own swipes.
    let reach: CGFloat
    let moved: (CGFloat) -> Void
    /// Where the swipe is heading, or 0 when it was interrupted.
    let ended: (CGFloat) -> Void

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var isRightward = false
        var reach: CGFloat = 0
        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer, pan.location(in: nil).x - pan.translation(in: nil).x < reach else { return false }
            let velocity = pan.velocity(in: nil)
            return abs(velocity.x) > abs(velocity.y) * 1.5 && (velocity.x > 0) == isRightward
        }
        func gestureRecognizer(_: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool { other is UIPanGestureRecognizer }
    }

    func makeCoordinator(converter _: CoordinateSpaceConverter) -> Coordinator { Coordinator() }
    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let recognizer = UIPanGestureRecognizer()
        recognizer.maximumNumberOfTouches = 1
        recognizer.delegate = context.coordinator
        updateUIGestureRecognizer(recognizer, context: context)
        return recognizer
    }
    func updateUIGestureRecognizer(_: UIPanGestureRecognizer, context: Context) {
        context.coordinator.isRightward = isRightward
        context.coordinator.reach = reach
    }
    func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context _: Context) {
        // Measured on the screen, since the panel moves with the finger.
        let distance = recognizer.translation(in: nil).x
        switch recognizer.state {
        case .changed: moved(distance)
        case .ended: ended(distance + recognizer.velocity(in: nil).x * 0.2)
        case .cancelled, .failed: ended(0)
        default: break
        }
    }
}

/// One pane beside others. Lines of text stop at a comfortable length however wide the pane is.
private struct Column<Content: View>: View {
    /// Gets whether what is being written needs the side bar for itself.
    @ViewBuilder let content: (_ isBarFull: Bool) -> Content
    @State private var isBarFull = false
    @State private var width: CGFloat = 0
    var body: some View {
        NavigationStack { content(isBarFull).modifier(MeasuredPane()).onPreferenceChange(FillsSideBar.self) { isBarFull = $0 } }
            .environment(\.pageMargin, max(24, (width - 760) / 2))
            .frame(maxWidth: .infinity)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}

private struct WaitingView: View {
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(spacing: 14) {
            Image("Mark").resizable().scaledToFit().frame(width: 52).accessibilityHidden(true)
            if room.isOffline {
                Text("Couldn’t connect to \(room.space.name).").foregroundStyle(theme.muted)
                Button("Try again") { room.connect() }.fontWeight(.semibold).foregroundStyle(theme.accent)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.surface)
        .onAppear {
            Telemetry.breadcrumb("nav", "waiting", data: [
                "space": room.space.slug, "connected": room.isConnected, "offline": room.isOffline, "channels": room.channels.count,
            ])
        }
        .feedback(self)
    }
}

private struct OfflineLine: View {
    let room: Room
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: 10) {
            Text("You’re offline, reading a saved copy.")
            Button("Reconnect") { room.connect() }.fontWeight(.semibold).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect)
        }
        .font(.subheadline).frame(height: 44).modifier(Strip())
        .transition(.move(edge: .top).combined(with: .opacity))
        .feedback("Offline")
    }
}

/// What interrupts for a moment: something that failed, and messages that arrived out of view.
private struct Notices: View {
    let room: Room
    let navigator: Navigator
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 0) {
            // An open sheet shows it itself, and on iPad this one would still be seen behind it.
            if navigator.sheet == nil {
                MessageBanner(room: room, navigator: navigator)
                NoticeStrip(room: room)
            }
        }
        .feedback(self)
    }
}

/// Something that failed, or was done, until it is tapped away or a few seconds pass.
struct NoticeStrip: View {
    let room: Room
    var body: some View {
        VStack(spacing: 0) {
            if let notice = room.notice {
                Button { room.dismissNotice() } label: { Text(notice).font(.subheadline).multilineTextAlignment(.leading).padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect) }
                    .buttonStyle(.pressable).modifier(Strip())
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .feedback("Notice", data: notice)
            }
        }
        .animation(Motion.settle, value: room.notice)
    }
}

/// A message that arrived out of view. Tapping it goes there.
struct MessageBanner: View {
    let room: Room
    let navigator: Navigator
    @State private var drag = 0.0
    @Environment(\.theme) private var theme

    var body: some View {
        // The stack keeps the transition's place while there is nothing to show.
        VStack(spacing: 0) {
            if let message = room.banner, let channel = room.channel(message.channel) {
                let author = room.member(message.author)
                Button { navigator.show(message.seq, thread: message.thread) } label: {
                    HStack(spacing: 12) {
                        AvatarView(member: author, room: room, size: 36)
                        VStack(alignment: .leading, spacing: 1) {
                            Text("\(Text(message.sender ?? author.name).foregroundStyle(author.isAgent ? theme.agent : theme.ink)) in \(channel.isDirect ? room.title(channel) : "#" + channel.name)")
                                .font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text(room.script.snippet(message)).font(.subheadline).foregroundStyle(theme.dim).lineLimit(2)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 12).contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .modifier(Strip())
                .offset(y: min(0, drag))
                .gesture(DragGesture().onChanged { drag = $0.translation.height }.onEnded { value in
                    if value.predictedEndTranslation.height < -30 { withAnimation(Motion.settle) { room.banner = nil } }
                    withAnimation(Motion.settle) { drag = 0 }
                })
                .task(id: message.seq) {
                    try? await Task.sleep(for: .seconds(6))
                    if !Task.isCancelled { room.banner = nil }
                }
                .transition(.move(edge: .top).combined(with: .opacity))
                .feedback("MessageBanner", data: message.seq)
            }
        }
        .animation(Motion.settle, value: room.banner)
        .sensoryFeedback(.impact(weight: .light), trigger: room.banner?.seq) { _, next in next != nil }
    }
}

/// A single 3-second bottom undo strip that replaces any prior one when deleting items or lists.
struct UndoStrip: View {
    let room: Room
    @State private var drained = false
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 0) {
            if let undo = room.undo {
                HStack(spacing: 14) {
                    Text(undo.text).font(.subheadline).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                    Button { room.runUndo() } label: {
                        Label("Undo", systemImage: "arrow.uturn.backward").font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent)
                            .padding(.vertical, 8).contentShape(.rect)
                    }
                    .buttonStyle(.pressable)
                }
                .padding(.horizontal, 22).padding(.vertical, 8)
                .background { theme.side.ignoresSafeArea(edges: .bottom) }
                .overlay(alignment: .top) {
                    ZStack(alignment: .leading) {
                        Hairline()
                        Rectangle().fill(theme.accent).frame(height: 2)
                            .scaleEffect(x: drained ? 0 : 1, anchor: .leading)
                    }
                }
                .id(undo.id)
                .onAppear {
                    drained = false
                    withAnimation(.linear(duration: 3)) { drained = true }
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .feedback("UndoToast", data: undo.text)
            }
        }
        .animation(Motion.settle, value: room.undo)
        .sensoryFeedback(.impact(weight: .light), trigger: room.undo?.id) { _, next in next != nil }
    }
}

/// Across the top from edge to edge, over whatever is there.
private struct Strip: ViewModifier {
    @Environment(\.theme) private var theme
    func body(content: Content) -> some View {
        content
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 22)
            .background(alignment: .bottom) { theme.side.overlay(alignment: .bottom) { Hairline() }.ignoresSafeArea() }
    }
}
