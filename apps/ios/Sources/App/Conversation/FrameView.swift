import Core
import SwiftUI
import WebKit

/// HTML an agent wrote, as one block of a message or page. It runs on its own origin inside a sandboxed frame, and reaches
/// the app only through the few operations in `Shared/frame.ts`.
struct FrameView: View {
    let key: String
    let title: String
    let room: Room
    /// The page it is part of. Without one it is in a message.
    var page: Artifact?
    /// It is the whole page and scrolls itself. Otherwise it is as tall as its content.
    var fills = false
    /// A forwarded HTML email, rendered on its own paper canvas without workspace state or app theme overrides.
    var isEmail = false
    /// Cached plain text to show offline when the saved HTML copy is unavailable.
    var fallbackText: String?
    var suggestedHeight = 240.0
    let draft: (String) -> Void
    @State private var height: Double?
    @State private var showsFallback = false
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.openURL) private var openURL
    @Environment(\.isInViewport) private var isInViewport

    var body: some View {
        if showsFallback, let fallbackText, !fallbackText.isEmpty {
            Text(fallbackText).lineSpacing(3).textSelection(.enabled)
                .onChange(of: room.isConnected) { if room.isConnected { showsFallback = false } }
        } else {
            let shown = height ?? Sizes.ratio("card:" + key) ?? suggestedHeight
            Color.clear
                .overlay {
                    if fills || isInViewport {
                        FrameHost(frame: self, isConnected: room.isConnected, isOffline: room.isOffline, state: state, theme: theme, margin: margin, open: { openURL($0) }, missing: {
                            if fallbackText?.isEmpty == false { showsFallback = true }
                        }) { next in
                            Sizes.remember(next, for: "card:" + key)
                            if height != next { withAnimation(Motion.settle) { height = next } }
                        }
                    }
                }
                .frame(height: fills ? nil : shown)
                .background(isEmail ? Color.white : Color.clear)
                .accessibilityLabel(title)
        }
    }

    /// Everything the live blocks of a frame draw from. They never fetch.
    fileprivate struct Snapshot: Equatable {
        var trip: Trip?
        var currency: String
        var distance: String
        var temperature: String
        var timeFormat: String
        var rates: [String: Double]?
        var members: [Member]
    }
    private var state: Snapshot {
        Snapshot(trip: room.trip, currency: room.preferred(.currency), distance: room.preferred(.distance), temperature: room.preferred(.temperature),
                 timeFormat: room.preferred(.timeFormat), rates: room.rates?.rates, members: room.members)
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
    let missing: () -> Void
    let resized: (Double) -> Void

    func makeUIView(context: Context) -> UIView { UIView() }
    func updateUIView(_ view: UIView, context: Context) {
        let web = FramePool.web(for: frame, in: view)
        if web.superview !== view {
            view.subviews.forEach { $0.removeFromSuperview() }
            web.frame = view.bounds
            web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(web)
            // It can have grown while nothing showed it.
            if let height = web.height { Task { resized(height) } }
        }
        web.room = frame.room
        web.open = open
        web.missing = missing
        web.draft = frame.draft
        web.resized = resized
        web.follow(isConnected: isConnected, isOffline: isOffline, theme: theme)
        web.show(state, theme: theme, margin: margin)
    }
    static func dismantleUIView(_ view: UIView, coordinator: ()) {
        for web in view.subviews {
            // The pool keeps the frame, but not the screen and workspace it was on.
            (web as? FrameWeb)?.letGo()
            web.removeFromSuperview()
        }
    }
}

/// Keeps the last few frames alive, so scrolling back to one or switching pages doesn't load it again.
/// The same one can be on screen twice, as in a channel and its thread or while the layout changes, and then each has its own.
enum FramePool {
    private static var webs: [(key: String, web: FrameWeb)] = []
    fileprivate static func web(for frame: FrameView, in host: UIView) -> FrameWeb {
        let key = "\(frame.page?.id ?? "") \(frame.fills) \(frame.key)", same = webs.indices.filter { webs[$0].key == key }
        if let i = same.first(where: { webs[$0].web.superview === host }) ?? same.first(where: { webs[$0].web.superview == nil }) {
            let entry = webs.remove(at: i)
            webs.append(entry)
            return entry.web
        }
        while webs.count >= 6, let i = webs.firstIndex(where: { $0.web.superview == nil }) { webs.remove(at: i) }
        let web = FrameWeb(frame)
        webs.append((key, web))
        return web
    }
    static func erase() { webs = [] }
}

private final class FrameWeb: WKWebView, ScriptReceiver, WKNavigationDelegate, WKUIDelegate {
    weak var room: Room?
    var open: (URL) -> Void = { _ in }
    var missing: () -> Void = {}
    var draft: (String) -> Void = { _ in }
    var resized: (Double) -> Void = { _ in }
    private(set) var height: Double?
    private let page: Artifact?
    private let fills: Bool
    private let isEmail: Bool
    private let saved: SavedPages.Page
    private var isReady = false
    /// Shows what this phone kept until the connection is back.
    private var isCopy = false
    private var isMissingCopy = false
    private var state: FrameView.Snapshot?
    private var theme: Theme?
    private var margin = 0.0
    private var sending: Task<Void, Never>?

    init(_ frame: FrameView) {
        page = frame.page
        fills = frame.fills
        isEmail = frame.isEmail
        saved = .init(key: frame.key, isArtifact: frame.page != nil)
        room = frame.room
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        super.init(frame: .zero, configuration: configuration)
        configuration.userContentController.add(WeakHandler(self), name: "frame")
        navigationDelegate = self
        uiDelegate = self
        isOpaque = isEmail
        backgroundColor = isEmail ? .white : .clear
        scrollView.backgroundColor = isEmail ? .white : .clear
        scrollView.isScrollEnabled = false
        scrollView.contentInsetAdjustmentBehavior = .never
        loadPage()
    }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    func letGo() { (open, missing, draft, resized) = ({ _ in }, {}, { _ in }, { _ in }) }
    private func loadPage() {
        let origin = saved.origin.absoluteString
        load(origin: origin, frame: #"sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" src="\#(origin)/api/page/\#(escaped(saved.key))""#)
    }
    /// A page that already runs stays as it is. One that couldn't load gives way to the saved copy, and that to the page itself.
    func follow(isConnected: Bool, isOffline: Bool, theme: Theme) {
        if isConnected, isCopy {
            (isCopy, isMissingCopy, isReady) = (false, false, false)
            loadPage()
        } else if isOffline, isMissingCopy {
            missing()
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
                    isMissingCopy = true
                    missing()
                    loadHTMLString("""
                    <meta name="viewport" content="width=device-width"><p style="margin:16px 20px;font:-apple-system-subheadline;color:\(theme.hex["muted"]!)">\(SavedPages.missing)</p>
                    """, baseURL: nil)
                }
            }
        }
    }
    private func load(origin: String, frame: String) {
        guard let file = Bundle.main.url(forResource: "shared-frame", withExtension: "js"), let script = try? String(contentsOf: file, encoding: .utf8) else { return }
        let settings: JSON = ["origin": .string(origin), "page": .bool(page != nil), "fill": .bool(fills)]
        loadHTMLString("""
        <!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
        <style>html,body{margin:0;height:100%;background:\(isEmail ? "#fff" : "transparent");overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style>
        <script id="settings" type="application/json">\(settings.text)</script>
        <iframe \(frame) referrerpolicy="no-referrer"></iframe><script>\(script)</script></html>
        """, baseURL: AppEnvironment.webURL)
    }

    func show(_ next: FrameView.Snapshot, theme nextTheme: Theme, margin nextMargin: Double) {
        guard !isEmail else { return }
        let hasChanged = state != next, hasNewTheme = theme != nextTheme || margin != nextMargin
        (state, theme, margin) = (next, nextTheme, nextMargin)
        guard isReady else { return }
        if hasNewTheme { sendTheme() }
        if hasChanged { sendState() }
    }

    private func json(_ value: some Encodable) -> String {
        (try? JSONEncoder().encode(value)).map { String(decoding: $0, as: UTF8.self) } ?? "null"
    }
    private func sendTheme() {
        guard let theme else { return }
        var values = theme.hex
        values["photo-accent"] = theme.onPhoto.hex["accent"]
        values["photo-accent-ink"] = theme.onPhoto.hex["accent-ink"]
        values["font"] = "-apple-system, sans-serif"
        values["mono"] = "ui-monospace, monospace"
        values["display"] = (theme.display.map { "\"\($0)\", " } ?? "") + "-apple-system, sans-serif"
        values["shadow"] = theme.isDark ? "0 12px 40px #07060b55, 0 2px 6px #07060b38" : "0 10px 38px #142e2414, 0 2px 8px #142e2409"
        values["ease-out-fast"] = "cubic-bezier(.2,.8,.22,1)"
        values["ease-settle"] = "cubic-bezier(.19,.93,.34,1.28)"
        var next: [String: JSON] = ["theme": .string(theme.id), "dark": .bool(theme.isDark), "values": .object(values.mapValues(JSON.string))]
        next["gutters"] = !fills ? ["gutter-start": .string("\(margin)px"), "gutter-end": .string("\(margin)px")] : [:]
        run("speakeasyFrame.theme(\(JSON.object(next).text))")
    }
    private func run(_ script: String) { evaluateJavaScript(script, completionHandler: nil) }
    /// The frame has no session, so it gets a small picture and never the address of a private file.
    private func picture(_ member: Member, _ room: Room) async -> String? {
        guard let key = member.avatar, let image = try? await FileCache.image(room.filePath(key), pixels: 64, api: room.api) else { return nil }
        return image.jpegData(compressionQuality: 0.85).map { "data:image/jpeg;base64," + $0.base64EncodedString() }
    }
    private func sendState() {
        guard let room, let state else { return }
        sending?.cancel()
        sending = Task {
            var pictures: [String: String] = [:]
            for member in state.members { pictures[member.id] = await picture(member, room) }
            guard !Task.isCancelled else { return }
            run("""
            { const value = \(room.script.frame(space: room.space.id)), pictures = \(json(pictures));
              speakeasyFrame.send({ type: "state", value: { ...value, members: value.members.map(member => ({ ...member, avatar: pictures[member.id] })) } }) }
            """)
        }
    }

    func received(_ body: Any) {
        guard let body = body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            isReady = true
            if !isEmail {
                sendTheme()
                sendState()
            }
        case "height": if !fills, let value = body["value"] as? Double, value > 0 { height = value; resized(value) }
        case "draft": if let text = body["value"] as? String { draft(text) }
        case "act": if let text = body["value"] as? String, let act = try? JSONDecoder().decode(Act.self, from: Data(text.utf8)) { run(act) }
        default: break
        }
    }
    private struct Act: Decodable {
        var op: String
        var item: String?
        var level: VoteLevel?
        var state: ItemState?
        var done: Bool?
        var kind: String?
        var code: String?
    }
    /// What someone did inside the frame. The next state it gets shows the outcome.
    private func run(_ act: Act) {
        guard let room else { return }
        let item = act.item.flatMap { room.items[$0] }
        switch act.op {
        case "unit": if let unit = act.kind.flatMap(Room.Unit.init), let code = act.code { room.toggle(unit, code) }
        case "open": if let item { open(AppLink.item(item.id).url) }
        case "vote": if let item { room.vote(item, act.level) }
        case "state": if let item, let state = act.state { room.setState(item, state) }
        case "done": if let item, let done = act.done { room.setDone(item, done) }
        default: break
        }
    }

    // Only the host page loads here. Anything a person taps opens where links open, including mailto:/tel: inside an email iframe.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard action.navigationType == .linkActivated, let url = action.request.url else { return .allow }
        let isMain = action.targetFrame?.isMainFrame ?? true
        if isMain || ["mailto", "tel"].contains(url.scheme?.lowercased() ?? "") {
            open(url)
            return .cancel
        }
        return .allow
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https", "mailto", "tel"].contains(url.scheme) { open(url) }
        return nil
    }
    // iOS ends background web views to save memory. Without a reload they would stay blank.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        (isCopy, isReady) = (false, false)
        loadPage()
        if let room, let theme { follow(isConnected: room.isConnected, isOffline: room.isOffline, theme: theme) }
    }
}
