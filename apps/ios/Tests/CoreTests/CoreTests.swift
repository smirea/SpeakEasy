import Foundation
import Testing
@testable import Core

private let origin = URL(string: "https://speakeasy.stf.lol")!
private let page = "0123456789abcdef"

private func message(_ seq: Int, _ text: String = "hi", quote: Quote? = nil) -> Message {
    Message(seq: seq, clientId: "\(seq)", channel: "c", author: "mina", text: text, at: 0, quote: quote)
}

private func script(emoji: [Emoji] = [], preferences: Preferences = Preferences()) throws -> SharedScript {
    let file = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../.build/shared-native.js")
    let script = SharedScript(source: try String(contentsOf: file, encoding: .utf8))
    var state = RoomState()
    state.me = "mina"
    state.members = [Member(id: "mina", name: "Mina Park", handle: "mina-park"), Member(id: "leo", name: "Leo West", handle: "leo")]
    state.channels = [Channel(id: "c", name: "general", description: "", dm: nil, last: 0, read: 0, unread: 0, stopped: false)]
    state.emoji = emoji
    state.preferences = preferences
    let rates = Rates(base: "USD", rates: ["USD": 1, "EUR": 0.5], at: 0)
    script.configure(.init(origin: origin.absoluteString, slug: "studio", state: state, rates: rates))
    return script
}

@Test("a sync with values newer than the app still decodes")
func newerServer() throws {
    let json = """
    {"type":"change","reset":false,"later":1,"messages":[{"seq":1,"clientId":"a","channel":"c","author":"x","origin":"fax","text":"","at":1,
    "edited":null,"deleted":false,"quote":null,"reactions":{"👍":["x"]},"files":[],"card":null}],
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
}

@Test("Markdown resolves people, channels and custom emoji, but never inside code")
func markdown() throws {
    let blocks = try script(emoji: [Emoji(name: "party", key: "k1")]).markdown("Hey @leo in #general :party: `@leo :party:` &amp; @nobody").blocks
    let items = try #require(blocks.first?.inline)
    #expect(items.map(\.kind).filter { $0 != .text } == [.mention, .channel, .emoji])
    #expect(items[1].id == "leo" && items[5].id == "k1")
    #expect(items.filter { $0.code == true }.map(\.text) == ["@leo :party:"])
    #expect(items.map(\.text).joined().hasSuffix(" & @nobody"))
}

@Test("a message can't link to anything but the web, mail and this workspace")
func schemes() throws {
    let script = try script()
    let hrefs = { (text: String) in script.markdown(text).blocks.flatMap { $0.inline ?? [] }.compactMap(\.href) }
    #expect(hrefs("[a](javascript:alert(1)) [b](file:///etc/hosts) [c](com.stefan.speakeasy://auth) ![d](com.stefan.speakeasy://auth)").isEmpty)
    #expect(hrefs("[a](https://example.com/x) [b](mailto:a@example.com) [c](?page=\(page))").count == 3)
    let own = script.markdown("https://speakeasy.stf.lol/studio/general?m=5")
    #expect(own.blocks.first?.inline?.first?.seq == 5 && own.links.isEmpty)
}

@Test("prices and distances read in the units the person chose")
func units() throws {
    var preferences = Preferences()
    preferences.currency = "EUR"
    preferences.distance = "km"
    let items = try script(preferences: preferences).markdown("**$100** and **10 mi** (16 km) away").blocks.first?.inline ?? []
    #expect(items.map(\.text).joined() == "€50 and 16.1 km away")
}
