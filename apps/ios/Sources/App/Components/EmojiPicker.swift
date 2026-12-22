import Core
import Feedback
import SwiftUI

/// A standard emoji, or one the workspace added, written `:name:`.
struct EmojiView: View {
    let emoji: String
    let room: Room
    var size: CGFloat = 20
    var body: some View {
        if emoji.hasPrefix(":"), let custom = room.state.emoji.first(where: { ":\($0.name):" == emoji }) {
            RemoteImage(path: room.filePath(custom.key), room: room, points: 48) { _ in Color.clear }
                .scaledToFit().frame(width: size * 1.2, height: size * 1.2)
        } else { Text(emoji).font(.system(size: size)) }
    }
}

struct EmojiPicker: View {
    let room: Room
    let navigator: Navigator
    let pick: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    private let standard: [String]

    init(room: Room, navigator: Navigator, pick: @escaping (String) -> Void) {
        self.room = room
        self.navigator = navigator
        self.pick = pick
        standard = room.script.emoji()
    }

    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 46), spacing: 4)], spacing: 4) {
                ForEach(standard, id: \.self) { emoji in button(emoji, label: emoji) }
                ForEach(room.state.emoji, id: \.name) { custom in button(":\(custom.name):", label: custom.name) }
                Button("Add custom emoji", systemImage: "plus") {
                    dismiss()
                    navigator.sheet = .newEmoji
                }
                .labelStyle(.iconOnly).font(.title3).foregroundStyle(theme.muted).frame(width: 46, height: 46).contentShape(.rect)
            }
            .buttonStyle(.pressable)
            .padding(16)
        }
        .padding(.top, 14)
        .presentationDetents([.height(330), .large])
        .presentationDragIndicator(.visible)
        .themed()
        .feedback(self)
    }
    private func button(_ emoji: String, label: String) -> some View {
        Button {
            pick(emoji)
            dismiss()
        } label: { EmojiView(emoji: emoji, room: room, size: 28).frame(width: 46, height: 46).contentShape(.rect) }
            .accessibilityLabel(label)
    }
}
