import ActivityKit
import BackgroundTasks
import Core
import SwiftUI

/// Keeps today's plans on the Lock Screen while something with a time is still to come.
enum DayActivities {
    nonisolated private struct Shown: Codable { var day: String, at: Date }

    static func update(_ room: Room, theme: Theme) async {
        let now = Date.now, day = room.today, space = room.space.id
        let stops = (room.moment()?.left ?? []).prefix(8).compactMap { stop -> DayActivity.ContentState.Stop? in
            guard let starts = Date(moment: stop.starts, in: stop.zone), let ends = Date(moment: stop.ends, in: stop.zone), ends > now else { return nil }
            return .init(
                id: stop.id, name: String(stop.name.prefix(80)), symbol: stop.symbol, about: String(stop.about.prefix(80)),
                time: stop.time, starts: starts, ends: ends
            )
        }
        let state = DayActivity.ContentState(stops: stops, colors: .init(surface: theme.hex["surface"]!, ink: theme.hex["ink"]!, dim: theme.hex["dim"]!, accent: theme.hex["accent"]!, isDark: theme.isDark))
        let content = drawn(state)

        let key = key(space)
        var isShown = false
        for activity in Activity<DayActivity>.activities where activity.attributes.space == space && [.active, .stale].contains(activity.activityState) {
            if activity.attributes.day != day || stops.isEmpty {
                await activity.end(nil, dismissalPolicy: .immediate)
                // The app took it away, not the person, so it may come back for a new plan.
                Store.write(key, Shown?.none)
            } else {
                isShown = true
                if activity.content.state != state { await activity.update(content) }
            }
        }
        guard !isShown, !stops.isEmpty, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        // The system takes it away after eight hours. Gone sooner, someone swiped it away and doesn't want it back today.
        if let shown = Store.read(key, as: Shown.self), shown.day == day, now.timeIntervalSince(shown.at) < 8 * 3600 { return }
        let link = AppEnvironment.webURL.appending(path: "\(room.space.slug)/-/itinerary")
        do {
            _ = try Activity.request(attributes: DayActivity(space: space, day: day, link: link), content: content)
            Store.write(key, Shown(day: day, at: now))
        } catch { Telemetry.breadcrumb("activity", "refused", data: ["error": "\(error)"]) }
    }
    /// The system draws again when the first stop is over.
    private static func drawn(_ state: DayActivity.ContentState) -> ActivityContent<DayActivity.ContentState> { .init(state: state, staleDate: state.stops.first?.ends) }

    static let refreshTask = "com.stefan.speakeasy.day"
    /// It only does that once by itself. While the app is closed, a background refresh moves the day on for the stops after it.
    static func refresh() async {
        for activity in Activity<DayActivity>.activities where [.active, .stale].contains(activity.activityState) {
            var state = activity.content.state
            state.stops = Array(state.left(at: .now))
            guard !state.stops.isEmpty else { await activity.end(nil, dismissalPolicy: .immediate); continue }
            await activity.update(drawn(state))
        }
        scheduleRefresh()
    }
    static func scheduleRefresh() {
        let ends = Activity<DayActivity>.activities.filter { [.active, .stale].contains($0.activityState) }.compactMap { $0.content.state.left(at: .now).first?.ends }
        guard let next = ends.min() else { return BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: refreshTask) }
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = next
        // A simulator has no background refresh.
        try? BGTaskScheduler.shared.submit(request)
    }
    private static func key(_ space: String) -> String { "day-activity:\(space)" }
    /// Takes them all away, or only those of one workspace.
    static func end(space: String? = nil) {
        Task {
            for activity in Activity<DayActivity>.activities where space == nil || activity.attributes.space == space { await activity.end(nil, dismissalPolicy: .immediate) }
        }
    }
}

/// Follows the itinerary, the clock and the theme while the app is open.
struct ShowsDayActivity: ViewModifier {
    let account: Account
    @Environment(\.scenePhase) private var phase
    @Environment(\.theme) private var theme

    private struct Cause: Equatable { var isOpen: Bool, room: ObjectIdentifier?, today: [ItineraryView.Row]?, theme: Theme }
    func body(content: Content) -> some View {
        let room = account.room
        content.task(id: Cause(isOpen: phase == .active, room: room.map(ObjectIdentifier.init), today: room?.itinerary?.today, theme: theme)) {
            guard phase == .active, let room else { return }
            while !Task.isCancelled {
                // It can turn midnight where people are at any hour here.
                room.dayChanged()
                await DayActivities.update(room, theme: theme)
                DayActivities.scheduleRefresh()
                try? await Task.sleep(for: .seconds(60))
            }
        }
    }
}
