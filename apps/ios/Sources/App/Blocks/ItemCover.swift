import Core
import Feedback
import SwiftUI

/// An item's picture with what people look for first written on it: its name, rating and price. Without a picture the same
/// words stand on a plain ground, beside its day, how long it takes, or the drawing of its type.
struct ItemCover: View {
    /// What the picture says, so the words beside it don't repeat it. A small one only carries the rating.
    enum Words { case all, name, rating, none }
    let row: LiveDocument.Row
    let room: Room
    var words = Words.all
    /// The longest side it is drawn at.
    var points: CGFloat = 320
    /// The number of its pin, in the pin's color.
    var pin: (number: Int, color: Color, ink: Color)?
    /// How far the words are from the leading edge, to line up with those below.
    var inset: CGFloat = 14
    /// Whether a swipe goes through its pictures. Not in a strip, which has the swipe to itself.
    var pages = false
    /// Whether it says that it was picked, which goes without saying for something planned.
    var showsPick = true
    @State private var at: Int? = 0
    @State private var isHovered = false
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    private var item: ListItem? { row.item.flatMap { room.items[$0] } }
    private var photos: [String] { row.photos ?? [] }
    private var isNamed: Bool { words == .all || words == .name }

    var body: some View {
        let isPicked = item?.state == .pick && pin == nil && showsPick
        pictures
            .overlay(alignment: .topLeading) {
                if let pin { tag(Text("\(pin.number)").monospacedDigit(), pin.color, pin.ink) } else if isPicked { tag(Text("\(Image(systemName: "checkmark")) Picked"), theme.accent, theme.accentInk).transition(.opacity) }
            }
            .overlay(alignment: .bottom) {
                if isNamed || words == .rating && row.lead?.rating != nil {
                    Over(name: isNamed ? row.name : nil, rating: row.lead?.rating, reviews: isNamed ? row.lead?.reviews : nil, price: words == .all ? row.lead?.price : nil,
                         isPlain: photos.isEmpty, size: isNamed ? .regular : .small, inset: isNamed ? inset : 9)
                }
            }
            .overlay(alignment: .topTrailing) {
                if pages, photos.count > 1 { Text("\((at ?? 0) + 1)/\(photos.count)").font(.footnote.weight(.semibold)).monospacedDigit().foregroundStyle(.white).padding(.horizontal, 9).padding(.vertical, 5).background(.black.opacity(0.45), ignoresSafeAreaEdges: []).allowsHitTesting(false) }
            }
            .overlay(alignment: .topTrailing) { if isHovered, isNamed || words == .rating, let item { HoverActions(row: row, item: item, room: room).transition(.opacity) } }
            .animation(Motion.quick, value: isPicked)
            .contentShape(.rect)
            .contextMenu { if let item { ItemActions(row: row, item: item, room: room) } }
            // Only a pointer hovers, so a finger never sees these flash by.
            .onContinuousHover { phase in
                let next = if case .active = phase { true } else { false }
                if next != isHovered { withAnimation(Motion.quick) { isHovered = next } }
            }
            .feedback("ItemCover", data: (name: row.name, photos: photos.count))
    }

    @ViewBuilder private var pictures: some View {
        if pages, photos.count > 1 {
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    ForEach(photos.indices, id: \.self) { index in opener { Picture(photo: photos[index], symbol: "photo", room: room, points: points) }.containerRelativeFrame([.horizontal, .vertical]).id(index) }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging).scrollPosition(id: $at).scrollIndicators(.hidden)
        } else {
            opener { if let photo = photos.first { Picture(photo: photo, symbol: row.symbol ?? "mappin.and.ellipse", room: room, points: points) } else { ground } }
        }
    }
    private func opener(@ViewBuilder _ label: () -> some View) -> some View {
        Button { if let url = row.item.map({ AppLink.item($0).url }) ?? AppLink.address(row.href) { openURL(url) } } label: { label().contentShape(.rect) }
            .buttonStyle(.pressable).disabled(row.item == nil && row.href == nil).accessibilityLabel(row.name)
    }
    /// Where a picture is missing, one fact stands large in its place.
    private var ground: some View {
        theme.soft.overlay(alignment: isNamed ? .topLeading : .center) {
            Group {
                if let mark = row.mark {
                    VStack(alignment: isNamed ? .leading : .center, spacing: 1) {
                        if let small = mark.small { Text(small).font(.footnote.weight(.semibold)).foregroundStyle(theme.accent) }
                        Text(mark.big).font(.system(isNamed ? .largeTitle : .title2, weight: .semibold)).monospacedDigit().foregroundStyle(theme.ink).lineLimit(1).minimumScaleFactor(0.6)
                    }
                } else { Image(systemName: row.symbol ?? "mappin.and.ellipse").font(isNamed ? .title : .title3).foregroundStyle(theme.muted) }
            }
            .padding(.top, isNamed ? (item?.state == .pick ? 34 : 14) : pin == nil ? 0 : 16).padding(.horizontal, isNamed ? inset : 6)
        }
    }
    private func tag(_ text: Text, _ color: Color, _ ink: Color) -> some View {
        text.font(.footnote.weight(.semibold)).foregroundStyle(ink).padding(.horizontal, 8).frame(minWidth: 26, minHeight: 25).background(color).allowsHitTesting(false)
    }
}

/// The words written on a picture. They sit on a dark fade, so any picture will do.
struct Over: View {
    enum Size { case small, regular, large }
    var name: String?
    var rating: String?
    var reviews: String?
    var price: String?
    /// There is no picture behind it.
    var isPlain = false
    var size = Size.regular
    var inset: CGFloat = 14
    @Environment(\.theme) private var theme

    var body: some View {
        let isLong = (name?.count ?? 0) > 44
        VStack(alignment: .leading, spacing: size == .large ? 5 : 3) {
            if let name {
                Text(name).font(size == .large ? theme.title(isLong ? 21 : 27) : isLong ? .subheadline.weight(.semibold) : .headline).lineLimit(size == .large ? 4 : 3).multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if rating != nil || price != nil {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    if let rating {
                        Text("\(Text("★").foregroundStyle(isPlain ? theme.accent : Color(hex: "#FFC857"))) \(rating)\(Text(reviews.map { " (\($0))" } ?? "").fontWeight(.regular).foregroundStyle(isPlain ? theme.dim : .white.opacity(0.84)))")
                    }
                    Spacer(minLength: 0)
                    if let price { Text(price).fontWeight(.bold) }
                }
                .font(size == .small ? .footnote.weight(.semibold) : size == .large ? .body.weight(.medium) : .subheadline.weight(.medium)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
            }
        }
        .foregroundStyle(isPlain ? theme.ink : .white)
        .shadow(color: .black.opacity(isPlain ? 0 : 0.5), radius: 1, y: 1)
        .padding(.top, isPlain ? 0 : size == .small ? 24 : size == .large ? 76 : 42).padding(.bottom, size == .small ? 7 : size == .large ? 16 : 11)
        .padding(.leading, inset).padding(.trailing, min(inset, 14))
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { if !isPlain { LinearGradient(stops: [.init(color: .black.opacity(0.82), location: 0), .init(color: .black.opacity(0.52), location: 0.5), .init(color: .clear, location: 1)], startPoint: .bottom, endPoint: .top) } }
        .allowsHitTesting(false)
    }
}

/// What people do with a place without opening it.
struct ItemActions: View {
    let row: LiveDocument.Row
    let item: ListItem
    let room: Room
    @Environment(\.openURL) private var openURL
    var body: some View {
        let isPicked = item.state == .pick
        if item.suggested == true {
            Button("Keep", systemImage: "plus") { room.keep(item) }
            Button("Dismiss", systemImage: "xmark") { room.dismiss(item) }
        } else if item.type != "task" {
            Button(isPicked ? "Picked" : "Pick", systemImage: isPicked ? "checkmark.circle.fill" : "checkmark") { withAnimation(Motion.quick) { room.setState(item, isPicked ? .idea : .pick) } }
        }
        Button("Plan", systemImage: "calendar.badge.plus") { openURL(AppLink.plan(item.id).url) }
        if let map = row.map.flatMap(URL.init) { Button("Open in Maps", systemImage: "map") { openURL(map) } }
        if let link = row.link, let url = URL(string: link.href) { Button(link.name == "Website" ? "Open its page" : "Open in \(link.name)", systemImage: "arrow.up.right") { openURL(url) } }
    }
}
/// The same, at hand under a pointer.
private struct HoverActions: View {
    let row: LiveDocument.Row
    let item: ListItem
    let room: Room
    private var essential: LiveDocument.Row {
        var row = row
        (row.map, row.link) = (nil, nil)
        return row
    }
    var body: some View {
        // As many as fit, the ones to decide with first.
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) { ItemActions(row: row, item: item, room: room) }
            HStack(spacing: 0) { ItemActions(row: essential, item: item, room: room) }
            Color.clear.frame(width: 0, height: 0)
        }
        .labelStyle(.iconOnly).buttonStyle(HoverStyle())
    }
    private struct HoverStyle: ButtonStyle {
        @Environment(\.theme) private var theme
        func makeBody(configuration: Configuration) -> some View { Mark(configuration: configuration, theme: theme) }
        private struct Mark: View {
            let configuration: ButtonStyleConfiguration
            let theme: Theme
            @State private var isOver = false
            var body: some View {
                configuration.label.font(.subheadline.weight(.semibold)).foregroundStyle(isOver ? theme.accentInk : .white).frame(width: 38, height: 36)
                    .background(isOver ? theme.accent : .black.opacity(0.62), ignoresSafeAreaEdges: []).opacity(configuration.isPressed ? 0.7 : 1).contentShape(.rect).onHover { isOver = $0 }
            }
        }
    }
}

/// A picture of an item or a page, cropped to fill, or a drawing where there is none.
struct Picture: View {
    let photo: String?
    let symbol: String
    let room: Room
    var points: CGFloat = 320
    @Environment(\.theme) private var theme
    var body: some View {
        Color.clear
            .overlay {
                if let photo { RemoteImage(path: room.photoPath(photo), room: room, points: points) { failed in drawing.opacity(failed ? 1 : 0).background(theme.soft, ignoresSafeAreaEdges: []) }.scaledToFill() } else { drawing }
            }
            .background(theme.soft, ignoresSafeAreaEdges: [])
            .clipped()
    }
    private var drawing: some View {
        Image(systemName: symbol).font(.title2).foregroundStyle(theme.muted).frame(maxWidth: .infinity, maxHeight: .infinity).accessibilityHidden(true)
    }
}
