import ActivityKit
import Core
import SwiftUI

/// Keeps today's plans on the Lock Screen while something with a time is still to come.
enum DayActivities {
    nonisolated private struct Shown: Codable { var day: String, at: Date }

    static func update(_ room: Room, theme: Theme) async {
        let now = Date.now, day = now.day, space = room.space.id
        let stops = (room.moment(at: now.time)?.left ?? []).prefix(8).compactMap { stop -> DayActivity.ContentState.Stop? in
            guard let starts = Date(time: stop.starts) else { return nil }
            // A night out ends after midnight.
            let ends = stop.ends.flatMap(Date.init(time:)).map { $0 < starts ? $0.adding(days: 1) : $0 }
            return .init(
                id: stop.id, name: String(stop.name.prefix(80)), symbol: stop.symbol, about: String(stop.about.prefix(80)),
                time: [stop.starts, stop.ends].compactMap(\.self).joined(separator: "–"), starts: starts, ends: ends
            )
        }
        let state = DayActivity.ContentState(stops: stops, colors: .init(surface: theme.hex["surface"]!, ink: theme.hex["ink"]!, dim: theme.hex["dim"]!, accent: theme.hex["accent"]!, isDark: theme.isDark))
        let content = ActivityContent(state: state, staleDate: stops.first?.over)

        var isShown = false
        for activity in Activity<DayActivity>.activities where activity.attributes.space == space {
            if activity.attributes.day != day || stops.isEmpty { await activity.end(nil, dismissalPolicy: .immediate) } else if activity.activityState == .active || activity.activityState == .stale {
                isShown = true
                if activity.content.state != state { await activity.update(content) }
            }
        }
        guard !isShown, !stops.isEmpty, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        // The system takes it away after eight hours. Gone sooner, someone swiped it away and doesn't want it back today.
        let key = "day-activity:\(space)"
        if let shown = Store.read(key, as: Shown.self), shown.day == day, now.timeIntervalSince(shown.at) < 8 * 3600 { return }
        let link = AppEnvironment.webURL.appending(path: "\(room.space.slug)/-/itinerary")
        do {
            _ = try Activity.request(attributes: DayActivity(space: space, day: day, link: link), content: content)
            Store.write(key, Shown(day: day, at: now))
        } catch { Telemetry.breadcrumb("activity", "refused", data: ["error": "\(error)"]) }
    }
    static func end() {
        Task { for activity in Activity<DayActivity>.activities { await activity.end(nil, dismissalPolicy: .immediate) } }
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
                await DayActivities.update(room, theme: theme)
                try? await Task.sleep(for: .seconds(60))
            }
        }
    }
}
