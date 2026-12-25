import Core
import CoreLocation
import Feedback
import MapKit
import SwiftUI

/// What a map shows and where the person got to on it, so the large one carries on from the small one.
@Observable final class MapState: Identifiable {
    var items: LiveDocument.Items
    /// The group on its own, or nil for all of them.
    var chosen: Int?
    /// The row in front.
    var active: String?
    /// Where the person is, once they asked.
    var me: Point?
    var isLocating = false
    let room: Room
    @ObservationIgnored private var locating: Task<Void, Never>?

    init(items: LiveDocument.Items, room: Room) { (self.items, self.room) = (items, room) }
    deinit { locating?.cancel() }

    struct Shown: Identifiable {
        var row: LiveDocument.Row
        var group: Int
        var id: String { row.id }
    }
    var shown: [Shown] {
        items.groups.enumerated().filter { chosen == nil || chosen == $0.offset }.flatMap { group in group.element.rows.map { Shown(row: $0, group: group.offset) } }
    }
    func color(_ group: Int, _ theme: Theme) -> Color { theme.series(group, of: items.groups.count) }
    func ink(_ theme: Theme) -> Color { items.groups.count > 1 ? .white : theme.accentInk }
    func pin(_ shown: Shown, _ theme: Theme) -> (label: String, color: Color, ink: Color)? {
        shown.row.pin.map { ($0, color(shown.group, theme), ink(theme)) }
    }
    func pins(_ theme: Theme) -> [PinMap.Pin] {
        var seen: Set<String> = []
        return shown.compactMap { one in
            guard let item = one.row.item, let point = one.row.point, let pin = pin(one, theme), seen.insert(item).inserted else { return nil }
            return .init(id: item, point: point, name: one.row.name, label: pin.label, rating: one.row.lead?.rating, color: pin.color, ink: pin.ink)
        }
    }
    var activeItem: String? {
        get { active.flatMap { id in items.rows.first { $0.id == id }?.item } }
        set { if let row = shown.first(where: { $0.row.item == newValue }) { active = row.id } }
    }
    /// How far each row is from the person.
    var away: [String: String] {
        guard let me else { return [:] }
        // Changing between kilometers and miles changes the words.
        _ = room.textVersion
        let rows = items.rows.filter { $0.point != nil }
        return Dictionary(zip(rows.map(\.id), room.script.distances(from: me, to: rows.compactMap(\.point))), uniquingKeysWith: { first, _ in first })
    }

    func locate() {
        guard !isLocating else { return }
        isLocating = true
        // Waiting for a position doesn't keep a map that was closed.
        locating = Task { [weak self, room] in
            defer { self?.isLocating = false }
            let session = CLServiceSession(authorization: .whenInUse)
            defer { session.invalidate() }
            do {
                for try await update in CLLocationUpdate.liveUpdates() {
                    if let place = update.location?.coordinate { self?.me = Point(lat: place.latitude, lng: place.longitude); return }
                    if update.authorizationDenied || update.authorizationDeniedGlobally { return room.say("Allow location for SpeakEasy in Settings to see what’s near you.") }
                }
            } catch { room.report(error) }
        }
    }
}

/// Apple's map with our own pins: the number of a place and what Google's visitors give it.
struct PinMap: View {
    struct Pin: Identifiable, Equatable {
        var id: String
        var point: Point
        var name: String
        var label: String
        var rating: String?
        var color: Color
        var ink: Color
        /// Someone proposes it, so it isn't on the plan.
        var isProposed = false
    }
    let pins: [Pin]
    var me: Point?
    @Binding var active: String?
    /// Whether one finger moves it. A small one lets the page scroll instead.
    var roams = false
    /// What the selected pin stands for, on the map itself where no cards stand beside it.
    var card: ((String) -> ItemCard?)?
    @State private var isCardTrailing = false
    @State private var camera = MapCameraPosition.automatic
    @State private var region: MKCoordinateRegion?
    @State private var size = CGSize.zero
    @Environment(\.theme) private var theme

    var body: some View {
        let crowded = crowded, places = spread(crowded)
        // The selected one is drawn over its neighbors. Tapping between the pins keeps it.
        Map(position: $camera, interactionModes: roams ? .all : .zoom, selection: Binding { active } set: { if $0 != nil || card != nil { select($0) } }) {
            ForEach(pins) { annotation($0, at: places[$0.id] ?? $0.point, isCrowded: crowded.contains($0.id)).tag($0.id) }
            if me != nil { UserAnnotation() }
        }
        .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
        .mapControlVisibility(.hidden)
        // Where the person is stays the blue everyone knows, apart from the pins.
        .tint(Color.blue)
        .onMapCameraChange(frequency: .onEnd) { region = $0.region }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
        .onChange(of: pins.map(\.point), initial: true) { old, new in withAnimation(old == new ? nil : Motion.settle) { fit() } }
        .onChange(of: me) { withAnimation(Motion.settle) { fit() } }
        .onChange(of: active) { follow() }
        .overlay(alignment: isCardTrailing ? .bottomTrailing : .bottomLeading) {
            if let active, let card = card?(active) {
                card.frame(width: min(250, max(158, size.width * 0.44)), height: min(250, size.height)).id(active)
                    .transition(.move(edge: isCardTrailing ? .trailing : .leading).combined(with: .opacity))
            }
        }
        .animation(Motion.settle, value: active)
        .sensoryFeedback(.selection, trigger: active)
        .feedback("Map", data: pins.map(\.name))
    }
    /// Its card stands on the side with the room, so it never covers the pin.
    private func select(_ id: String?) {
        if card != nil, let region, let pin = pins.first(where: { $0.id == id }) { isCardTrailing = pin.point.lng < region.center.longitude }
        withAnimation(Motion.quick) { active = id }
    }
    /// The pins that would cover another one with their rating beside the number. It stands small under the number there.
    private var crowded: Set<String> {
        guard let region, size.width > 0 else { return Set(pins.map(\.id)) }
        let across = size.width / region.span.longitudeDelta, down = size.height / region.span.latitudeDelta
        return pins.reduce(into: Set(pins.map(\.id))) { crowded, pin in
            let covers = pins.contains { other in
                other.id != pin.id && abs(other.point.lng - pin.point.lng) * across < (crowded.contains(other.id) ? 52 : 74) && abs(other.point.lat - pin.point.lat) * down < 32
            }
            if !covers { crowded.remove(pin.id) }
        }
    }
    /// Where pins stand that would still cover each other. They move apart, so each can be seen and tapped.
    private func spread(_ crowded: Set<String>) -> [String: Point] {
        guard let region, size.width > 0 else { return [:] }
        let across = size.width / region.span.longitudeDelta, down = size.height / region.span.latitudeDelta
        let tight = pins.filter { crowded.contains($0.id) }
        var spots = tight.map { CGPoint(x: $0.point.lng * across, y: $0.point.lat * down) }
        for _ in 0..<12 {
            for one in spots.indices {
                for other in spots.indices.dropFirst(one + 1) {
                    let dx = spots[other].x - spots[one].x, dy = spots[other].y - spots[one].y, wide = 46 - abs(dx), high = 46 - abs(dy)
                    guard wide > 0, high > 0 else { continue }
                    let by = wide <= high ? CGSize(width: dx < 0 ? -wide / 2 : wide / 2, height: 0) : CGSize(width: 0, height: dy < 0 ? -high / 2 : high / 2)
                    spots[one].x -= by.width; spots[one].y -= by.height
                    spots[other].x += by.width; spots[other].y += by.height
                }
            }
        }
        return Dictionary(uniqueKeysWithValues: zip(tight.map(\.id), spots.map { Point(lat: $0.y / down, lng: $0.x / across) }))
    }
    private func annotation(_ pin: Pin, at place: Point, isCrowded: Bool) -> some MapContent {
        Annotation(pin.name, coordinate: place.coordinate, anchor: .bottom) {
            Button { select(card != nil && active == pin.id ? nil : pin.id) } label: { mark(pin, isCrowded: isCrowded && pin.id != active) }.buttonStyle(.plain).accessibilityLabel(pin.name)
        }
        .annotationTitles(.hidden)
    }
    /// A small flag whose tip stands on the place.
    private func mark(_ pin: Pin, isCrowded: Bool) -> some View {
        let isActive = pin.id == active, isStacked = isCrowded && pin.rating != nil
        let layout = isStacked ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 0))
        return VStack(spacing: 0) {
            layout {
                Text(pin.label).font(.footnote.weight(.bold)).foregroundStyle(pin.isProposed ? pin.color : pin.ink).padding(.horizontal, 5).frame(minWidth: 25, minHeight: isStacked ? 20 : 25)
                    .background(pin.isProposed ? theme.surface : pin.color, ignoresSafeAreaEdges: []).overlay { if pin.isProposed { Dashes(color: pin.color) } }
                if let rating = pin.rating {
                    Text("\(Text("★").foregroundStyle(Color(hex: "#f0a81c")))\(rating)").font(isStacked ? .caption2.weight(.semibold) : .footnote.weight(.semibold)).foregroundStyle(theme.ink)
                        .padding(.horizontal, isStacked ? 3 : 6).frame(minHeight: isStacked ? 15 : 25).background(theme.surface, ignoresSafeAreaEdges: [])
                }
            }
            .monospacedDigit().lineLimit(1).fixedSize().background(pin.isProposed ? theme.surface : pin.color, ignoresSafeAreaEdges: []).clipShape(.rect(cornerRadius: 3))
            .overlay { RoundedRectangle(cornerRadius: 4).stroke(theme.surface, lineWidth: 1.5).padding(-0.75) }
            Tip().fill(theme.surface).frame(width: 12, height: 7)
        }
        .compositingGroup().shadow(color: .black.opacity(0.35), radius: 3, y: 1.5)
        .scaleEffect(isActive ? 1.2 : 1, anchor: .bottom)
        .overlay(alignment: .top) {
            if isActive, card == nil {
                Text(pin.name).font(.caption.weight(.semibold)).foregroundStyle(theme.surface).lineLimit(1).fixedSize().padding(.horizontal, 7).padding(.vertical, 4)
                    .background(theme.ink, in: .rect(cornerRadius: 3)).offset(y: -34).transition(.opacity)
            }
        }
        // Room for a finger around a small mark.
        .contentShape(Rectangle().inset(by: -7))
        .dynamicTypeSize(...DynamicTypeSize.large)
        .animation(Motion.quick, value: isActive)
    }
    nonisolated private struct Tip: Shape {
        func path(in rect: CGRect) -> Path { Path { $0.addLines([rect.origin, .init(x: rect.maxX, y: rect.minY), .init(x: rect.midX, y: rect.maxY)]) } }
    }

    /// Everything in view, with air around it.
    private func fit() {
        let points = pins.map(\.point) + (me.map { [$0] } ?? [])
        guard let first = points.first else { return }
        let lats = points.map(\.lat), lngs = points.map(\.lng)
        let low = Point(lat: lats.min() ?? first.lat, lng: lngs.min() ?? first.lng), high = Point(lat: lats.max() ?? first.lat, lng: lngs.max() ?? first.lng)
        let span = MKCoordinateSpan(latitudeDelta: max(0.008, (high.lat - low.lat) * 1.45), longitudeDelta: max(0.008, (high.lng - low.lng) * 1.3))
        camera = .region(.init(center: .init(latitude: (low.lat + high.lat) / 2 + span.latitudeDelta * 0.07, longitude: (low.lng + high.lng) / 2), span: span))
    }
    /// Brings a pin that was swiped to back into view.
    private func follow() {
        guard roams, let region, let pin = pins.first(where: { $0.id == active }) else { return }
        let isInView = abs(pin.point.lat - region.center.latitude) < region.span.latitudeDelta * 0.36 && abs(pin.point.lng - region.center.longitude) < region.span.longitudeDelta * 0.4
        if !isInView { withAnimation(Motion.settle) { camera = .region(.init(center: pin.point.coordinate, span: region.span)) } }
    }
}
private extension Point {
    var coordinate: CLLocationCoordinate2D { .init(latitude: lat, longitude: lng) }
}

/// Places on a map. Swiping the cards moves through the pins, and tapping a pin brings its card. A wide pane has the list beside it.
struct MapBlock: View {
    let items: LiveDocument.Items
    let source: ItemsBlock.Source
    let room: Room
    let navigator: Navigator
    let isArticle: Bool
    @State private var map: MapState
    @Environment(\.paneWidth) private var width
    @Environment(\.theme) private var theme
    @Environment(\.isInViewport) private var isInViewport
    @Environment(\.focusedItem) private var focused

    init(items: LiveDocument.Items, source: ItemsBlock.Source, room: Room, navigator: Navigator, isArticle: Bool) {
        (self.items, self.source, self.room, self.navigator, self.isArticle) = (items, source, room, navigator, isArticle)
        _map = State(initialValue: MapState(items: items, room: room))
    }

    var body: some View {
        Group {
            // Without a connection there is no map to draw, and without a position nothing to put on it.
            if room.isOffline || !items.rows.contains(where: { $0.pin != nil }) {
                RowsBlock(items: items, source: source, room: room, isArticle: isArticle)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    if items.groups.count > 1 { MapTabs(map: map) }
                    if width >= 700 {
                        HStack(spacing: 2) {
                            MapList(map: map, width: min(480, max(350, width * 0.38)))
                            canvas
                        }
                        .frame(height: min(620, max(420, width * 0.46)))
                    } else {
                        canvas.frame(height: min(360, max(260, width * 0.72)))
                        MapCards(map: map).padding(.top, 2)
                    }
                }
            }
        }
        .onChange(of: items) { map.items = items }
        .onChange(of: focused, initial: true) { if let focused { map.activeItem = focused } }
        .feedback("MapBlock", data: items.rows.map(\.name))
    }
    private var canvas: some View {
        Group {
            // A map costs too much to keep for every message in a long conversation.
            if isInViewport, navigator.map == nil {
                PinMap(pins: map.pins(theme), me: map.me, active: Bindable(map).activeItem)
                    .contentShape(.rect).onTapGesture { navigator.map = map }
            } else { theme.soft }
        }
        .overlay(alignment: .topTrailing) {
            HStack(spacing: 0) {
                LocateButton(map: map)
                Button("Larger map", systemImage: "arrow.up.left.and.arrow.down.right") { navigator.map = map }.modifier(MapButton())
            }
        }
        .clipped()
    }
}

/// A plain square on the map, readable over any of its colors.
private struct MapButton: ViewModifier {
    @Environment(\.theme) private var theme
    func body(content: Content) -> some View {
        content.labelStyle(.iconOnly).font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).frame(width: 44, height: 44).background(theme.surface.opacity(0.86), ignoresSafeAreaEdges: []).contentShape(.rect).buttonStyle(.pressable)
    }
}
private struct LocateButton: View {
    let map: MapState
    @Environment(\.theme) private var theme
    var body: some View {
        Button("Show where I am", systemImage: map.me == nil ? "location" : "location.fill", action: map.locate)
            .modifier(MapButton()).tint(theme.accent).opacity(map.isLocating ? 0.6 : 1).animation(Motion.quick, value: map.isLocating)
    }
}
private struct MapTabs: View {
    let map: MapState
    @Environment(\.theme) private var theme
    var body: some View {
        GroupTabs(titles: map.items.groups.map { $0.title ?? $0.short }, colors: map.items.groups.indices.map { map.color($0, theme) },
                  chosen: Binding { map.chosen } set: { map.chosen = $0; map.active = map.shown.first?.id }, hasAll: true)
    }
}
/// The places under a map, one swipe each.
private struct MapCards: View {
    let map: MapState
    var body: some View {
        let shown = map.shown, away = map.away, groups = Dictionary(shown.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        ItemTrack(rows: shown.map(\.row), height: 236, active: Bindable(map).active) { row in if let one = groups[row.id] { MapCard(map: map, one: one, away: away[one.id]) } }
    }
}
/// One place, whose pin stands out while it is in front.
private struct MapCard: View {
    let map: MapState
    let one: MapState.Shown
    let away: String?
    @Environment(\.theme) private var theme
    var body: some View {
        ItemCard(row: one.row, room: map.room, pin: map.pin(one, theme), away: away)
            .modifier(Marked(isOn: map.active == one.id && map.shown.count > 1))
            .simultaneousGesture(TapGesture().onEnded { map.active = one.id })
    }
}
/// The places beside a map, two across. A single one has the whole height for its picture.
private struct MapList: View {
    let map: MapState
    let width: CGFloat
    @Environment(\.theme) private var theme
    var body: some View {
        let shown = map.shown, away = map.away
        if shown.count == 1, let one = shown.first { MapCard(map: map, one: one, away: away[one.id]).frame(width: width) } else {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(Array(map.items.groups.enumerated()), id: \.offset) { index, group in
                            let rows = shown.filter { $0.group == index }
                            if map.items.groups.count > 1, map.chosen == nil, !rows.isEmpty, let title = group.title {
                                GroupTitle(title: title, color: map.color(index, theme)).padding(.horizontal, 14).padding(.top, 12).padding(.bottom, 6)
                            }
                            Columns(count: 2, height: 236, below: 2) { ForEach(rows) { MapCard(map: map, one: $0, away: away[$0.id]).id($0.id) } }
                        }
                    }
                }
                .onChange(of: map.active) { if let active = map.active { withAnimation(Motion.settle) { proxy.scrollTo(active) } } }
            }
            .frame(width: width)
            .clipped()
        }
    }
}
/// The map on the whole screen, with its places along the foot or, where there is room, beside it.
struct MapCover: View {
    let map: MapState
    let room: Room
    let navigator: Navigator
    @State private var width: CGFloat = 0
    @Environment(\.theme) private var theme

    var body: some View {
        NavigationStack {
            let isWide = width >= 700
            HStack(spacing: 0) {
                if isWide {
                    VStack(spacing: 0) {
                        if map.items.groups.count > 1 { MapTabs(map: map) }
                        MapList(map: map, width: min(480, max(350, width * 0.38)))
                    }
                    .frame(width: min(480, max(350, width * 0.38)))
                    Rectangle().fill(theme.line).frame(width: 1).ignoresSafeArea()
                }
                PinMap(pins: map.pins(theme), me: map.me, active: Bindable(map).activeItem, roams: true)
                    .safeAreaInset(edge: .bottom, spacing: 0) {
                        if !isWide {
                            VStack(spacing: 0) {
                                if map.items.groups.count > 1 { MapTabs(map: map) }
                                MapCards(map: map)
                            }
                            .background(theme.surface, ignoresSafeAreaEdges: .bottom)
                        }
                    }
            }
            .environment(\.pageMargin, 20).environment(\.paneWidth, width)
            .background(theme.surface)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .modifier(SpokenTitle("Map"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { navigator.map = nil } }
                ToolbarItem(placement: .primaryAction) { Button("Show where I am", systemImage: map.me == nil ? "location" : "location.fill", action: map.locate) }
            }
            .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
        }
        // It covers the screen that would show these.
        .overlay(alignment: .top) { if navigator.sheet == nil { NoticeStrip(room: room) } }
        .overlay(alignment: .bottom) { if navigator.sheet == nil { UndoStrip(room: room) } }
        .modifier(SecondLook(room: room, isShown: navigator.sheet == nil))
        .onChange(of: room.isOffline) { if room.isOffline { navigator.map = nil } }
        .feedback("MapCover", data: map.items.rows.count)
    }
}
