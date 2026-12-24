import Foundation
import Testing
@testable import Core

private let origin = URL(string: "https://speakeasy.stf.lol")!
private let page = "0123456789abcdef"

private func message(_ seq: Int, _ text: String = "hi", quote: Quote? = nil) -> Message {
    Message(seq: seq, clientId: "\(seq)", channel: "c", author: "mina", text: text, at: 0, quote: quote)
}

private extension LiveDocument {
    var blocks: [Block] { parts.flatMap { if case .text(let blocks) = $0 { blocks } else { [Block]() } } }
}

private func script(emoji: [Emoji] = [], preferences: Preferences = Preferences(), trip: String? = nil, polls: Polls? = nil) throws -> SharedScript {
    let file = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../.build/shared-native.js")
    let script = SharedScript(source: try String(contentsOf: file, encoding: .utf8))
    var state = RoomState()
    state.me = "mina"
    state.members = [Member(id: "mina", name: "Mina Park", handle: "mina-park"), Member(id: "leo", name: "Leo West", handle: "leo")]
    state.channels = [Channel(id: "c", name: "general", description: "", dm: nil, last: 0, read: 0, unread: 0, stopped: false)]
    state.emoji = emoji
    state.preferences = preferences
    state.trip = try trip.map { try JSONDecoder().decode(Trip.self, from: Data($0.utf8)) }
    state.polls = polls
    let rates = Rates(base: "USD", rates: ["USD": 1, "EUR": 0.5], at: 0)
    script.configure(.init(origin: origin.absoluteString, slug: "studio", aliases: ["old-studio"], state: state, rates: rates))
    return script
}

@Test("a sync with values newer than the app still decodes")
func newerServer() throws {
    let json = """
    {"type":"change","reset":false,"later":1,"messages":[{"seq":1,"clientId":"a","channel":"c","author":"x","origin":"fax","text":"","at":1,
    "edited":null,"deleted":false,"quote":null,"reactions":{"👍":["x"]},"files":[]}],
    "state":{"me":"x","seq":1,"channels":[],"members":[],"integrations":[],"progress":[],"emoji":[],"artifacts":[],
    "preferences":{"notify":{"level":"whispers","agents":"mine","sound":false},"channelNotify":{"c":{"level":"never"}}},
    "trip":{"seen":0,"lists":[{"id":"l","name":"Stay","kind":"one","items":[{"id":"i","n":1,"key":"k","name":"Loft","state":"maybe",
    "author":"x","at":1,"votes":{"x":"obsessed"},"type":"sauna","details":{"beds":2,"days":["tue"],"heat":"dry"},
    "plans":[{"id":"p","date":"2027-01-03","by":"x","at":1}]}]}]}}}
    """
    guard case .sync(let sync) = try ServerEvent(json: Data(json.utf8)) else { return #expect(Bool(false)) }
    #expect(sync.state.trip?.lists[0].items[0].votes["x"]?.rawValue == "obsessed")
    // The shared rules read what this app only passes on, so it has to come out the way it went in.
    #expect(sync.state.trip?.lists[0].items[0].details == ["beds": .number(2), "days": .choices(["tue"]), "heat": .text("dry")])
    #expect(try ServerEvent(json: Data(#"{"type":"confetti"}"#.utf8)) == nil)
}

@Test("an old edit refreshes quotes of its message without entering the loaded history")
func olderEdits() {
    let quoting = message(9, quote: message(2, "before").excerpt)
    let merged = merge([quoting], [message(2, "after"), message(10)], since: 9)
    #expect(merged.map(\.seq) == [9, 10])
    #expect(merged[0].quote?.text == "after")
}

@Test("only links into this app's own origin open inside it")
func links() throws {
    let link = try #require(RoomLink(URL(string: "https://speakeasy.stf.lol/Studio/dm/atlas/iris?thread=4&m=7")!, origin: origin))
    #expect(link.slug == "studio" && link.channelPath == "dm/atlas/iris" && link.message == 7 && link.thread == 4)
    #expect(RoomLink(URL(string: "https://speakeasy.stf.lol/studio/-/lists/\(page)")!, origin: origin)?.listTarget == page)
    #expect(RoomLink(URL(string: "https://speakeasy.stf.lol/studio/-/itinerary")!, origin: origin)?.isItinerary == true)
    for other in ["https://speakeasy.stf.lol.evil.test/studio/general", "http://speakeasy.stf.lol/studio/general", "https://speakeasy.stf.lol/api/status"] {
        #expect(RoomLink(URL(string: other)!, origin: origin) == nil)
    }
    let renamed = Space(id: "a", name: "Studio", slug: "studio", aliases: ["old-studio", "team"])
    let reclaimed = Space(id: "b", name: "Team", slug: "team")
    #expect([renamed].space(forSlug: "OLD-STUDIO")?.id == "a")
    #expect([renamed, reclaimed].space(forSlug: "team")?.id == "b")
}

@Test("Markdown resolves people, channels, standard emoji and custom emoji, but never inside code")
func markdown() throws {
    let shared = try script(emoji: [Emoji(name: "party", key: "k1"), Emoji(name: "owl", key: "k2")])
    let blocks = shared.document("Hey @leo in #general yay:party: :fire: std::thread::id `@leo :party: :fire:` &amp; @nobody").blocks
    let items = try #require(blocks.first?.inline)
    #expect(items.map(\.kind).filter { $0 != .text } == [.mention, .channel, .emoji])
    #expect(items[1].id == "leo" && items[5].id == "k1")
    #expect(items.map(\.text).joined().contains("🔥"))
    #expect(items.map(\.text).joined().contains("std::thread::id"))
    #expect(items.filter { $0.code == true }.map(\.text) == ["@leo :party: :fire:"])
    #expect(items.map(\.text).joined().hasSuffix(" & @nobody"))
    #expect(shared.line("Reply :party: :rocket: `:rocket:`", plain: false).map(\.text).joined() == "Reply :party: 🚀 `:rocket:`")
    #expect(shared.line("Quote :owl: :rocket: `:rocket:`", plain: true).map(\.text).joined() == "Quote :owl: 🚀 :rocket:")
    #expect(shared.emojiTrigger(in: "hey :fi", at: 7)?.query == "fi")
    #expect(shared.emojiTrigger(in: "We did it :-D", at: 13) == nil)
    #expect(shared.emojiTrigger(in: ":party::ro", at: 10)?.query == "ro")
    #expect(shared.searchEmoji("fire", limit: 3).first?.emoji == "🔥")
    #expect(shared.completedEmoji(in: ":tada:", at: 6)?.emoji == "🎉")
    #expect(shared.completedEmoji(in: ":party:", at: 7) == nil)
    #expect(shared.completedEmoji(in: "    x = :rocket:", at: 16) == nil)
}

@Test("a message can't link to anything but the web, mail and this workspace")
func schemes() throws {
    let script = try script()
    let hrefs = { (text: String) in script.document(text).blocks.flatMap { $0.inline ?? [] }.compactMap(\.href) }
    #expect(hrefs("[a](javascript:alert(1)) [b](file:///etc/hosts) [c](com.stefan.speakeasy://auth) ![d](com.stefan.speakeasy://auth)").isEmpty)
    #expect(hrefs("[a](https://example.com/x) [b](mailto:a@example.com) [c](?page=\(page))").count == 3)
    let own = script.document("https://speakeasy.stf.lol/studio/general?m=5")
    #expect(own.blocks.first?.inline?.first?.seq == 5 && own.links.isEmpty)
    let former = script.document("https://speakeasy.stf.lol/old-studio/general?m=6")
    #expect(former.blocks.first?.inline?.first?.seq == 6 && former.links.isEmpty)
}

@Test("prices, distances and times read in the units the person chose")
func units() throws {
    var preferences = Preferences()
    preferences.currency = "EUR"
    preferences.distance = "km"
    preferences.timeFormat = "12h"
    let items = try script(preferences: preferences).document("**$100**, **10 mi** (16 km) away at 14:30 and **10:30** PM").blocks.first?.inline ?? []
    #expect(items.map(\.text).joined() == "€50, 16.1 km away at 2:30 PM and 10:30 PM")
}

@Test("every kind of block reaches the app as something it can draw, and an item that is gone stays readable")
func blocks() throws {
    let trip = """
    {"seen":0,"lists":[{"id":"\(page)","name":"Food","kind":"one","items":[{"id":"\(page)","n":1,"key":"k","name":"Market","state":"idea","author":"mina","at":1,
    "votes":{"leo":"want"},"type":"food","lat":35.6,"lng":139.7,"price":100,"currency":"USD","rating":4.2,"photo":"file:p1","photos":["file:p2"],
    "open":{"mon":"5:00–14:00"},"priceFor":{"from":"2027-01-03","to":"2027-01-05","guests":2},"quotes":[{"text":"Go early"}],"suggested":true,
    "plans":[{"id":"p","date":"2027-01-05","time":"09:00","by":"mina","at":1}]}]}]}
    """
    let row = "- [Market](?item=\(page)) — go hungry\n- 9:30 [Gone](?item=0000000000000000)\n:::\n"
    let text = ["strip", "rows", "map route", "compare", "days"].map { ":::items \($0)\n" + row }.joined() + """
    ![A](file:p1)

    :::poll several id=poll1
    Where?
    - Here
    - There
    :::
    :::chart line
    | Day | Rain |
    | --- | ---: |
    | Mon | 3 |
    | Tue |  |
    :::
    :::chart bar show=price
    - [Market](?item=\(page))
    :::
    :::html key=abc title="Tide" height=300
    :::

    > [!WARNING]- Cash only
    > Bring coins.

    | Places | Total |
    | --- | --- |
    | 12 | $100 |
    """
    let shared = try script(trip: trip, polls: ["poll1": ["Here": ["mina"]]])
    let document = shared.document(text)
    #expect(document.isLive && document.whole == nil)
    let items = document.parts.compactMap { if case .items(let items) = $0 { items } else { nil } }
    #expect(items.map(\.kind) == [.strip, .rows, .map, .compare, .days])
    #expect(items.allSatisfy { $0.rows.count == 2 && $0.rows[0].item == page && $0.rows[0].point != nil && $0.rows[1].gone })
    #expect(document.parts.contains { if case .poll(let poll) = $0 { poll.voters == 1 && poll.choices[0].mine } else { false } })
    #expect(document.parts.filter { if case .chart = $0 { true } else { false } }.count == 2)
    #expect(document.blocks.map(\.kind) == [.callout, .numbers])
    #expect(shared.document(":::html key=abc\n:::").whole == "abc")
    #expect(shared.arrange(text, part: 0, search: "MARK", mine: true, order: "price").flatMap(\.rows) == [items[0].rows[0].id])
    let item = try #require(shared.item(page))
    #expect(item.photos == ["file:p1", "file:p2"] && item.plans.flatMap(\.warnings) == ["Closed on Tue"] && item.week.count == 7)
    #expect(shared.order(of: page)?.suggested == [page])

    var twelve = Preferences()
    twelve.timeFormat = "12h"
    let twelveItinerary = try #require(try script(preferences: twelve, trip: trip).itinerary())
    let stop = try #require(twelveItinerary.days.first?.rows.first?.shown)
    #expect(stop.at == "9:00 AM" && stop.zone == nil)
}
