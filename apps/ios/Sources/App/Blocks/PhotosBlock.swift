import Core
import Feedback
import SwiftUI

/// One picture keeps its shape and several share a mosaic. The first of a page is its cover, across the whole width.
struct PhotosBlock: View {
    let photos: [LiveDocument.Photo]
    let room: Room
    var isLead = false
    /// Makes a picture the item's cover. Anyone can.
    var cover: Lightbox.Cover?
    @State private var opened: Opened?
    @State private var ratio: Double?
    @State private var width: CGFloat = 0
    @Namespace private var zoom
    @Environment(\.theme) private var theme

    private struct Opened: Identifiable { let id: Int }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if photos.count == 1, !isLead { single(photos[0]) } else { mosaic.frame(height: min(isLead ? 420 : 340, max(180, width * (isLead ? 0.7 : 0.62)))) }
            if photos.count == 1, !isLead, !photos[0].alt.isEmpty { Text(photos[0].alt).font(.footnote).foregroundStyle(theme.muted).modifier(PagePadding()) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .fullScreenCover(item: $opened) { start in
            Lightbox(photos: photos, start: start.id, room: room, cover: cover).navigationTransition(.zoom(sourceID: min(start.id, 4), in: zoom))
        }
        .feedback("Photos", data: photos.count)
    }

    private func single(_ photo: LiveDocument.Photo) -> some View {
        Button { opened = Opened(id: 0) } label: {
            RemoteImage(path: room.photoPath(photo.src), room: room, points: 900) { size in
                let next = size.width / size.height
                Sizes.remember(next, for: photo.src)
                if ratio != next { ratio = next }
            } placeholder: { failed in theme.soft.overlay { if failed { Image(systemName: "photo.badge.exclamationmark").foregroundStyle(theme.muted) } } }
            .aspectRatio(ratio ?? Sizes.ratio(photo.src) ?? 1.5, contentMode: .fit)
            .frame(maxWidth: .infinity, maxHeight: 520)
        }
        .buttonStyle(.pressable).matchedTransitionSource(id: 0, in: zoom).accessibilityLabel(photo.alt.isEmpty ? "Photo" : photo.alt)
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
        Button { opened = Opened(id: index) } label: {
            Picture(photo: photos[index].src, symbol: "photo", room: room, points: index == 0 ? 800 : 420)
                .overlay { if index == 4, photos.count > 5 { Text("+\(photos.count - 5)").font(.title3.weight(.semibold)).foregroundStyle(.white).frame(maxWidth: .infinity, maxHeight: .infinity).background(.black.opacity(0.5), ignoresSafeAreaEdges: []) } }
                .contentShape(.rect)
        }
        .buttonStyle(.pressable).matchedTransitionSource(id: index, in: zoom)
        .accessibilityLabel(photos[index].alt.isEmpty ? "Photo \(index + 1)" : photos[index].alt)
        .feedback("PhotoTile", data: index)
    }
}

/// Pictures at full size. Swiping goes to the next one, pinching or a double tap zooms in, and pulling down closes.
struct Lightbox: View {
    struct Cover {
        var current: String?
        var set: (String) -> Void
    }
    let photos: [LiveDocument.Photo]
    let room: Room
    var cover: Cover?
    @State private var at: Int?
    @Environment(\.dismiss) private var dismiss

    init(photos: [LiveDocument.Photo], start: Int, room: Room, cover: Cover? = nil) {
        (self.photos, self.room, self.cover) = (photos, room, cover)
        _at = State(initialValue: start)
    }
    private var photo: LiveDocument.Photo { photos[min(at ?? 0, photos.count - 1)] }

    var body: some View {
        NavigationStack {
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    ForEach(photos.indices, id: \.self) { ZoomablePhoto(path: room.photoPath(photos[$0].src), room: room, isShown: at == $0).containerRelativeFrame([.horizontal, .vertical]).id($0).accessibilityLabel(photos[$0].alt.isEmpty ? "Photo \($0 + 1)" : photos[$0].alt) }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging).scrollPosition(id: $at).scrollIndicators(.hidden)
            .ignoresSafeArea()
            .background(.black)
            .overlay(alignment: .bottom) {
                if !photo.alt.isEmpty { Text(photo.alt).font(.subheadline).foregroundStyle(.white).multilineTextAlignment(.center).padding(.horizontal, 24).padding(.vertical, 14).shadow(color: .black, radius: 4) }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } }
                if photos.count > 1 { ToolbarItem(placement: .principal) { Text("\((at ?? 0) + 1) of \(photos.count)").font(.subheadline.weight(.medium)).monospacedDigit().foregroundStyle(.white) } }
                if let cover {
                    ToolbarItem(placement: .primaryAction) {
                        let isCover = cover.current == photo.src
                        Button(isCover ? "Cover" : "Use as cover") { cover.set(photo.src) }.disabled(isCover)
                    }
                }
            }
            .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
            .modifier(SpokenTitle("Photos"))
        }
        .environment(\.colorScheme, .dark)
        .sensoryFeedback(.success, trigger: cover?.current)
        .feedback("Lightbox", data: (count: photos.count, at: at))
    }
}

/// UIKit's scroll view, the one that pinches, double-taps and settles as everywhere else on the phone.
private struct ZoomablePhoto: View {
    let path: String
    let room: Room
    let isShown: Bool
    @State private var image: UIImage?
    @State private var hasFailed = false
    var body: some View {
        Group {
            if let image { Zoom(image: image, isShown: isShown) } else if hasFailed { Image(systemName: "photo.badge.exclamationmark").font(.title).foregroundStyle(.white.opacity(0.6)) } else { ProgressView().tint(.white) }
        }
        .task(id: path) {
            // What the page already drew stands in until the sharp one is ready.
            image = [800, 420, 380, 320].lazy.compactMap { FileCache.ready(path, pixels: $0 * 3) }.first
            do { image = try await FileCache.image(path, pixels: 3000, api: room.api) } catch { hasFailed = image == nil && !error.isCancellation }
        }
    }

    private struct Zoom: UIViewRepresentable {
        let image: UIImage
        let isShown: Bool
        func makeUIView(context: Context) -> Canvas { Canvas() }
        func updateUIView(_ view: Canvas, context: Context) {
            if view.picture.image !== image { view.picture.image = image; view.setNeedsLayout() }
            if !isShown, view.zoomScale > 1 { view.setZoomScale(1, animated: false) }
        }
    }
    private final class Canvas: UIScrollView, UIScrollViewDelegate {
        let picture = UIImageView()
        private var fitted = CGSize.zero
        init() {
            super.init(frame: .zero)
            delegate = self
            (minimumZoomScale, maximumZoomScale) = (1, 4)
            (showsHorizontalScrollIndicator, showsVerticalScrollIndicator) = (false, false)
            contentInsetAdjustmentBehavior = .never
            picture.contentMode = .scaleAspectFit
            picture.isUserInteractionEnabled = true
            addSubview(picture)
            let twice = UITapGestureRecognizer(target: self, action: #selector(tappedTwice))
            twice.numberOfTapsRequired = 2
            addGestureRecognizer(twice)
        }
        @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
        override func layoutSubviews() {
            super.layoutSubviews()
            if fitted != bounds.size { fitted = bounds.size; zoomScale = 1; picture.frame = bounds; contentSize = bounds.size }
        }
        func viewForZooming(in _: UIScrollView) -> UIView? { picture }
        @objc private func tappedTwice(_ tap: UITapGestureRecognizer) {
            guard zoomScale == 1 else { return setZoomScale(1, animated: true) }
            let at = tap.location(in: picture), size = CGSize(width: bounds.width / 2.5, height: bounds.height / 2.5)
            zoom(to: CGRect(x: at.x - size.width / 2, y: at.y - size.height / 2, width: size.width, height: size.height), animated: true)
        }
    }
}
