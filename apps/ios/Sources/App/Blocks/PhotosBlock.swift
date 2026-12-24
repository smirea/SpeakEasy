import Core
import Feedback
import QuickLook
import SwiftUI

/// One picture keeps its shape and several share a mosaic. The first of a page is its cover, across the whole width.
struct PhotosBlock: View {
    let photos: [LiveDocument.Photo]
    let room: Room
    var isLead = false
    @State private var opened: Int?
    @State private var ratio: Double?
    @Environment(\.theme) private var theme
    @Environment(\.paneWidth) private var pane

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if photos.count == 1, !isLead { single(photos[0]) } else { mosaic.frame(height: min(isLead ? 420 : 340, max(180, pane * (isLead ? 0.7 : 0.62)))) }
            if photos.count == 1, !isLead, !photos[0].alt.isEmpty { Text(photos[0].alt).font(.footnote).foregroundStyle(theme.muted).modifier(PagePadding()) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .modifier(PhotoViewer(photos: photos, room: room, opened: $opened))
        .feedback("Photos", data: photos.count)
    }

    private func single(_ photo: LiveDocument.Photo) -> some View {
        Button { opened = 0 } label: {
            RemoteImage(path: room.photoPath(photo.src), room: room, points: 900) { size in
                let next = size.width / size.height
                Sizes.remember(next, for: photo.src)
                if ratio != next { ratio = next }
            } placeholder: { failed in theme.soft.overlay { if failed { Image(systemName: "photo.badge.exclamationmark").foregroundStyle(theme.muted) } } }
            // From edge to edge. A tall one is cropped here and whole when opened.
            .scaledToFill().frame(width: pane, height: min(520, pane / (ratio ?? Sizes.ratio(photo.src) ?? 1.5))).clipped().contentShape(.rect)
        }
        .buttonStyle(.pressable).accessibilityLabel(photo.alt.isEmpty ? "Photo" : photo.alt)
    }
    @ViewBuilder private var mosaic: some View {
        switch photos.count {
        case 1: tile(0)
        case 2: HStack(spacing: 2) { tile(0); tile(1) }
        case 3: HStack(spacing: 2) { tile(0).containerRelativeFrame(.horizontal) { width, _ in width * 0.62 }; VStack(spacing: 2) { tile(1); tile(2) } }
        case 4: VStack(spacing: 2) { HStack(spacing: 2) { tile(0); tile(1) }; HStack(spacing: 2) { tile(2); tile(3) } }
        default: HStack(spacing: 2) { tile(0); VStack(spacing: 2) { HStack(spacing: 2) { tile(1); tile(2) }; HStack(spacing: 2) { tile(3); tile(4) } } }
        }
    }
    private func tile(_ index: Int) -> some View {
        Button { opened = index } label: {
            Picture(photo: photos[index].src, symbol: "photo", room: room, points: index == 0 ? 800 : 420)
                .overlay { if index == 4, photos.count > 5 { Text("+\(photos.count - 5)").font(.title3.weight(.semibold)).foregroundStyle(.white).frame(maxWidth: .infinity, maxHeight: .infinity).background(.black.opacity(0.5), ignoresSafeAreaEdges: []) } }
                .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityLabel(photos[index].alt.isEmpty ? "Photo \(index + 1)" : photos[index].alt)
        .feedback("PhotoTile", data: index)
    }
}

/// Pictures to swipe through in place, each across the whole width.
struct PhotoPages: View {
    let photos: [String]
    let room: Room
    let points: CGFloat
    /// Makes one the item's cover. Anyone can.
    var setCover: ((String) -> Void)?
    let open: (Int) -> Void
    @State private var at: Int? = 0

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
                ForEach(photos.indices, id: \.self) { page($0).containerRelativeFrame([.horizontal, .vertical]).id($0) }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging).scrollPosition(id: $at).scrollIndicators(.hidden).scrollDisabled(photos.count == 1)
        // Ends with the pane. It would otherwise run on beneath Duo's side bar.
        .clipped()
        // The sheet has its buttons in both top corners.
        .overlay(alignment: setCover == nil ? .topTrailing : .top) {
            if photos.count > 1 { Text("\((at ?? 0) + 1)/\(photos.count)").font(.footnote.weight(.semibold)).monospacedDigit().foregroundStyle(.white).padding(.horizontal, 9).padding(.vertical, 5).background(.black.opacity(0.45), ignoresSafeAreaEdges: []).padding(.top, setCover == nil ? 0 : 25).allowsHitTesting(false) }
        }
        .sensoryFeedback(.success, trigger: photos.first)
    }
    @ViewBuilder private func page(_ index: Int) -> some View {
        let page = Button { open(index) } label: { Picture(photo: photos[index], symbol: "photo", room: room, points: points).contentShape(.rect) }
            .buttonStyle(.pressable).accessibilityLabel("Photo \(index + 1)")
        if let setCover, index > 0 {
            page.contextMenu { Button("Use as cover", systemImage: "photo.badge.checkmark") { setCover(photos[index]); at = 0 } }
        } else { page }
    }
}

/// Pictures in Quick Look, where they zoom, page, save and share as everywhere else on the phone.
struct PhotoViewer: ViewModifier {
    let photos: [LiveDocument.Photo]
    let room: Room
    /// The one to start with.
    @Binding var opened: Int?
    @State private var shown: URL?
    @State private var files: [URL] = []

    func body(content: Content) -> some View {
        content
            .quickLookPreview($shown, in: files)
            .task(id: opened) {
                guard let start = opened else { return }
                let photos = photos, api = room.api, paths = photos.map { room.photoPath($0.src) }
                let found = await withTaskGroup(of: (Int, URL?).self) { group in
                    for (index, path) in paths.enumerated() {
                        let name = photos[index].alt.isEmpty ? "Photo \(index + 1)" : photos[index].alt
                        group.addTask { (index, try? await FileCache.photo(name, path: path, api: api)) }
                    }
                    var found: [Int: URL] = [:]
                    for await (index, file) in group { found[index] = file }
                    return found
                }
                guard !Task.isCancelled else { return }
                opened = nil
                guard let first = found[start] else { return room.say("This photo isn’t saved here. It opens once you’re back online.") }
                // Without a connection it shows the ones there are.
                files = found.sorted { $0.key < $1.key }.map(\.value)
                shown = first
            }
    }
}
