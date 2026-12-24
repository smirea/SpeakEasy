import SwiftUI

extension EnvironmentValues {
    /// The side margin text keeps from the edge. Pictures and cards ignore it and run full width.
    @Entry var pageMargin: CGFloat = 20
    /// How wide the pane is, which decides whether places stand under or beside each other.
    @Entry var paneWidth: CGFloat = 390
    /// How far a block's column stands from the edges of a wide pane. What scrolls sideways passes through it.
    @Entry var bleed: CGFloat = 0
    /// Whether the enclosing message row currently intersects the scroll viewport.
    /// Defaults to `true` outside a `MessageList`, so standalone screens and sheets always load.
    @Entry var isInViewport = true
}

/// Tells what is inside how wide it is. The system's bars at the side are only out of the way in here.
struct MeasuredPane: ViewModifier {
    @State private var width: CGFloat = 390
    func body(content: Content) -> some View {
        // The frame takes what the pane is offered. Content laid out for a wider pane would otherwise keep it that wide.
        content.environment(\.paneWidth, width).frame(minWidth: 0, maxWidth: .infinity).onGeometryChange(for: CGFloat.self) { $0.size.width.rounded(.down) } action: { if $0 > 0 { width = $0 } }
    }
}

/// Gives a little under the finger, right away, and springs back.
struct PressableStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.72 : 1)
            .animation(Motion.quick, value: configuration.isPressed)
    }
}
extension ButtonStyle where Self == PressableStyle { static var pressable: PressableStyle { PressableStyle() } }

/// A full-width row that brightens under the finger.
struct RowStyle: ButtonStyle {
    var isSelected = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(.horizontal, margin)
            .background(configuration.isPressed ? theme.hover : isSelected ? theme.soft : .clear)
            .contentShape(.rect)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
            .animation(Motion.quick, value: isSelected)
    }
}

/// The one filled button of a screen.
struct ProminentStyle: ButtonStyle {
    @Environment(\.theme) private var theme
    @Environment(\.isEnabled) private var isEnabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(theme.accentInk)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(theme.accent)
            .opacity(isEnabled ? configuration.isPressed ? 0.8 : 1 : 0.4)
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(Motion.quick, value: configuration.isPressed)
            .animation(Motion.quick, value: isEnabled)
    }
}
extension ButtonStyle where Self == ProminentStyle { static var prominent: ProminentStyle { ProminentStyle() } }

/// A quiet heading over a group of rows.
struct SectionTitle<Trailing: View>: View {
    let title: String
    @ViewBuilder var trailing: Trailing
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    var body: some View {
        HStack {
            Text(title).font(.subheadline.weight(.medium)).foregroundStyle(theme.muted).accessibilityAddTraits(.isHeader)
            Spacer()
            trailing
        }
        .frame(minHeight: 44)
        .padding(.horizontal, margin)
    }
}
extension SectionTitle where Trailing == EmptyView { init(_ title: String) { self.init(title: title) { EmptyView() } } }

struct Hairline: View {
    @Environment(\.theme) private var theme
    var body: some View { Rectangle().fill(theme.line).frame(height: 1).accessibilityHidden(true) }
}

struct ErrorText: View {
    let text: String?
    @Environment(\.theme) private var theme
    var body: some View {
        if let text {
            Text(text).font(.subheadline).foregroundStyle(theme.danger).fixedSize(horizontal: false, vertical: true)
                .transition(.opacity)
        }
    }
}
