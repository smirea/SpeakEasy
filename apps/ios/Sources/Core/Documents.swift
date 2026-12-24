import Foundation

// What `document` and `item` in `Shared/native.ts` return: everything a view needs, already decided and worded.

public struct Point: Codable, Hashable, Sendable {
    public var lat: Double
    public var lng: Double
    public init(lat: Double, lng: Double) { (self.lat, self.lng) = (lat, lng) }
}

/// A message or page: runs of plain Markdown, and blocks that show live items, photos, polls, charts or an agent's own HTML.
public struct LiveDocument: Decodable, Hashable, Sendable {
    public enum Part: Hashable, Sendable {
        case text([Block]), items(Items), photos([Photo]), poll(Poll), chart(Chart), html(Html)
        /// The picture a page opens with, and the words and key numbers that stand on it.
        case cover([Photo], [Block])
    }
    /// Places as a strip, rows, a map, a comparison or days.
    public struct Items: Decodable, Hashable, Sendable {
        public enum View: String, Decodable, Sendable { case strip, rows, map, compare, days }
        public var kind: View
        /// Days that have a map with them.
        public var map: Bool
        public var groups: [Group]
        public var comparison: [Fact]?
        public var rows: [Row] { groups.flatMap(\.rows) }
    }
    public struct Group: Decodable, Hashable, Sendable {
        public var title: String?
        /// Enough of the title to choose it by.
        public var short: String
        public var isToday: Bool
        public var rows: [Row]

        public init(title: String?, short: String, isToday: Bool, rows: [Row]) { (self.title, self.short, self.isToday, self.rows) = (title, short, isToday, rows) }
    }
    public struct Row: Decodable, Hashable, Identifiable, Sendable {
        /// As short as it can be said, with an icon for the words everyone knows one for.
        public struct Fact: Decodable, Hashable, Sendable {
            public var text: String
            public var icon: String?
            public var says: String
            public init(_ text: String) { (self.text, says) = (text, text) }
        }
        public struct Lead: Decodable, Hashable, Sendable {
            public var price: String?
            public var rating: String?
            public var reviews: String?
            public var facts: [Fact]
        }
        /// What a card says before anyone asks for more, and what it says after.
        public struct Card: Decodable, Hashable, Sendable {
            public var first: String?
            public var rating: String?
            public var reviews: String?
            public var facts: [Fact]
            public var plan: Planned?
        }
        public struct Planned: Decodable, Hashable, Identifiable, Sendable {
            public var plan: String
            public var text: String
            public var confirmed: Bool
            public var id: String { plan }
        }
        /// What someone proposes about it.
        public struct Change: Decodable, Hashable, Identifiable, Sendable {
            public enum Kind: String, Decodable, Sendable { case add, move, remove }
            public var id: String
            public var by: String
            public var kind: Kind
            public var item: String
            public var name: String
            /// The plan it would change.
            public var plan: String?
            public var confirmed: Bool
            /// When it would be, or for a removal when it is.
            public var when: String
            /// When it is now, for a move.
            public var from: String?
            public var note: String?
            public var option: String?
            /// The message it came from.
            public var source: Source?
            public struct Source: Decodable, Hashable, Sendable {
                public var seq: Int
                public var thread: Int?
                public var by: String
                public var from: String
                public var text: String
            }
        }
        public struct Mark: Decodable, Hashable, Sendable {
            public var big: String
            public var small: String?
        }
        /// Unique within its block.
        public var id: String
        public var item: String?
        public var name: String
        public var href: String?
        public var note: [Inline]
        public var at: String?
        /// How long it takes.
        public var length: String?
        /// What its pin says, when it has a position: a number, or a letter for what someone proposes.
        public var pin: String?
        public var lat: Double?
        public var lng: Double?
        /// What it is on a day besides an event, such as checking in.
        public var label: String?
        public var confirmed: Bool
        public var warnings: [String]
        /// Set when this is what someone proposes and not a plan.
        public var proposed: Change?
        /// What people propose to change about this plan.
        public var changes: [Change]?
        /// The item was deleted since.
        public var gone: Bool
        public var symbol: String?
        /// Every picture of it, the cover first.
        public var photos: [String]?
        /// What stands large where it has no picture: its day, or how long it takes.
        public var mark: Mark?
        public var lead: Lead?
        public var card: Card?
        /// What it is, where nobody wrote why it is here.
        public var summary: String?
        public var map: String?
        public var link: ItemView.Link?
        public var plans: [Planned]?
        public var moved: Moved?
        public var point: Point? { if let lat, let lng { Point(lat: lat, lng: lng) } else { nil } }
    }
    public struct Fact: Decodable, Hashable, Identifiable, Sendable {
        public struct Cell: Decodable, Hashable, Sendable {
            public var text: String
            public var best: Bool
        }
        public var key: String
        public var label: String
        public var cells: [Cell]
        public var id: String { key }
    }
    public struct Photo: Decodable, Hashable, Sendable {
        /// An address, or `file:<key>` for one of our own.
        public var src: String
        public var alt: String
        public init(src: String, alt: String = "") { (self.src, self.alt) = (src, alt) }
    }
    public struct Poll: Decodable, Hashable, Sendable {
        public struct Choice: Decodable, Hashable, Sendable {
            public var text: String
            public var members: [String]
            public var mine: Bool
            public var share: Double
            public var leads: Bool
        }
        /// Missing while its message is on the way.
        public var id: String?
        public var question: String
        public var several: Bool
        public var voters: Int
        public var choices: [Choice]
    }
    public struct Chart: Decodable, Hashable, Sendable {
        public struct Series: Decodable, Hashable, Sendable {
            public var name: String
            public var values: [Double?]
            public var texts: [String]
        }
        public struct Tick: Decodable, Hashable, Sendable {
            public var value: Double
            public var text: String
        }
        public var shape: String
        public var labels: [String]
        public var series: [Series]
        public var ticks: [Tick]
    }
    public struct Html: Decodable, Hashable, Sendable {
        /// Missing while its message is on the way.
        public var key: String?
        public var title: String?
        public var height: Double?
    }
    /// The rows a search left, by ID.
    public struct Arranged: Decodable, Hashable, Sendable {
        public var title: String?
        public var rows: [String]
    }
    public struct Order: Decodable, Hashable, Identifiable, Sendable {
        public var id: String
        public var label: String
    }
    public struct Needs: Decodable, Hashable, Sendable {
        public var html: [String]
        public var photos: [String]
    }

    public var parts: [Part]
    /// The web pages it links to, for previews.
    public var links: [String]
    /// It shows an item, a poll or a chart, so it changes when a list or a vote does.
    public var isLive: Bool
    /// Whether it shows more than words, so a message gets its author's line even right below another one.
    public var hasBlock: Bool { parts.contains { if case .text = $0 { false } else { true } } }
    public var hasCover: Bool { if case .cover = parts.first { true } else { false } }
    /// The HTML of a page that is nothing else, which gets the whole page.
    public var whole: String? {
        guard parts.count == 1, case .html(let html) = parts[0] else { return nil }
        return html.key
    }
}

extension LiveDocument.Part: Decodable {
    private enum Key: CodingKey { case kind, blocks, photos, poll, chart }
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: Key.self)
        self = switch try container.decode(String.self, forKey: .kind) {
        case "text": .text(try container.decode([Block].self, forKey: .blocks))
        case "photos": .photos(try container.decode([LiveDocument.Photo].self, forKey: .photos))
        case "cover": .cover(try container.decode([LiveDocument.Photo].self, forKey: .photos), try container.decode([Block].self, forKey: .blocks))
        case "poll": .poll(try container.decode(LiveDocument.Poll.self, forKey: .poll))
        case "chart": .chart(try container.decode(LiveDocument.Chart.self, forKey: .chart))
        case "html": .html(try LiveDocument.Html(from: decoder))
        default: .items(try LiveDocument.Items(from: decoder))
        }
    }
}

/// Everything known about one item.
/// How a listing's price changed since people last saw it.
public struct Moved: Decodable, Hashable, Sendable {
    public var up: Bool
    public var text: String
    public var at: Double
}

public struct ItemView: Decodable, Hashable, Sendable {
    public struct Day: Decodable, Hashable, Sendable {
        public var day: String
        public var hours: String
    }
    public struct Fact: Decodable, Hashable, Sendable {
        public var label: String
        public var value: [Inline]
    }
    public struct Planned: Decodable, Hashable, Identifiable, Sendable {
        public var plan: String
        public var text: String
        public var confirmed: Bool
        public var ref: String?
        public var warnings: [String]
        /// The warnings as the server knows them.
        public var unsure: [String]
        public var zone: String?
        public var endZone: String?
        /// Where and when it starts and ends, for what goes somewhere or lasts for days.
        public var ends: [End]
        public var day: String
        public var time: String
        public var info: [Block]?
        public var id: String { plan }
    }
    public struct End: Decodable, Hashable, Sendable {
        public var time: String?
        public var date: String
        public var label: String
    }
    public struct Link: Decodable, Hashable, Sendable {
        public var href: String
        public var name: String
    }
    public var price: String?
    /// What `price` is for, such as "each".
    public var priceNote: String?
    /// The one price its picture has room for, and what each person pays where that is the total.
    public var over: String?
    public var each: String?
    public var pricedFor: String?
    public var moved: Moved?
    public var reviews: String?
    public var kind: String
    public var list: String?
    public var map: String?
    public var photos: [String]
    public var symbol: String
    /// Today's hours. The week has them all, when every day is known.
    public var today: String?
    public var week: [Day]
    public var note: [Inline]
    public var summary: String?
    public var quotes: [ListItem.Quoted]
    public var facts: [Fact]
    public var proposals: [LiveDocument.Row.Change]
    public var plans: [Planned]
    public var link: Link?
}
