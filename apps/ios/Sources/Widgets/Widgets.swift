import ActivityKit
import SwiftUI
import WidgetKit

@main
struct Widgets: WidgetBundle {
    var body: some Widget { DayWidget() }
}

struct DayWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: DayActivity.self) { context in
            Day(state: context.state)
                .padding(.horizontal, 18).padding(.vertical, 14)
                .activityBackgroundTint(context.state.colors.back)
                .activitySystemActionForegroundColor(Color(hex: context.state.colors.ink))
                .widgetURL(context.attributes.link)
        } dynamicIsland: { context in
            let state = context.state, next = state.left(at: .now).first
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) { Day(state: state, isIsland: true).padding(.horizontal, 6) }
            } compactLeading: {
                Image(systemName: next?.symbol ?? "calendar").foregroundStyle(state.colors.onBlack)
            } compactTrailing: {
                if let next { Text(Self.compactTime(next.time)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8) }
            } minimal: {
                Image(systemName: next?.symbol ?? "calendar").foregroundStyle(state.colors.onBlack)
            }
            .widgetURL(context.attributes.link)
        }
    }

    /// The start time alone for the compact island, keeping AM/PM while dropping any end time or time zone.
    private static func compactTime(_ text: String) -> String {
        let start = String(text.split(separator: "–", maxSplits: 1).first ?? Substring(text)).trimmingCharacters(in: .whitespaces)
        let parts = start.split(separator: " ")
        if parts.count >= 2, parts[1].caseInsensitiveCompare("AM") == .orderedSame || parts[1].caseInsensitiveCompare("PM") == .orderedSame {
            return "\(parts[0]) \(parts[1])"
        }
        return parts.first.map(String.init) ?? start
    }
}

private extension DayActivity.ContentState.Colors {
    /// The Dynamic Island is black whatever the theme, and a light theme's accent is too dark for it.
    var onBlack: Color { isDark ? Color(hex: accent) : .white }
    /// The Lock Screen's glass turns a light theme's cream into yellow.
    var back: Color { isDark ? Color(hex: surface) : .white }
}

/// What is next, how soon, and the two after it.
private struct Day: View {
    let state: DayActivity.ContentState
    var isIsland = false
    private var ink: Color { isIsland ? .white : Color(hex: state.colors.ink) }
    private var dim: Color { isIsland ? .white.opacity(0.7) : Color(hex: state.colors.dim) }
    private var accent: Color { isIsland ? state.colors.onBlack : Color(hex: state.colors.accent) }

    var body: some View {
        let left = state.left(at: .now)
        VStack(alignment: .leading, spacing: 10) {
            if left.isEmpty { Text("Nothing else today").font(.headline).foregroundStyle(ink) }
            if let next = left.first {
                HStack(spacing: 12) {
                    Image(systemName: next.symbol).font(.title3).foregroundStyle(accent).frame(width: 28)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(next.name).font(.headline).foregroundStyle(ink)
                        Text([next.time, next.about].filter { !$0.isEmpty }.joined(separator: " · ")).font(.subheadline).foregroundStyle(dim)
                    }
                    .lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                    // Counts by itself, without the app.
                    Text(.currentDate, format: .reference(to: next.starts, allowedFields: [.hour, .minute], maxFieldCount: 1, thresholdField: .day))
                        .font(.subheadline.weight(.semibold)).foregroundStyle(accent).multilineTextAlignment(.trailing).lineLimit(1).frame(maxWidth: 104, alignment: .trailing)
                }
            }
            if left.count > 1 {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(left.dropFirst().prefix(2)) { stop in
                        HStack(spacing: 12) {
                            Image(systemName: stop.symbol).font(.footnote).foregroundStyle(dim).frame(width: 28)
                            Text(stop.name).foregroundStyle(ink).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                            Text(stop.time).foregroundStyle(dim)
                        }
                    }
                }
                .font(.subheadline)
            }
        }
        .monospacedDigit()
    }
}
