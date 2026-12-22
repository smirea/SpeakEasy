import Core
import SwiftUI

extension Room {
    func filePath(_ key: String) -> String { path("file?key=\(escaped(key))") }
    func previewImagePath(_ url: String) -> String { path("preview-image?url=\(escaped(url))") }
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

    var body: some View {
        let pixels = Int(points * scale)
        let shown = image ?? FileCache.ready(path, pixels: pixels)
        Group {
            if let shown { Image(uiImage: shown).resizable() } else { placeholder(hasFailed) }
        }
        .task(id: path) {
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
    var presence: Bool?
    @Environment(\.theme) private var theme
    @ScaledMetric(relativeTo: .body) private var unit = 1

    private static var tints: [String: (Color, Color)] = [:]
    private var tint: (Color, Color) {
        if let known = Self.tints[member.handle] { return known }
        let colors = room.script.avatarColors(handle: member.handle)
        let tint = colors.count == 2 ? (Color(hex: colors[0]), Color(hex: colors[1])) : (theme.soft, theme.ink)
        Self.tints[member.handle] = tint
        return tint
    }

    var body: some View {
        let side = size * min(unit, 1.5)
        let shape = AvatarShape(side: side)
        Group {
            if let key = member.avatar {
                RemoteImage(path: room.filePath(key), room: room, points: max(side, 64)) { _ in initials(side) }
            } else { initials(side) }
        }
        .frame(width: side, height: side)
        .clipShape(shape)
        .overlay(alignment: .bottomTrailing) {
            if let presence {
                Circle().fill(presence ? Color(hex: "#4fd18b") : theme.edge)
                    .stroke(theme.surface, lineWidth: 2)
                    .frame(width: side * 0.3, height: side * 0.3)
                    .offset(x: side * 0.08, y: side * 0.08)
                    .animation(Motion.settle, value: presence)
            }
        }
        .accessibilityHidden(true)
    }
    private func initials(_ side: CGFloat) -> some View {
        Text(member.initials)
            .font(.system(size: side * 0.38, weight: .semibold))
            .foregroundStyle(tint.1)
            .frame(width: side, height: side)
            .background(tint.0)
    }
}

/// The same picture as one flat image, since a side bar only takes images.
struct AvatarImage: View {
    let member: Member
    let room: Room
    var size: CGFloat = 32
    @State private var image: UIImage?
    @Environment(\.displayScale) private var scale
    @Environment(\.theme) private var theme
    var body: some View {
        Image(uiImage: image ?? drawn())
            .task(id: "\(member.avatar ?? "") \(member.name) \(theme.id)") {
                if let key = member.avatar { _ = try? await FileCache.image(room.filePath(key), pixels: Int(max(size, 64) * scale), api: room.api) }
                image = drawn()
            }
    }
    private func drawn() -> UIImage {
        let renderer = ImageRenderer(content: AvatarView(member: member, room: room, size: size).environment(\.theme, theme).environment(\.displayScale, scale))
        renderer.scale = scale
        return (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysOriginal)
    }
}

/// Overlapping faces, for a thread or a huddle.
struct AvatarStack: View {
    let members: [Member]
    let room: Room
    var size: CGFloat = 22
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: -size * 0.28) {
            ForEach(members) { member in
                AvatarView(member: member, room: room, size: size)
                    .overlay(AvatarShape(side: size).stroke(theme.surface, lineWidth: 2))
            }
        }
    }
}
