import ActivityKit
import Foundation

/// Today's plans on the Lock Screen and in the Dynamic Island. The app and the extension that draws it both build this.
/// The app hands over the whole rest of the day, so the extension needs nothing the app has stored.
nonisolated struct DayActivity: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        struct Stop: Codable, Hashable, Identifiable {
            var id: String
            var name: String
            var symbol: String
            var about: String
            /// As the itinerary writes it, such as 19:30–20:30.
            var time: String
            var starts: Date
            var ends: Date?
            /// The day moves on once it is over, or once it starts when nobody said how long it takes.
            var over: Date { ends ?? starts }
        }
        struct Colors: Codable, Hashable { var surface, ink, dim, accent: String, isDark: Bool }
        var stops: [Stop]
        var colors: Colors

        /// The one that is on or comes next, and what follows. The system draws again when the first is over.
        func left(at now: Date) -> ArraySlice<Stop> { stops.drop { $0.over <= now && $0.id != stops.last?.id } }
    }
    var space: String
    var day: String
    /// The itinerary, for a tap.
    var link: URL
}
