import SwiftUI
import UIKit

/// One of the web app's four themes (`apps/web/src/routes/theme.css`), chosen per device.
struct Theme: Identifiable, Hashable {
    let id: String
    let name: String
    let detail: String
    let isDark: Bool
    /// The display face, or nil for the system font.
    let display: String?
    /// Where the scene's subject sits across the picture, so a crop keeps it.
    let focus: UnitPoint
    let hex: [String: String]

    static func == (a: Theme, b: Theme) -> Bool { a.id == b.id }
    func hash(into hasher: inout Hasher) { hasher.combine(id) }

    private func color(_ name: String) -> Color { Color(hex: hex[name]!) }
    var ink: Color { color("ink") }
    var muted: Color { color("muted") }
    var dim: Color { color("dim") }
    var surface: Color { color("surface") }
    var side: Color { color("side") }
    var soft: Color { color("soft") }
    var hover: Color { color("hover") }
    var line: Color { color("line") }
    var edge: Color { color("edge") }
    var agent: Color { color("agent-name") }
    var accent: Color { color("accent") }
    var accentStrong: Color { color("accent-strong") }
    var accentSoft: Color { color("accent-soft") }
    var accentInk: Color { color("accent-ink") }
    var danger: Color { color("danger") }
    var warn: Color { color("warn") }
    var warnSoft: Color { color("warning-bg") }
    /// Tells apart groups on a map and series in a chart, always in this order. A single one takes the accent.
    func series(_ index: Int, of count: Int) -> Color { count > 1 ? color("series-\(index % 6 + 1)") : accent }
    /// Every theme is dark on a photo.
    var onPhoto: Theme {
        Theme(id: "\(id)-photo", name: name, detail: detail, isDark: true, display: display, focus: focus, hex: hex.merging([
            "ink": "#ffffff", "muted": "#cfc9ce", "dim": "#ebe6ea", "surface": "#1a1319", "soft": "#2a2029", "line": "#6d666c", "edge": "#c4bec3", "warn": "#ffd987", "danger": "#ff958e",
        ].merging(isDark ? [:] : ["accent": "#64f1be", "accent-ink": "#1c101d"]) { $1 }) { $1 })
    }
    var scheme: ColorScheme { isDark ? .dark : .light }
    var scene: String { "Scenes/\(id)" }

    func title(_ size: CGFloat, relativeTo style: Font.TextStyle = .title, weight: Font.Weight = .semibold) -> Font {
        guard let display else { return .system(size: UIFontMetrics(forTextStyle: style.ui).scaledValue(for: size), weight: .bold) }
        return .custom(display, size: size, relativeTo: style).weight(weight)
    }

    static let all: [Theme] = [
        Theme(id: "velvet", name: "Velvet", detail: "Red jazz club", isDark: true, display: "Bodoni Moda 11pt", focus: UnitPoint(x: 0.6, y: 0.5), hex: [
            "ink": "#fff1df", "muted": "#c4a4ba", "dim": "#dfc5d4", "surface": "#1c101d", "side": "#150c16", "soft": "#2f1c2c", "hover": "#3a2234",
            "line": "#3d2838", "edge": "#594054", "agent-name": "#f2a1bd", "accent": "#fab962", "accent-strong": "#ffcf8f", "accent-soft": "#452933",
            "accent-ink": "#1c101d", "danger": "#ff958e", "warn": "#ffd987", "warning-bg": "#473923", "series-1": "#338ced", "series-2": "#e76624", "series-3": "#00a888",
            "series-4": "#d28e05", "series-5": "#e24d8b", "series-6": "#0aac23",
        ]),
        Theme(id: "signal", name: "Signal", detail: "Blue mountain observatories", isDark: true, display: "Space Grotesk", focus: UnitPoint(x: 0.6, y: 0.5), hex: [
            "ink": "#e9eeff", "muted": "#abaed9", "dim": "#c6cbea", "surface": "#0b112c", "side": "#080d23", "soft": "#181f40", "hover": "#20274c",
            "line": "#252c4c", "edge": "#3e476e", "agent-name": "#91c9ff", "accent": "#bf9eff", "accent-strong": "#d4c0ff", "accent-soft": "#2c2756",
            "accent-ink": "#0b112c", "danger": "#ff958e", "warn": "#ffd987", "warning-bg": "#473923", "series-1": "#338ced", "series-2": "#e76624", "series-3": "#00a888",
            "series-4": "#d28e05", "series-5": "#e24d8b", "series-6": "#0aac23",
        ]),
        Theme(id: "harbor", name: "Harbor", detail: "Sunlit lighthouse", isDark: false, display: nil, focus: UnitPoint(x: 0.56, y: 0.5), hex: [
            "ink": "#10342f", "muted": "#526f66", "dim": "#395c54", "surface": "#fcfbf4", "side": "#f3f5ec", "soft": "#eaf0e6", "hover": "#e2ebe1",
            "line": "#dce5db", "edge": "#c4d3c9", "agent-name": "#245db2", "accent": "#087463", "accent-strong": "#056154", "accent-soft": "#d7eee4",
            "accent-ink": "#ffffff", "danger": "#ba4339", "warn": "#86550c", "warning-bg": "#fff6dc", "series-1": "#257de0", "series-2": "#f47230", "series-3": "#00b894",
            "series-4": "#f2a600", "series-5": "#ee7fac", "series-6": "#008a17",
        ]),
        Theme(id: "relay", name: "Relay", detail: "Green cocktail bar", isDark: true, display: "Josefin Sans", focus: UnitPoint(x: 0.46, y: 0.5), hex: [
            "ink": "#fff0d2", "muted": "#9fc9bf", "dim": "#c4e0d9", "surface": "#051f1f", "side": "#041818", "soft": "#102f30", "hover": "#183938",
            "line": "#22403e", "edge": "#395a57", "agent-name": "#ffc880", "accent": "#53f3bf", "accent-strong": "#8dfbd6", "accent-soft": "#16443e",
            "accent-ink": "#051f1f", "danger": "#ff958e", "warn": "#ffd987", "warning-bg": "#473923", "series-1": "#338ced", "series-2": "#e76624", "series-3": "#00a888",
            "series-4": "#d28e05", "series-5": "#e24d8b", "series-6": "#0aac23",
        ]),
    ]
    static func named(_ id: String) -> Theme { all.first { $0.id == id } ?? all[0] }
    /// Kept through signing out: the look belongs to the phone, not to the account.
    static let storageKey = "theme"
}

private extension Font.TextStyle {
    var ui: UIFont.TextStyle {
        switch self {
        case .largeTitle: .largeTitle
        case .title: .title1
        case .title2: .title2
        case .title3: .title3
        case .headline: .headline
        default: .body
        }
    }
}

extension EnvironmentValues {
    @Entry var theme = Theme.all[0]
}

/// Applies the chosen theme to everything inside, including system controls and sheets.
struct Themed: ViewModifier {
    @AppStorage(Theme.storageKey) private var id = Theme.all[0].id
    func body(content: Content) -> some View {
        let theme = Theme.named(id)
        content
            .environment(\.theme, theme)
            .tint(theme.accent)
            .foregroundStyle(theme.ink)
            .preferredColorScheme(theme.scheme)
    }
}
extension View {
    func themed() -> some View { modifier(Themed()) }
}

enum Motion {
    /// Answers a tap. Short enough that the next one never waits.
    static let quick = Animation.snappy(duration: 0.18, extraBounce: 0.04)
    static let settle = Animation.snappy(duration: 0.26, extraBounce: 0.08)
}
