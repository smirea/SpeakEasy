import Core
import SwiftUI
import WebKit

/// HTML an agent wrote: a card in a message, or a whole page. It runs on its own origin inside a sandboxed frame, and
/// reaches the app only through the few operations in `Shared/frame.ts`.
struct FrameView: View {
    let key: String
    let title: String
    let room: Room
    /// Set for a page, which fills its space and can ask who is looking at it.
    var page: Artifact?
    var suggestedHeight = 240.0
    /// The list item to scroll to and highlight.
    var focus: Focus?
    let draft: (String) -> Void
    @State private var height: Double?
    /// Inline cards live inside an eager VStack, so only cards intersecting the viewport mount a WKWebView.
    @State private var isInView = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.openURL) private var openURL

    struct Focus: Encodable, Equatable {
        var list: String
        var key: String
    }

    var body: some View {
        let shown = height ?? Sizes.ratio("card:" + key) ?? suggestedHeight
        Color.clear
            .overlay {
                if page != nil || isInView {
                    FrameHost(frame: self, isConnected: room.isConnected, isOffline: room.isOffline, state: state, theme: theme, margin: margin, open: { openURL($0) }) { next in
                        Sizes.remember(next, for: "card:" + key)
                        if height != next { withAnimation(Motion.settle) { height = next } }
                    }
                }
            }
            .frame(height: page == nil ? shown : nil)
            .onScrollVisibilityChange(threshold: 0.01) { visible in
                if page == nil { isInView = visible }
            }
            .accessibilityLabel(title)
    }

    /// Everything a frame's list, price and unit elements draw from. They never fetch.
    fileprivate struct Snapshot: Equatable {
        var trip: Trip?
        var currency: String
        var distance: String
        var temperature: String
        var rates: [String: Double]?
        var members: [Member]
    }
    private var state: Snapshot {
        Snapshot(trip: room.trip, currency: room.preferred(.currency), distance: room.preferred(.distance), temperature: room.preferred(.temperature),
                 rates: room.rates?.rates, members: room.members)
    }
}

private struct FrameHost: UIViewRepresentable {
    let frame: FrameView
    let isConnected: Bool
    let isOffline: Bool
    let state: FrameView.Snapshot
    let theme: Theme
    let margin: Double
    let open: (URL) -> Void
    let resized: (Double) -> Void

    func makeUIView(context: Context) -> UIView { UIView() }
    func updateUIView(_ view: UIView, context: Context) {
        let web = FramePool.web(for: frame, in: view)
        if web.superview !== view {
            view.subviews.forEach { $0.removeFromSuperview() }
            web.frame = view.bounds
            web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(web)
        }
        web.room = frame.room
        web.follow(isConnected: isConnected, isOffline: isOffline, theme: theme)
        web.open = open
        web.draft = frame.draft
        web.resized = resized
        web.show(state, theme: theme, margin: margin, focus: frame.focus)
    }
    static func dismantleUIView(_ view: UIView, coordinator: ()) { view.subviews.forEach { $0.removeFromSuperview() } }
}

/// Keeps the last few frames alive, so scrolling back to a card or switching pages doesn't load it again.
/// The same card can be on screen twice, as in a channel and its thread or while the layout changes, and then each has its own.
enum FramePool {
    private static var webs: [(key: String, web: FrameWeb)] = []
    fileprivate static func web(for frame: FrameView, in host: UIView) -> FrameWeb {
        let same = webs.indices.filter { webs[$0].key == frame.key }
        if let i = same.first(where: { webs[$0].web.superview === host }) ?? same.first(where: { webs[$0].web.superview == nil }) {
            let entry = webs.remove(at: i)
            webs.append(entry)
            return entry.web
        }
        while webs.count >= 6, let i = webs.firstIndex(where: { $0.web.superview == nil }) { webs.remove(at: i) }
        let web = FrameWeb(frame)
        webs.append((frame.key, web))
        return web
    }
    static func erase() { webs = [] }
}

private final class FrameWeb: WKWebView, ScriptReceiver, WKNavigationDelegate, WKUIDelegate {
    weak var room: Room?
    var open: (URL) -> Void = { _ in }
    var draft: (String) -> Void = { _ in }
    var resized: (Double) -> Void = { _ in }
    private let page: Artifact?
    private let saved: SavedPages.Page
    private var isReady = false
    /// Shows what this phone kept until the connection is back.
    private var isCopy = false
    private var state: FrameView.Snapshot?
    private var theme: Theme?
    private var margin = 0.0
    private var focusItem: FrameView.Focus?
    private var sending: Task<Void, Never>?

    init(_ frame: FrameView) {
        page = frame.page
        saved = .init(key: frame.key, isArtifact: frame.page != nil)
        room = frame.room
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        super.init(frame: .zero, configuration: configuration)
        configuration.userContentController.add(WeakHandler(self), name: "frame")
        navigationDelegate = self
        uiDelegate = self
        isOpaque = false
        backgroundColor = .clear
        scrollView.backgroundColor = .clear
        scrollView.isScrollEnabled = false
        scrollView.contentInsetAdjustmentBehavior = .never
        loadPage()
    }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    private func loadPage() {
        let origin = saved.origin.absoluteString
        load(origin: origin, frame: #"sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" src="\#(origin)/api/page/\#(escaped(saved.key))""#)
    }
    /// A page that already runs stays as it is. One that couldn't load gives way to the saved copy, and that to the page itself.
    func follow(isConnected: Bool, isOffline: Bool, theme: Theme) {
        if isConnected, isCopy {
            (isCopy, isReady) = (false, false)
            loadPage()
        } else if isOffline, !isCopy, !isReady, let room {
            isCopy = true
            Task {
                let html = await SavedPages.open(saved, space: room.space.id, script: room.script)
                guard isCopy else { return }
                if let html {
                    let text = html.replacing("&", with: "&amp;").replacing("\"", with: "&quot;")
                    // Without an origin of its own it can't reach anything of this app.
                    load(origin: "null", frame: "sandbox=\"allow-scripts allow-popups allow-popups-to-escape-sandbox\" srcdoc=\"\(text)\"")
                } else {
                    loadHTMLString("""
                    <meta name="viewport" content="width=device-width"><p style="margin:16px 20px;font:-apple-system-subheadline;color:\(theme.hex["muted"]!)">\(SavedPages.missing)</p>
                    """, baseURL: nil)
                }
            }
        }
    }
    private func load(origin: String, frame: String) {
        guard let file = Bundle.main.url(forResource: "shared-frame", withExtension: "js"), let script = try? String(contentsOf: file, encoding: .utf8) else { return }
        let settings: JSON = ["origin": .string(origin), "page": .bool(page != nil)]
        loadHTMLString("""
        <!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
        <style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style>
        <script id="settings" type="application/json">\(settings.text)</script>
        <iframe \(frame) referrerpolicy="no-referrer"></iframe><script>\(script)</script></html>
        """, baseURL: AppEnvironment.webURL)
    }

    func show(_ next: FrameView.Snapshot, theme nextTheme: Theme, margin nextMargin: Double, focus: FrameView.Focus?) {
        let hasChanged = state != next, hasNewTheme = theme != nextTheme || margin != nextMargin, hasNewFocus = focusItem != focus
        (state, theme, margin, focusItem) = (next, nextTheme, nextMargin, focus)
        guard isReady else { return }
        if hasNewTheme { sendTheme() }
        if hasChanged { sendState() }
        if hasNewFocus { sendFocus() }
    }

    private func run(_ function: String, _ value: String) { evaluateJavaScript("speakeasyFrame.\(function)(\(value))") }
    private func json(_ value: some Encodable) -> String {
        (try? JSONEncoder().encode(value)).map { String(decoding: $0, as: UTF8.self) } ?? "null"
    }
    private func sendTheme() {
        guard let theme else { return }
        var values = theme.hex
        values["font"] = "-apple-system, sans-serif"
        values["mono"] = "ui-monospace, monospace"
        var next: [String: JSON] = ["theme": .string(theme.id), "dark": .bool(theme.isDark), "values": .object(values.mapValues(JSON.string))]
        next["gutters"] = page == nil ? ["gutter-start": .string("\(margin)px"), "gutter-end": .string("\(margin)px")] : [:]
        run("theme", json(JSON.object(next)))
    }
    private func sendFocus() {
        if let focusItem { run("focus", json(focusItem)) }
    }
    private struct Person: Encodable {
        var id: String
        var name: String
        var fallback: SharedScript.AvatarFallback?
        var avatar: String?
        func encode(to encoder: any Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(id, forKey: .id)
            try container.encode(name, forKey: .name)
            // The frame's contract names the picture even when there is none.
            try container.encode(avatar, forKey: .avatar)
            try container.encodeIfPresent(fallback?.initials, forKey: .initials)
            try container.encodeIfPresent(fallback?.background, forKey: .background)
            try container.encodeIfPresent(fallback?.color, forKey: .color)
        }
        enum CodingKeys: CodingKey { case id, name, avatar, initials, background, color }
    }
    /// The frame has no session, so it gets a small picture and never the address of a private file.
    private func person(_ member: Member, _ room: Room) async -> Person {
        var person = Person(id: member.id, name: member.name, fallback: room.script.avatar(name: member.name, handle: member.handle))
        if let key = member.avatar, let image = try? await FileCache.image(room.filePath(key), pixels: 64, api: room.api),
           let data = image.jpegData(compressionQuality: 0.85) { person.avatar = "data:image/jpeg;base64," + data.base64EncodedString() }
        return person
    }
    private func sendState() {
        guard let room, let state else { return }
        sending?.cancel()
        sending = Task {
            struct Payload: Encodable {
                var me: String
                var currency: String
                var distance: String
                var temperature: String
                var rates: [String: Double]?
                var trip: Bool
                var members: [String: Person]
            }
            if page != nil { run("viewer", json(await person(room.me, room))) }
            var members: [String: Person] = [:]
            if state.trip != nil { for member in state.members { members[member.id] = await person(member, room) } }
            guard !Task.isCancelled else { return }
            let shared = json(Payload(me: room.user, currency: state.currency, distance: state.distance, temperature: state.temperature,
                                     rates: state.rates, trip: state.trip != nil, members: members))
            // The shared rules word the lists and the itinerary, the same as on the web.
            run("trip", "Object.assign(\(shared),\(room.script.frame()))")
        }
    }

    func received(_ body: Any) {
        guard let body = body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            isReady = true
            sendTheme()
            sendState()
            sendFocus()
        case "height": if page == nil, let value = body["value"] as? Double, value > 0 { resized(value) }
        case "draft": if let text = body["value"] as? String { draft(text) }
        case "trip": if let text = body["value"] as? String { change(text) }
        default: break
        }
    }
    /// A vote or a unit chosen inside the frame. A refused one redraws its controls from what is saved.
    private func change(_ text: String) {
        guard let room, let value = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], let operation = value["op"] as? String else { return }
        if operation == "vote" {
            var item = value["item"] as? [String: Any] ?? [:]
            item["source"] = page?.id
            guard let add = JSON(any: item) else { return }
            Task { if await !room.updateLists(["op": "vote", "level": JSON(value["level"] as? String), "add": add]).value { sendState() } }
        } else if let unit = Room.Unit(rawValue: operation), let code = value["value"] as? String {
            if room.preferred(unit) != code { room.toggle(unit, code.isEmpty ? room.preferred(unit) : code) }
        }
    }

    // Only the host page loads here. Anything a person taps opens where links open.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard action.navigationType == .linkActivated, action.targetFrame?.isMainFrame ?? true, let url = action.request.url else { return .allow }
        open(url)
        return .cancel
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https", "mailto"].contains(url.scheme) { open(url) }
        return nil
    }
    // iOS ends background web views to save memory. Without a reload they would stay blank.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        (isCopy, isReady) = (false, false)
        loadPage()
        if let room, let theme { follow(isConnected: room.isConnected, isOffline: room.isOffline, theme: theme) }
    }
}

extension JSON {
    init?(any value: Any) {
        switch value {
        case let value as String: self = .string(value)
        case let value as NSNumber: self = CFGetTypeID(value) == CFBooleanGetTypeID() ? .bool(value.boolValue) : value.doubleValue == Double(value.intValue) ? .int(value.intValue) : .double(value.doubleValue)
        case let value as [Any]: self = .array(value.compactMap(JSON.init(any:)))
        case let value as [String: Any]: self = .object(value.compactMapValues(JSON.init(any:)))
        case is NSNull: self = .null
        default: return nil
        }
    }
}
