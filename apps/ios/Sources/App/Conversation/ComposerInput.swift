import Core
import SwiftUI
import UniformTypeIdentifiers

/// The text view behind the composer, for what SwiftUI's fields can't do: the cursor, pasted files, colored mentions, and a
/// hardware Return that sends.
struct ComposerInput: UIViewRepresentable {
    @Binding var text: String
    let writer: Writer
    let theme: Theme
    let label: String
    let typed: () -> Void
    /// Escape, and the arrows and Return while suggestions are open. True when it was used.
    let key: (UIKeyboardHIDUsage) -> Bool

    func makeUIView(context: Context) -> Input {
        let view = Input()
        view.delegate = context.coordinator
        view.font = .preferredFont(forTextStyle: .body)
        view.adjustsFontForContentSizeCategory = true
        view.backgroundColor = .clear
        view.isScrollEnabled = false
        view.textContainerInset = UIEdgeInsets(top: 12, left: 0, bottom: 12, right: 0)
        view.textContainer.lineFragmentPadding = 0
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.setContentHuggingPriority(.defaultLow, for: .horizontal)
        // Focus only takes once the view is in a window.
        view.entered = { [weak view, writer] in writer.view = view }
        return view
    }
    func updateUIView(_ view: Input, context: Context) {
        context.coordinator.parent = self
        view.accessibilityLabel = label
        view.tintColor = UIColor(theme.accent)
        view.keyboardAppearance = theme.isDark ? .dark : .light
        view.attach = writer.attach
        view.submit = writer.submit
        view.key = key
        // Never replace text under an input method's composition.
        if view.text != text, view.markedTextRange == nil {
            view.text = text
            view.selectedRange = NSRange(location: text.utf16.count, length: 0)
            writer.cursor = view.selectedRange.location
            context.coordinator.syncLength(text.utf16.count)
        }
        context.coordinator.color(view)
    }
    func sizeThatFits(_ proposal: ProposedViewSize, uiView: Input, context: Context) -> CGSize? {
        guard let width = proposal.width, width.isFinite, width > 0 else { return nil }
        let height = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        // Grows with what is written, up to a share of the screen that leaves the conversation readable above the keyboard.
        let limit = max(150, (uiView.window?.bounds.height ?? 678) * 0.28)
        if uiView.isScrollEnabled != (height > limit) { uiView.isScrollEnabled = height > limit }
        return CGSize(width: width, height: min(height, limit))
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: ComposerInput
        private var colored: (text: String, theme: String, version: Int)?
        private var lastLength = 0
        init(_ parent: ComposerInput) { self.parent = parent }

        func syncLength(_ length: Int) { lastLength = length }

        func textViewDidChange(_ view: UITextView) {
            let current = view.text ?? ""
            let length = current.utf16.count
            let cursor = view.selectedRange.location
            // Replace completed `:slug:` with its standard emoji when typing the closing `:`.
            if view.markedTextRange == nil, view.selectedRange.length == 0,
               length == lastLength + 1, cursor >= 3,
               let match = parent.writer.room.script.completedEmoji(in: current, at: cursor),
               let start = view.position(from: view.beginningOfDocument, offset: match.start),
               let end = view.position(from: start, offset: match.end - match.start),
               let range = view.textRange(from: start, to: end) {
                lastLength = length - (match.end - match.start) + match.emoji.utf16.count
                view.replace(range, withText: match.emoji)
            }
            let updated = view.text ?? ""
            lastLength = updated.utf16.count
            parent.writer.cursor = view.selectedRange.location
            parent.text = updated
            color(view)
            parent.typed()
        }
        func textViewDidChangeSelection(_ view: UITextView) {
            if parent.writer.cursor != view.selectedRange.location { parent.writer.cursor = view.selectedRange.location }
        }
        func textViewDidBeginEditing(_ view: UITextView) { parent.writer.focusChanged(true) }
        func textViewDidEndEditing(_ view: UITextView) { parent.writer.focusChanged(false) }

        /// Mentions and channels take their color as soon as they name something real.
        func color(_ view: UITextView) {
            guard view.markedTextRange == nil else { return }
            let next = (view.text ?? "", parent.theme.id, parent.writer.room.textVersion)
            if let colored, colored == next { return }
            colored = next
            let storage = view.textStorage, all = NSRange(location: 0, length: storage.length)
            let ink = UIColor(parent.theme.ink)
            storage.beginEditing()
            storage.setAttributes([.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: ink], range: all)
            for span in parent.writer.room.script.references(next.0) where span.end <= storage.length {
                storage.addAttribute(.foregroundColor, value: UIColor(parent.theme.accent), range: NSRange(location: span.start, length: span.end - span.start))
            }
            storage.endEditing()
            view.typingAttributes = [.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: ink]
        }
    }

    final class Input: UITextView {
        var attach: ([Attachment]) -> Void = { _ in }
        var submit: () -> Void = {}
        var key: (UIKeyboardHIDUsage) -> Bool = { _ in false }
        var entered: () -> Void = {}

        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil { entered() }
        }

        override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
            if action == #selector(paste(_:)), UIPasteboard.general.hasImages || !fileURLs.isEmpty { return true }
            return super.canPerformAction(action, withSender: sender)
        }
        private var fileURLs: [URL] { (UIPasteboard.general.urls ?? []).filter(\.isFileURL) }
        override func paste(_ sender: Any?) {
            let board = UIPasteboard.general
            let files = fileURLs.compactMap(Attachment.init(copying:))
            if !files.isEmpty { return attach(files) }
            guard board.hasImages, !board.hasStrings else { return super.paste(sender) }
            let types: [(UTType, String)] = [(.gif, "gif"), (.png, "png"), (.jpeg, "jpg"), (.webP, "webp"), (.heic, "heic")]
            for (type, name) in types {
                if let data = board.data(forPasteboardType: type.identifier), let picture = Attachment(picture: data, name: "Image.\(name)", type: type) { return attach([picture]) }
            }
            if let data = board.image?.pngData(), let picture = Attachment(data: data, name: "Image.png", type: "image/png") { attach([picture]) }
        }
        override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
            guard let press = presses.first?.key else { return super.pressesBegan(presses, with: event) }
            if key(press.keyCode) { return }
            // The keyboard on screen has no modifiers and never comes through here, so its Return still adds a line.
            if press.keyCode == .keyboardReturnOrEnter, !press.modifierFlags.contains(.shift), markedTextRange == nil { return submit() }
            super.pressesBegan(presses, with: event)
        }
    }
}

extension Attachment {
    /// iPhones shoot HEIC, which neither the web nor agents can show, so those become JPEG.
    nonisolated init?(picture data: Data, name: String, type: UTType) {
        let base = (name as NSString).deletingPathExtension
        if type.conforms(to: .heic) || type.conforms(to: .heif) || !["image/jpeg", "image/png", "image/gif", "image/webp"].contains(type.preferredMIMEType) {
            guard let jpeg = UIImage(data: data)?.jpegData(compressionQuality: 0.9) else { return nil }
            self.init(data: jpeg, name: base + ".jpg", type: "image/jpeg")
        } else { self.init(data: data, name: name, type: type.preferredMIMEType ?? "image/jpeg") }
    }
}
