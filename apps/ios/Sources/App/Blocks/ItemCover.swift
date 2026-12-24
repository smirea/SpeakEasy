import Core
import Feedback
import SwiftUI

/// An item's picture with its rating or its name on it. Without a picture, its day, how long it takes or the drawing of its type
/// stands there.
struct ItemCover: View {
    enum Words { case name, rating }
    let row: LiveDocument.Row
    let room: Room
    var words = Words.rating
    /// The longest side it is drawn at.
    var points: CGFloat = 260
    /// How far the words are from the leading edge, to line up with those below.
    var inset: CGFloat = 9
    /// Whether it says what the group made of it, which goes without saying for something planned.
    var showsGroup = true
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        let item = row.item.flatMap { room.items[$0] }, isNamed = words == .name, isPlain = row.photos?.isEmpty != false
        let isPicked = showsGroup && item?.state == .pick
        Button { if let url = row.item.map({ AppLink.item($0).url }) ?? AppLink.address(row.href) { openURL(url) } } label: {
            Group { if let photo = row.photos?.first { Picture(photo: photo, symbol: row.symbol ?? "mappin.and.ellipse", room: room, points: points) } else { ground(isNamed) } }.contentShape(.rect)
        }
        .buttonStyle(.pressable).disabled(row.item == nil && row.href == nil).accessibilityLabel(row.name)
        .overlay(alignment: .topLeading) {
            if isPicked { Image(systemName: "checkmark").font(.caption.weight(.heavy)).foregroundStyle(theme.accentInk).frame(width: 24, height: 24).background(theme.accent, ignoresSafeAreaEdges: []).allowsHitTesting(false).accessibilityLabel("Picked").transition(.opacity) }
        }
        .overlay(alignment: .bottom) {
            if isNamed || row.lead?.rating != nil {
                Over(name: isNamed ? row.name : nil, rating: row.lead?.rating, reviews: row.lead?.reviews, isPlain: isPlain, size: isNamed ? .regular : .small, inset: inset)
            }
        }
        .overlay(alignment: .bottom) { if showsGroup { WantedLine(mean: item?.wanted) } }
        .animation(Motion.quick, value: isPicked)
        .contextMenu { if let item { ItemActions(row: row, item: item, room: room) } }
        .feedback("ItemCover", data: (name: row.name, photos: row.photos?.count ?? 0))
    }
    /// Where a picture is missing, one fact stands large in its place.
    private func ground(_ isNamed: Bool) -> some View {
        theme.soft.overlay(alignment: isNamed ? .topLeading : .center) {
            Group {
                if let mark = row.mark {
                    VStack(alignment: isNamed ? .leading : .center, spacing: 1) {
                        if let small = mark.small { Text(small).font(.footnote.weight(.semibold)).foregroundStyle(theme.accent) }
                        Text(mark.big).font(.system(isNamed ? .largeTitle : .title2, weight: .semibold)).monospacedDigit().foregroundStyle(theme.ink).lineLimit(1).minimumScaleFactor(0.6)
                    }
                } else { Image(systemName: row.symbol ?? "mappin.and.ellipse").font(isNamed ? .title : .title3).foregroundStyle(theme.muted) }
            }
            .padding(.top, isNamed ? 14 : 0).padding(.horizontal, isNamed ? inset : 6)
        }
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

/// What people do with a place without opening it, in the menu of whatever shows it.
struct ItemActions: View {
    let row: LiveDocument.Row
    let item: ListItem
    let room: Room
    @Environment(\.openURL) private var openURL
    var body: some View {
        let isPicked = item.state == .pick, isOnList = room.trip?.item(item.id)?.list != nil
        if item.trashed == true {
            Button("Restore", systemImage: "arrow.uturn.backward") { withAnimation(Motion.settle) { room.setTrashed(item, false) } }
            if isOnList { Button("Delete", systemImage: "trash", role: .destructive) { room.removeWithUndo(["op": "remove-item", "item": .string(item.id)], text: "Deleted \(item.name)") } }
        } else {
            if item.suggested == true {
                Button("Accept", systemImage: "checkmark") { room.keep(item) }
                Button("Turn down", systemImage: "xmark") { room.dismiss(item) }
            } else if item.type != "task", isOnList {
                Button(isPicked ? "Picked" : "Pick", systemImage: isPicked ? "checkmark.circle.fill" : "checkmark") { withAnimation(Motion.quick) { room.setState(item, isPicked ? .idea : .pick) } }
            }
            Button("Plan", systemImage: "calendar.badge.plus") { openURL(AppLink.plan(item.id).url) }
            if let map = row.map.flatMap(URL.init) { Button("Open in Maps", systemImage: "map") { openURL(map) } }
            if let link = row.link, let url = URL(string: link.href) { Button(link.name == "Website" ? "Open its page" : "Open in \(link.name)", systemImage: "arrow.up.right") { openURL(url) } }
            if isOnList, item.suggested != true {
                Divider()
                Button("Move to dumpster", systemImage: "trash", role: .destructive) { withAnimation(Motion.settle) { room.setTrashed(item, true) } }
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
