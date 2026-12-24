import Core
import Feedback
import SwiftUI

/// One card at a time says everything. The next one closes it.
@Observable private final class OpenCard {
    static let shared = OpenCard()
    var id: UUID?
}

/// A place as a tall photo with everything on it. At rest it says what people choose by: its name, its price or time, its rating,
/// what it is, who voted and, where there is room, why it is here. Until this person has voted, it asks them to. The first tap, or pointing at it, brings the rest into the same
/// frame, on a shade no taller than the words. The next tap opens the whole place. It fills the size it is given.
struct ItemCard: View {
    let row: LiveDocument.Row
    let room: Room
    /// The number of its pin, in the pin's color.
    var pin: (number: Int, color: Color, ink: Color)?
    /// One word about it, such as that it is new.
    var tag: String?
    /// On a list that keeps track of what is done.
    var isTracked = false
    /// On its list, a suggestion waits for a yes or no.
    var isListed = false
    /// How far it is from the person looking.
    var away: String?
    @State private var me = UUID()
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    private var item: ListItem? { row.item.flatMap { room.items[$0] } }
    private var tracksDone: Bool { isTracked || item?.type == "task" }
    private var isOpen: Bool { OpenCard.shared.id == me }

    var body: some View {
        let item = item, isDone = tracksDone && item?.done == true
        GeometryReader { area in
            // On a photo every theme is dark.
            content(item, area.size, isDone).environment(\.theme, theme.onPhoto)
        }
        .clipped()
        .contextMenu { if let item { ItemActions(row: row, item: item, room: room) } }
        // Only a pointer hovers, so a finger never opens it by passing over.
        .onContinuousHover { phase in
            if case .active = phase { if !isOpen { show(true) } } else { show(false) }
        }
        .onDisappear { if isOpen { OpenCard.shared.id = nil } }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .sensoryFeedback(.selection, trigger: isOpen) { $1 }
        .feedback("ItemCard", data: (name: row.name, state: item?.state.rawValue, votes: item?.votes, isOpen: isOpen))
    }
    /// The shared `needsVote`, on the item as it is right now.
    private func asks(_ item: ListItem) -> Bool { item.type != "task" && item.state != .pick && item.votes[room.user] == nil && !(isTracked && item.done == true) }
    private func show(_ next: Bool) {
        guard next != isOpen else { return }
        withAnimation(Motion.settle) { OpenCard.shared.id = next ? me : nil }
    }
    private func tap() {
        guard isOpen || row.item == nil else { return show(true) }
        if let url = row.item.map({ AppLink.item($0).url }) ?? AppLink.address(row.href) { openURL(url) }
    }

    private func content(_ item: ListItem?, _ size: CGSize, _ isDone: Bool) -> some View {
        let photo = row.photos?.first, look = theme.onPhoto
        return Button(action: tap) {
            Ground(row: row, room: room, photo: photo, points: max(size.width, size.height), isOpen: isOpen, clearsCorner: tracksDone)
                .frame(width: size.width, height: size.height).opacity(isDone && !isOpen ? 0.55 : 1).contentShape(.rect)
        }
        .buttonStyle(.pressable).disabled(row.item == nil && row.href == nil).accessibilityLabel(row.name).accessibilityHint(isOpen ? "Opens the place" : "Shows more")
        .overlay(alignment: .bottom) { says(item, size, hasPhoto: photo != nil).opacity(isDone && !isOpen ? 0.7 : 1) }
        .overlay(alignment: .bottom) { if !isOpen, item.map(asks) != true { WantedLine(mean: item?.wanted).transition(.opacity) } }
        .overlay(alignment: .topLeading) {
            Group {
                if let pin { Corner(color: pin.color, ink: pin.ink) { Text("\(pin.number)").monospacedDigit() } } else {
                    if item?.state == .pick, !tracksDone { Corner(color: look.accent, ink: look.accentInk) { Image(systemName: "checkmark") }.accessibilityLabel("Picked").transition(.opacity) }
                    // Where a box says what is done, picked is a word, so one check never means two things.
                    else if item?.state == .pick { Corner(color: look.accent, ink: look.accentInk) { Text("Picked") }.transition(.opacity) }
                    else if let word = item?.state == .backup ? "Backup" : tag { Corner(color: .black.opacity(0.62), ink: .white) { Text(word) }.transition(.opacity) }
                }
            }
        }
        // Who voted stands where the buttons come.
        .overlay(alignment: .topTrailing) {
            HStack(alignment: .top, spacing: 0) {
                if let item, item.type != "task" {
                    if isOpen { CardActions(row: row, item: item, room: room, isListed: isListed).transition(.opacity.combined(with: .offset(y: -4))) } else if !asks(item) {
                        let voters = item.votes.filter { $0.value != "no" }.keys.sorted().prefix(4)
                        AvatarStack(members: voters.map(room.member), room: room, size: 20).padding(.top, photo == nil && row.mark != nil ? 64 : 9).padding(.trailing, tracksDone ? 0 : 9).allowsHitTesting(false).transition(.opacity)
                    }
                }
                if tracksDone, let item { DoneBox(item: item, room: room) }
            }
        }
        .frame(width: size.width, height: size.height)
        .animation(Motion.quick, value: item?.state)
    }

    /// Everything it says. The words give way before the votes do.
    private func says(_ item: ListItem?, _ size: CGSize, hasPhoto: Bool) -> some View {
        let look = theme.onPhoto, isSmall = size.width <= 235, isLarge = size.width >= 430, isLong = row.name.count > 40
        let detail: Font = isSmall ? .footnote : .subheadline
        return VStack(alignment: .leading, spacing: isSmall ? 2 : 3) {
            Group {
                Text(row.name).font(isLarge ? (isLong ? .headline : .title2.weight(.semibold)) : isSmall ? (isLong ? .footnote.weight(.semibold) : .subheadline.weight(.semibold)) : isLong ? .subheadline.weight(.semibold) : .headline)
                    .strikethrough(row.gone).lineLimit(3).lineSpacing(-1).fixedSize(horizontal: false, vertical: true)
                if let key { key.font(isLarge ? .subheadline.weight(.semibold) : .footnote.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8) }
                ForEach(row.warnings, id: \.self) { Text($0).font(detail).foregroundStyle(look.warn).lineLimit(2) }
                if let facts = Text.facts((row.card?.facts ?? []) + (away.map { [.init("\($0) away")] } ?? [])) {
                    facts.font(detail.weight(.medium)).lineLimit(isOpen ? 2 : 1).fixedSize(horizontal: false, vertical: true)
                }
                if isOpen || size.height >= 290 && size.width >= 200 { more(isSmall).transition(.opacity) }
            }
            .allowsHitTesting(false)
            if let item, item.type != "task", isOpen || asks(item) {
                // The vote stays in view with what everyone else said.
                ItemVote(item: item, room: room).simultaneousGesture(TapGesture().onEnded { show(true) }).frame(height: 47).padding(.top, isSmall ? 3 : 6).transition(.opacity)
            }
        }
        .multilineTextAlignment(.leading).foregroundStyle(look.ink).shadow(color: .black.opacity(0.4), radius: 1, y: 1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, isSmall ? 11 : 14).padding(.bottom, item?.type != "task" && (isOpen || item.map(asks) == true) ? 2 : 12).padding(.top, isOpen ? 42 : 52)
        // As tall as the words on it, so a long name on a bright sky still reads.
        .background { if hasPhoto { LinearGradient(stops: [.init(color: .black.opacity(isOpen ? 0.9 : 0.84), location: 0), .init(color: .black.opacity(isOpen ? 0.7 : 0.58), location: isOpen ? 0.7 : 0.5), .init(color: .clear, location: 1)], startPoint: .bottom, endPoint: .top).allowsHitTesting(false) } }
        .frame(maxHeight: size.height, alignment: .bottom)
    }
    /// Its price or time and its rating.
    private var key: Text? {
        let look = theme.onPhoto
        var parts: [Text] = []
        if let first = row.card?.first { parts.append(Text(first)) }
        if let moved = row.moved { parts.append(Text(moved.text).foregroundStyle(moved.up ? look.warn : look.accent)) }
        if let rating = row.card?.rating { parts.append(Text("\(Text("★").foregroundStyle(Color(hex: "#ffc857"))) \(rating)\(Text(row.card?.reviews.map { " (\($0))" } ?? "").fontWeight(.regular).foregroundStyle(look.dim))")) }
        guard let first = parts.first else { return nil }
        return parts.dropFirst().reduce(first) { Text("\($0)   \($1)") }
    }
    @ViewBuilder private func more(_ isSmall: Bool) -> some View {
        let look = theme.onPhoto, font: Font = isSmall ? .footnote : .subheadline
        if let plan = row.card?.plan { Text(plan.text + (plan.confirmed ? ", confirmed" : "")).font(font).foregroundStyle(plan.confirmed ? look.accent : look.dim).lineLimit(1) }
        if !row.note.isEmpty || row.summary != nil {
            // As much of the reason as there is room for.
            ViewThatFits(in: .vertical) {
                ForEach(isOpen ? [4, 3, 2, 1] : [2, 1], id: \.self) { why(isSmall).lineLimit($0) }
                Color.clear.frame(height: 0)
            }
            .layoutPriority(-1)
        }
    }
    private func why(_ isSmall: Bool) -> some View {
        Group { if row.note.isEmpty { Text(row.summary ?? "").font(isSmall ? .footnote : .subheadline) } else { InlineText(items: row.note, room: room, font: isSmall ? .footnote : .subheadline) } }.foregroundStyle(theme.onPhoto.dim)
    }

    /// Its photo, or what stands in for one.
    private struct Ground: View {
        let row: LiveDocument.Row
        let room: Room
        let photo: String?
        let points: CGFloat
        let isOpen: Bool
        let clearsCorner: Bool
        @Environment(\.theme) private var theme
        var body: some View {
            Color.clear
                .background { if let photo { RemoteImage(path: room.photoPath(photo), room: room, points: points) { failed in plain.opacity(failed ? 1 : 0) }.scaledToFill().scaleEffect(isOpen ? 1.035 : 1) } else { plain } }
                .overlay {
                    // The buttons at the top need a little ground too.
                    LinearGradient(stops: [.init(color: .black.opacity(photo == nil ? 0.3 : 0.62), location: 0), .init(color: .black.opacity(photo == nil ? 0.3 : 0.12), location: 0.34)], startPoint: .top, endPoint: .bottom)
                        .opacity(isOpen ? 1 : 0)
                }
                .clipped()
        }
        private var plain: some View {
            Color(hex: "#221a23").mix(with: theme.accent, by: 0.07)
                .overlay(alignment: .topTrailing) {
                    if let mark = row.mark {
                        VStack(alignment: .trailing, spacing: 1) {
                            if let small = mark.small { Text(small).font(.footnote.weight(.semibold)).foregroundStyle(theme.accent) }
                            Text(mark.big).font(.largeTitle.weight(.semibold)).monospacedDigit().foregroundStyle(theme.ink).lineLimit(1).minimumScaleFactor(0.6)
                        }
                        .padding(.top, 10).padding(.trailing, clearsCorner ? 46 : 12).opacity(isOpen ? 0 : 1)
                    } else { Image(systemName: row.symbol ?? "mappin.and.ellipse").font(.system(size: 104, weight: .light)).foregroundStyle(theme.ink.opacity(0.09)).offset(x: 14, y: -4) }
                }
        }
    }
    /// A square in the corner: its pin, that it is picked, or one word.
    private struct Corner<Label: View>: View {
        let color: Color
        let ink: Color
        @ViewBuilder let label: Label
        var body: some View {
            label.font(.footnote.weight(.bold)).foregroundStyle(ink).padding(.horizontal, 7).frame(minWidth: 28, minHeight: 28).background(color, ignoresSafeAreaEdges: []).allowsHitTesting(false)
        }
    }
    private struct DoneBox: View {
        let item: ListItem
        let room: Room
        @Environment(\.theme) private var theme
        var body: some View {
            let isDone = item.done == true
            Button { withAnimation(Motion.quick) { room.setDone(item, !isDone) } } label: {
                Rectangle().fill(isDone ? theme.accent : .black.opacity(0.55)).strokeBorder(isDone ? theme.accent : .white, lineWidth: 2).frame(width: 21, height: 21)
                    .overlay { if isDone { Image(systemName: "checkmark").font(.caption.weight(.heavy)).foregroundStyle(theme.accentInk) } }
                    .shadow(color: .black.opacity(0.5), radius: 2).frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.pressable).accessibilityLabel(isDone ? "Mark \(item.name) not done" : "Mark \(item.name) done").sensoryFeedback(.success, trigger: isDone) { $1 }
        }
    }
}

/// What people do with a place without opening it, in one row on its picture.
private struct CardActions: View {
    let row: LiveDocument.Row
    let item: ListItem
    let room: Room
    let isListed: Bool
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    var body: some View {
        let isPicked = item.state == .pick, isOnList = room.trip?.item(item.id)?.list != nil
        HStack(spacing: 0) {
            if item.suggested == true, isListed {
                Button("Keep") { withAnimation(Motion.settle) { room.keep(item) } }.foregroundStyle(theme.accent).padding(.leading, 11).padding(.trailing, 9).frame(minHeight: 42)
                Button("Dismiss") { room.dismiss(item) }.padding(.horizontal, 9).frame(minHeight: 42)
            } else {
                if isOnList, item.suggested != true {
                    Button { room.setState(item, isPicked ? .idea : .pick) } label: { Image(systemName: "checkmark").foregroundStyle(isPicked ? theme.accentInk : .white).modifier(Square()).background(isPicked ? theme.accent : .clear, ignoresSafeAreaEdges: []) }
                        .accessibilityLabel(isPicked ? "Picked" : "Pick").sensoryFeedback(.success, trigger: isPicked) { $1 }
                }
                Button { openURL(AppLink.plan(item.id).url) } label: {
                    Image(systemName: "calendar.badge.plus").modifier(Square())
                }
                .accessibilityLabel("Plan")
            }
            if let map = row.map.flatMap(URL.init) { Button { openURL(map) } label: { Image(systemName: "map").modifier(Square()) }.accessibilityLabel("Open in Maps") }
        }
        .font(.footnote.weight(.semibold)).foregroundStyle(.white).lineLimit(1).fixedSize().buttonStyle(.pressable)
        .feedback("CardActions", data: item.name)
    }
    private struct Square: ViewModifier {
        func body(content: Content) -> some View { content.font(.subheadline.weight(.semibold)).frame(width: 42, height: 42).contentShape(.rect) }
    }
}

/// How much the group wants a place, as a line along the bottom of its picture. Nothing shows until someone voted.
struct WantedLine: View {
    let mean: Double?
    @Environment(\.theme) private var theme
    var body: some View {
        if let mean {
            theme.onPhoto.accent.scaleEffect(x: mean, anchor: .leading).background(.white.opacity(0.26)).frame(height: 3).allowsHitTesting(false).animation(Motion.settle, value: mean)
        }
    }
}

extension LiveDocument.Row.Fact {
    var symbol: String? { icon.flatMap { ["bed": "bed.double.fill", "bath": "shower.fill", "person": "person.fill", "clock": "clock"][$0] } }
}
extension Text {
    /// One fact, which stays in one piece where it can.
    init(fact: LiveDocument.Row.Fact) {
        let words = fact.text.count < 22 ? fact.text.replacing(" ", with: "\u{a0}") : fact.text
        self = if let symbol = fact.symbol { Text("\(Image(systemName: symbol))\u{a0}\(words)") } else { Text(words) }
    }
    /// Facts in one line. Icons need no dot between them.
    static func facts(_ facts: [LiveDocument.Row.Fact]) -> Text? {
        guard let first = facts.first else { return nil }
        return zip(facts, facts.dropFirst()).reduce(Text(fact: first)) { line, pair in
            pair.0.icon != nil || pair.1.icon != nil ? Text("\(line)   \(Text(fact: pair.1))") : Text("\(line)\u{a0}· \(Text(fact: pair.1))")
        }
    }
}
