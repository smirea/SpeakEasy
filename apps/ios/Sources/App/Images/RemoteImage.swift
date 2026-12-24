import Core
import SwiftUI

extension Room {
    func filePath(_ key: String) -> String { path("file?key=\(escaped(key))") }
    func previewImagePath(_ url: String) -> String { path("preview-image?url=\(escaped(url))") }
    /// A picture of an item or a page. Our own copies are `file:<key>`.
    func photoPath(_ photo: String) -> String { photo.hasPrefix("file:") ? filePath(String(photo.dropFirst(5))) : previewImagePath(photo) }
}

/// An image the workspace serves, shown at once when it was seen before.
struct RemoteImage<Placeholder: View>: View {
    let path: String
    let room: Room
    /// The longest side it is drawn at, in points.
    let points: CGFloat
    var loaded: (CGSize) -> Void = { _ in }
    @ViewBuilder let placeholder: (_ failed: Bool) -> Placeholder
    @State private var image: UIImage?
    @State private var hasFailed = false
    @Environment(\.displayScale) private var scale
    @Environment(\.isInViewport) private var isInViewport

    private struct Load: Equatable {
        var path: String
        var isInViewport: Bool
    }

    var body: some View {
        let pixels = Int(points * scale)
        let shown = isInViewport ? (image ?? FileCache.ready(path, pixels: pixels)) : nil
        Group {
            if let shown { Image(uiImage: shown).resizable() } else { placeholder(hasFailed) }
        }
        .task(id: Load(path: path, isInViewport: isInViewport)) {
            guard isInViewport else {
                // Release decoded bitmaps once a message scrolls away so memory stays bounded under `FileCache`.
                image = nil
                return
            }
            hasFailed = false
            image = FileCache.ready(path, pixels: pixels)
            if image == nil {
                do { image = try await FileCache.image(path, pixels: pixels, api: room.api) } catch { hasFailed = !error.isCancellation }
            }
            if let size = image?.size { loaded(size) }
        }
    }
}

/// Faces are square with the corners just broken, like everything else here.
nonisolated struct AvatarShape: Shape {
    let side: CGFloat
    func path(in rect: CGRect) -> Path { Path(roundedRect: rect, cornerRadius: side * 0.1) }
}

/// A person's picture, or their initials on the same color as on the web.
struct AvatarView: View {
    let member: Member
    let room: Room
    var size: CGFloat = 32
    /// Only being offline shows.
    var presence: Bool?
    /// Outlines the picture. A see-through one gets a background too, so nothing shows through.
    var border: Color?
    @Environment(\.theme) private var theme
    @ScaledMetric(relativeTo: .body) private var unit = 1

    var body: some View {
        let side = size * min(unit, 1.5)
        let shape = AvatarShape(side: side)
        Group {
            if let key = member.avatar {
                RemoteImage(path: room.filePath(key), room: room, points: max(side, 64)) { _ in initials(side) }
            } else { initials(side) }
        }
        .frame(width: side, height: side)
        .background { if border != nil { theme.surface } }
        .clipShape(shape)
        .overlay { if let border { shape.stroke(border, lineWidth: 2) } }
        .overlay(alignment: .bottomTrailing) {
            if presence == false {
                Circle().fill(theme.edge)
                    .stroke(theme.surface, lineWidth: 2)
                    .frame(width: side * 0.3, height: side * 0.3)
                    .offset(x: side * 0.08, y: side * 0.08)
                    .transition(.scale.combined(with: .opacity))
            }
        }
        .animation(Motion.settle, value: presence)
        .accessibilityHidden(true)
    }
    private func initials(_ side: CGFloat) -> some View { Initials(name: member.name, handle: member.handle, script: room.script, side: side) }
}

/// Stands in for a picture of someone or something named.
private struct Initials: View {
    let name: String
    let handle: String
    let script: SharedScript
    let side: CGFloat
    @Environment(\.theme) private var theme

    private struct Key: Hashable { var name: String, handle: String }
    private static var known: [Key: SharedScript.AvatarFallback] = [:]
    private var look: SharedScript.AvatarFallback? {
        let key = Key(name: name, handle: handle)
        if let look = Self.known[key] { return look }
        let next = script.avatar(name: name, handle: handle)
        Self.known[key] = next
        return next
    }

    var body: some View {
        let look = look
        // Two letters are too small to read on the smallest avatars.
        let letters = (look?.initials ?? "").prefix(side > 20 ? 2 : 1)
        Text(letters)
            .font(.system(size: side * (letters.count > 1 ? 0.46 : 0.62), weight: .bold)).tracking(-side * 0.016)
            .foregroundStyle(look.map { Color(hex: $0.color) } ?? theme.ink)
            .frame(width: side, height: side)
            .background(look.map { Color(hex: $0.background) } ?? theme.soft)
    }
}

/// A workspace's picture, or its initials.
struct SpaceIcon: View {
    let space: Space
    let room: Room
    let side: CGFloat
    /// One size for every place it shows, so a flat image finds it already loaded.
    private static let points: CGFloat = 64
    private static func path(_ space: Space) -> String? { space.icon.map { "w/\(space.id)/file?key=\(escaped($0))" } }
    static func load(_ spaces: [Space], scale: CGFloat, api: API) async {
        for path in spaces.compactMap(path) { _ = try? await FileCache.image(path, pixels: Int(points * scale), api: api) }
    }
    var body: some View {
        Group {
            if let path = Self.path(space) { RemoteImage(path: path, room: room, points: Self.points) { _ in initials } } else { initials }
        }
        .frame(width: side, height: side).clipShape(AvatarShape(side: side)).accessibilityHidden(true)
    }
    private var initials: some View { Initials(name: space.name, handle: space.slug, script: room.script, side: side) }
}

/// A workspace to choose, framed when it is the open one.
struct SpaceTile: View {
    let space: Space
    let room: Room
    var size: CGFloat = 32
    @Environment(\.theme) private var theme
    var body: some View {
        SpaceIcon(space: space, room: room, side: size - 8).padding(4)
            .overlay { if space.id == room.space.id { AvatarShape(side: size).stroke(theme.accent, lineWidth: 2).padding(1) } }
    }
    /// The same tile as one flat image, since a side bar only takes images.
    func image(theme: Theme, scale: CGFloat) -> Image {
        let renderer = ImageRenderer(content: environment(\.theme, theme).environment(\.displayScale, scale))
        renderer.scale = scale
        return Image(uiImage: (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysOriginal))
    }
}

/// Overlapping faces, for a thread or a huddle.
struct AvatarStack: View {
    let members: [Member]
    let room: Room
    var size: CGFloat = 22
    @Environment(\.theme) private var theme
    var body: some View {
        // Just enough overlap to read as one group, with every letter still visible.
        HStack(spacing: -3) {
            ForEach(members) { member in
                AvatarView(member: member, room: room, size: size, border: theme.surface)
            }
        }
    }
}
