import Core
import Foundation
import Observation
import UIKit
import WebKit

/// The huddle this phone is in. A hidden web view runs the web app's own huddle engine (`Shared/huddle.ts`), so the
/// microphone, the peer connections and the recording behave the same everywhere. The room's socket carries its messages.
@Observable final class HuddleCall: NSObject {
    private struct State: Codable, Equatable {
        var channel = ""
        var peer = ""
        var muted = false
        var leaving = false
        var needsAudioResume = false
        var speaking: Set<String> = []
        var failed: Set<String> = []
        var connected: Set<String> = []
    }
    private var state = State()
    var channel: String { state.channel }
    /// This phone's place in the call, empty until the server lets it in.
    var peer: String { state.peer }
    var isJoined: Bool { !state.channel.isEmpty }
    var isMuted: Bool { state.muted }
    var isLeaving: Bool { state.leaving }
    var needsAudioResume: Bool { state.needsAudioResume }
    func isSpeaking(_ peer: String) -> Bool { state.speaking.contains(peer) }
    func hasFailed(_ peer: String) -> Bool { state.failed.contains(peer) }
    func isConnected(_ peer: String) -> Bool { state.connected.contains(peer) }

    @ObservationIgnored weak var room: Room?
    @ObservationIgnored private var web: WKWebView?
    @ObservationIgnored private var isReady = false
    @ObservationIgnored private var hasStarted = false
    @ObservationIgnored private var waiting: [String] = []

    func join(_ channel: String) {
        guard !isJoined, room?.isConnected == true else { return }
        state.channel = channel
        load()
        run("join(\(JSON.string(channel).text))")
        if let room { update(room.presence.huddles) }
    }
    func leave() {
        guard isJoined, !state.leaving else { return }
        state.leaving = true
        run("leave()")
    }
    func toggleMute() { run("toggleMute()") }
    func stopSaving() { run("stopSaving()") }
    func resumeAudio() { run("resumeAudio()") }

    func joined(_ message: ServerEvent.Joined) { run("joined(\(json(message)))") }
    func signal(_ message: ServerEvent.Signal) { run("signal(\(json(message)))") }
    func update(_ huddles: [String: Huddle]) {
        guard isJoined, let room else { return }
        let names = Dictionary(room.members.map { ($0.id, $0.name) }, uniquingKeysWith: { $1 })
        run("presence(\(json(huddles)), \(json(names)))")
    }
    func disconnected() { run("online(false)") }
    func reconnected() { run("online(true)") }
    func reset() {
        web?.removeFromSuperview()
        web?.configuration.userContentController.removeAllScriptMessageHandlers()
        web = nil
        isReady = false
        hasStarted = false
        waiting = []
        state = State()
    }

    private func json(_ value: some Encodable) -> String {
        (try? JSONEncoder().encode(value)).map { String(decoding: $0, as: UTF8.self) } ?? "null"
    }
    private func run(_ call: String) {
        guard let web else { return }
        guard isReady else { return waiting.append(call) }
        web.evaluateJavaScript("speakeasyHuddle.\(call)")
    }
    private func load() {
        guard web == nil, let script = Bundle.main.url(forResource: "shared-huddle", withExtension: "js").flatMap({ try? String(contentsOf: $0, encoding: .utf8) }) else { return }
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(WeakHandler(self), name: "huddle")
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: configuration)
        web.uiDelegate = self
        web.alpha = 0.01
        web.isUserInteractionEnabled = false
        web.accessibilityElementsHidden = true
        // WebKit pauses pages that aren't in a window.
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.addSubview(web)
        self.web = web
        web.loadHTMLString("<!doctype html><meta charset=utf-8><script>\(script)</script>", baseURL: AppEnvironment.webURL)
    }

    private func receive(_ body: Any) {
        guard let body = body as? [String: Any], let type = body["type"] as? String, let room else { return }
        let value = body["value"] as? String ?? ""
        switch type {
        case "ready":
            isReady = true
            for call in waiting { run(call) }
            waiting = []
        case "text": room.send(value)
        case "audio": if let data = Data(base64Encoded: value) { room.send(data) }
        case "toast": room.say(value)
        case "resume": room.send("visible")
        case "state":
            guard let next = try? JSONDecoder().decode(State.self, from: Data(value.utf8)) else { return }
            if !next.channel.isEmpty {
                hasStarted = true
                if next != state { state = next }
            // The first report can arrive before the join it was asked for. After that, an empty one means the call is over.
            } else if hasStarted { reset() }
        default: break
        }
    }
}

extension HuddleCall: WKUIDelegate {
    // iOS already asked the person for the microphone on the app's behalf.
    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision { .grant }
}

/// A web view keeps its message handlers alive, so they must not keep their owner alive in turn.
final class WeakHandler: NSObject, WKScriptMessageHandler {
    private weak var target: (any ScriptReceiver)?
    init(_ target: any ScriptReceiver) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // Every frame can reach the handler. An agent's HTML has to go through the host page, which checks what it asks for.
        if message.frameInfo.isMainFrame { target?.received(message.body) }
    }
}
protocol ScriptReceiver: AnyObject { func received(_ body: Any) }
extension HuddleCall: ScriptReceiver { func received(_ body: Any) { receive(body) } }
