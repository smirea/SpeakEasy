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
    /// The way from each row to the next one.
    var ways: [String: Way] = [:]
    let room: Room

    init(items: LiveDocument.Items, room: Room) { (self.items, self.room) = (items, room) }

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
    func pin(_ shown: Shown, _ theme: Theme) -> (number: Int, color: Color, ink: Color)? {
        shown.row.pin.map { ($0, color(shown.group, theme), ink(theme)) }
    }
    func pins(_ theme: Theme) -> [PinMap.Pin] {
        var seen: Set<String> = []
        return shown.compactMap { one in
            guard let item = one.row.item, let point = one.row.point, let pin = pin(one, theme), seen.insert(item).inserted else { return nil }
            return .init(id: item, point: point, name: one.row.name, number: pin.number, color: pin.color, ink: pin.ink)
        }
    }
    func paths(_ theme: Theme) -> [PinMap.Path] {
        items.route ? shown.compactMap { one in ways[one.row.id].map { .init(id: one.row.id, points: $0.line, color: color(one.group, theme)) } } : []
    }
    var activeItem: String? {
        get { active.flatMap { id in items.rows.first { $0.id == id }?.item } }
        set { if let row = shown.first(where: { $0.row.item == newValue }) { active = row.id } }
    }
    /// How far each row is from the person.
    var away: [String: String] {
        guard let me else { return [:] }
        let rows = items.rows.filter { $0.point != nil }
        return Dictionary(zip(rows.map(\.id), room.script.distances(from: me, to: rows.compactMap(\.point))), uniquingKeysWith: { first, _ in first })
    }

    func locate() {
        guard !isLocating else { return }
        isLocating = true
        Task {
            defer { isLocating = false }
            let session = CLServiceSession(authorization: .whenInUse)
            defer { session.invalidate() }
            do {
                for try await update in CLLocationUpdate.liveUpdates() {
                    if let place = update.location?.coordinate { return me = Point(lat: place.latitude, lng: place.longitude) }
                    if update.authorizationDenied || update.authorizationDeniedGlobally { return room.say("Allow location for SpeakEasy in Settings to see what’s near you.") }
                }
            } catch { room.report(error) }
        }
    }
}

extension Room {
    /// The way from each row to the next one with a position in its group, by the row it starts from.
    func ways(in groups: [LiveDocument.Group]) async -> [String: Way] {
        var ways: [String: Way] = [:]
        for group in groups {
            let stops = group.rows.filter { $0.point != nil }, points = stops.compactMap(\.point)
            guard points.count > 1, let legs = try? await legs(points) else { continue }
            for (stop, way) in zip(stops, script.ways(legs, between: points)) { ways[stop.id] = way }
        }
        return ways
    }
}
/// What the ways between stops depend on, so a vote doesn't look them up again.
struct Stops: Hashable {
    var points: [[Point]]
    var unit: String
    var isConnected: Bool
    init(_ groups: [LiveDocument.Group], room: Room) {
        (points, unit, isConnected) = (groups.map { $0.rows.compactMap(\.point) }, room.preferred(.distance), room.isConnected)
    }
}

/// Apple's map with our own pins and routes.
struct PinMap: View {
    struct Pin: Identifiable, Equatable {
        var id: String
        var point: Point
        var name: String
        var number: Int
        var color: Color
        var ink: Color
    }
    struct Path: Identifiable, Equatable {
        var id: String
        var points: [Point]
        var color: Color
    }
    let pins: [Pin]
    var paths: [Path] = []
    var me: Point?
    @Binding var active: String?
    /// Whether fingers move it. A small one lets the page scroll instead.
    var roams = false
    @State private var camera = MapCameraPosition.automatic
    @State private var region: MKCoordinateRegion?
    @Environment(\.theme) private var theme

    var body: some View {
        Map(position: $camera, interactionModes: roams ? .all : []) {
            ForEach(paths) { MapPolyline(coordinates: $0.points.map(\.coordinate)).stroke($0.color.opacity(0.85), style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round)) }
            // The one in front is drawn last, over its neighbors.
            ForEach(pins.filter { $0.id != active } + pins.filter { $0.id == active }) { pin in
                Annotation(pin.name, coordinate: pin.point.coordinate, anchor: .center) {
                    Button { withAnimation(Motion.quick) { active = pin.id } } label: { mark(pin) }.buttonStyle(.plain).accessibilityLabel(pin.name)
                }
                .annotationTitles(.hidden)
            }
            if me != nil { UserAnnotation() }
        }
        .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
        .mapControlVisibility(.hidden)
        .onMapCameraChange(frequency: .onEnd) { region = $0.region }
        .onChange(of: pins.map(\.point), initial: true) { old, new in withAnimation(old == new ? nil : Motion.settle) { fit() } }
        .onChange(of: me) { withAnimation(Motion.settle) { fit() } }
        .onChange(of: active) { follow() }
        .sensoryFeedback(.selection, trigger: active)
        .feedback("Map", data: pins.map(\.name))
    }
    private func mark(_ pin: Pin) -> some View {
        let isActive = pin.id == active
        return Text("\(pin.number)").font(.footnote.weight(.bold)).monospacedDigit().foregroundStyle(pin.ink)
            .frame(width: 27, height: 27).background(pin.color, in: .circle).overlay { Circle().stroke(theme.surface, lineWidth: 2) }
            .scaleEffect(isActive ? 1.3 : 1)
            .overlay(alignment: .bottom) {
                if isActive {
                    Text(pin.name).font(.caption.weight(.semibold)).foregroundStyle(theme.ink).lineLimit(1).fixedSize().padding(.horizontal, 7).padding(.vertical, 4)
                        .background(theme.surface, ignoresSafeAreaEdges: []).offset(y: -36).transition(.opacity)
                }
            }
            // Room for a finger around a small mark.
            .frame(width: 40, height: 40).contentShape(.circle)
            .animation(Motion.quick, value: isActive)
    }

    /// Everything in view, with air around it.
    private func fit() {
        let points = pins.map(\.point) + (me.map { [$0] } ?? [])
        guard let first = points.first else { return }
        let lats = points.map(\.lat), lngs = points.map(\.lng)
        let low = Point(lat: lats.min() ?? first.lat, lng: lngs.min() ?? first.lng), high = Point(lat: lats.max() ?? first.lat, lng: lngs.max() ?? first.lng)
        let span = MKCoordinateSpan(latitudeDelta: max(0.008, (high.lat - low.lat) * 1.45), longitudeDelta: max(0.008, (high.lng - low.lng) * 1.3))
        camera = .region(.init(center: .init(latitude: (low.lat + high.lat) / 2 + span.latitudeDelta * 0.04, longitude: (low.lng + high.lng) / 2), span: span))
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
                        HStack(spacing: 0) {
                            MapList(map: map, width: min(480, max(350, width * 0.38)))
                            Rectangle().fill(theme.line).frame(width: 1)
                            canvas
                        }
                        .frame(height: min(620, max(420, width * 0.46)))
                    } else {
                        canvas.frame(height: min(360, max(260, width * 0.72)))
                        MapCards(map: map)
                    }
                }
                .overlay(alignment: .top) { Hairline() }
                .overlay(alignment: .bottom) { if width >= 700 { Hairline() } }
            }
        }
        .onChange(of: items) { map.items = items }
        .onChange(of: focused, initial: true) { if let focused { map.activeItem = focused } }
        .task(id: Stops(items.groups, room: room)) { if items.route { map.ways = await room.ways(in: items.groups) } }
        .feedback("MapBlock", data: items.rows.map(\.name))
    }
    private var canvas: some View {
        Group {
            // A map costs too much to keep for every message in a long conversation.
            if isInViewport, navigator.map == nil {
                PinMap(pins: map.pins(theme), paths: map.paths(theme), me: map.me, active: Bindable(map).activeItem)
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
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var pane
    var body: some View {
        let shown = map.shown, away = map.away, groups = Dictionary(shown.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let width = shown.count == 1 ? pane : min(356, pane * 0.88)
        ItemTrack(rows: shown.map(\.row), width: width, active: Bindable(map).active) { row, _ in
            ItemRowView(row: row, room: map.room, width: width, pin: groups[row.id].flatMap { map.pin($0, theme) }, away: away[row.id], isShort: true)
                .feedback("MapCard", data: row.name)
        }
    }
}
/// The places beside a map.
private struct MapList: View {
    let map: MapState
    let width: CGFloat
    @Environment(\.theme) private var theme
    var body: some View {
        let shown = map.shown, away = map.away
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(shown) { one in
                        let isFirst = shown.first { $0.group == one.group }?.id == one.id
                        if map.chosen == nil, map.items.groups.count > 1, isFirst, let title = map.items.groups[one.group].title {
                            GroupTitle(title: title, color: map.color(one.group, theme)).padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 10)
                            Hairline()
                        }
                        ItemRowView(row: one.row, room: map.room, width: width, pin: map.pin(one, theme), away: away[one.id])
                            .fixedSize(horizontal: false, vertical: true)
                            .background(map.active == one.id ? theme.soft : .clear, ignoresSafeAreaEdges: [])
                            .overlay(alignment: .trailing) { if map.active == one.id { Rectangle().fill(theme.accent).frame(width: 3) } }
                            .animation(Motion.quick, value: map.active)
                            .id(one.id)
                            .simultaneousGesture(TapGesture().onEnded { map.active = one.id })
                        Hairline()
                        if map.items.route, let way = map.ways[one.id] { WayText(way: way, inset: one.row.isSlim ? 70 : 146) }
                    }
                }
            }
            .onChange(of: map.active) { if let active = map.active { withAnimation(Motion.settle) { proxy.scrollTo(active) } } }
        }
        .frame(width: width)
        .clipped()
    }
}
/// How long it takes to the next place, and how far that is when tapped.
struct WayText: View {
    let way: Way
    /// Where the words beside it start.
    let inset: CGFloat
    @State private var showsDistance = false
    @Environment(\.theme) private var theme
    var body: some View {
        Button { withAnimation(Motion.quick) { showsDistance.toggle() } } label: {
            Text(showsDistance ? "\(way.text) · \(way.distance)" : way.text).font(.footnote).foregroundStyle(theme.muted).monospacedDigit().contentTransition(.interpolate)
                .padding(.leading, inset).frame(maxWidth: .infinity, minHeight: 30, alignment: .leading).background(theme.soft.opacity(0.55), ignoresSafeAreaEdges: []).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .overlay(alignment: .bottom) { Hairline() }
        .feedback(self)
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
                PinMap(pins: map.pins(theme), paths: map.paths(theme), me: map.me, active: Bindable(map).activeItem, roams: true).ignoresSafeArea()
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
        .onChange(of: room.isOffline) { if room.isOffline { navigator.map = nil } }
        .feedback("MapCover", data: map.items.rows.count)
    }
}
