import SwiftUI

extension EnvironmentValues {
    /// Whether bar buttons stand in a column beside the content, as on iPhone Duo's cover. What a person reaches for most
    /// belongs there, not over what they read.
    @Entry var hasSideBar = false
}

/// Whether a screen is being written in beside the keyboard, where the side bar only has room for its own buttons.
struct FillsSideBar: PreferenceKey {
    static let defaultValue = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}

extension View {
    func readsSideBar(_ change: @escaping (Bool) -> Void) -> some View { background(SideBarReader(change: change).accessibilityHidden(true)) }
}

/// What a form is filled in for: a wide button under it, or a checkmark in the side bar, which stays in reach over the keyboard.
struct PrimaryButton: View {
    let title: String
    let isDisabled: Bool
    let action: () -> Void
    @Environment(\.hasSideBar) private var hasSideBar
    @Environment(\.theme) private var theme
    var body: some View {
        if hasSideBar {
            Color.clear.frame(height: 0).toolbar {
                ToolbarItem(placement: .bottomBar) {
                    Button(title, systemImage: "checkmark", action: action)
                        .buttonStyle(.glassProminent).tint(theme.accent).foregroundStyle(theme.accentInk).disabled(isDisabled)
                }
            }
        } else { Button(title, action: action).buttonStyle(.prominent).disabled(isDisabled) }
    }
}

/// SwiftUI has no value for this, only UIKit's traits.
private struct SideBarReader: UIViewRepresentable {
    let change: (Bool) -> Void
    func makeUIView(context: Context) -> Reader { Reader() }
    func updateUIView(_ view: Reader, context: Context) { view.change = change }

    final class Reader: UIView {
        var change: (Bool) -> Void = { _ in }
        private var last: Bool?
        init() {
            super.init(frame: .zero)
            isUserInteractionEnabled = false
            if #available(iOS 27.1, *) { registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (view: Reader, _: UITraitCollection) in view.read() } }
        }
        required init?(coder: NSCoder) { fatalError("Not used from a storyboard") }
        override func didMoveToWindow() {
            super.didMoveToWindow()
            read()
        }
        private func read() {
            guard window != nil, #available(iOS 27.1, *) else { return }
            let next = traitCollection.verticalBarEdge != .unspecified
            guard next != last else { return }
            last = next
            // Reported after the update that brought the view in, which can't change state itself.
            Task { change(next) }
        }
    }
}
