import Core
import Feedback
import SwiftUI

/// What a page is about, on the picture it opens with: who wrote it, its first words and its key numbers. It is as tall as
/// they need, with the picture in view above them.
struct CoverBlock<Byline: View>: View {
    let photos: [LiveDocument.Photo]
    let blocks: [Core.Block]
    let room: Room
    @ViewBuilder let byline: Byline
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var pane
    @Environment(\.pageMargin) private var margin

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            byline
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                if let numbers = block.numbers { KeyNumbers(numbers: numbers, room: room) } else {
                    InlineText(items: block.inline ?? [], room: room, font: pane >= 700 ? .title3 : .body, weight: .medium).lineSpacing(3).frame(maxWidth: 640, alignment: .leading)
                }
            }
        }
        .foregroundStyle(theme.onPhoto.ink).shadow(color: .black.opacity(0.35), radius: 1, y: 1)
        .padding(.horizontal, margin).padding(.top, 76).padding(.bottom, 20)
        .frame(maxWidth: .infinity, alignment: .leading)
        // As tall as the words, so they read on any picture and the rest of it stays clear.
        .background { LinearGradient(stops: [.init(color: .black.opacity(0.86), location: 0), .init(color: .black.opacity(0.62), location: 0.76), .init(color: .clear, location: 1)], startPoint: .bottom, endPoint: .top).allowsHitTesting(false) }
        .padding(.top, min(260, pane * 0.36))
        .frame(minHeight: min(500, max(300, pane * 0.7)), alignment: .bottom)
        .environment(\.theme, theme.onPhoto)
        .background { PhotosBlock(photos: photos, room: room, fills: true) }
        .feedback("Cover", data: photos.count)
    }
}
