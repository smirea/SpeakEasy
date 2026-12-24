import AuthenticationServices
import Core
import CryptoKit
import Foundation
import Observation
import SwiftUI

/// Who is signed in, which workspaces they have, and the one that is open.
@Observable final class Account {
    enum Phase { case loading, signedOut, ready }

    private(set) var phase = Phase.loading
    private(set) var session: Session?
    private(set) var room: Room?
    private(set) var navigator: Navigator?
    /// An invitation someone opened. Accepted at once, or by signing in.
    private(set) var invite: String?
    private(set) var isBusy = false
    var problem: String?

    @ObservationIgnored private var token: String?
    @ObservationIgnored private var keychainUnavailable = false
    @ObservationIgnored private var hasActivated = false
    @ObservationIgnored private var pendingLink: RoomLink?
    @ObservationIgnored private var isActive = false
    /// Signed out to become someone else on a development server.
    @ObservationIgnored private var isSwitching = false
    @ObservationIgnored let push = PushDevice()
    var api: API { API(token: token) }

    init() { loadToken() }

    @discardableResult
    private func loadToken() -> Bool {
        guard token == nil else {
            keychainUnavailable = false
            return true
        }
        switch Keychain.read() {
        case .token(let saved):
            token = saved
            keychainUnavailable = false
            return true
        case .missing:
            keychainUnavailable = false
            return true
        case .unavailable(let status):
            if !keychainUnavailable {
                Telemetry.capture(message: "Keychain read failed: \(status)", context: "keychain.read", data: ["status": Int(status)])
            }
            keychainUnavailable = true
            return false
        }
    }

    /// Shows what was open last at once, then asks the server whether it still holds.
    func start() async {
        guard loadToken() else {
            Telemetry.breadcrumb("account", "start", data: ["keychainUnavailable": true])
            showKeychainUnavailable()
            return
        }
        problem = nil
        let saved = token != nil ? Store.read("session", as: Session.self) : nil
        Telemetry.breadcrumb("account", "start", data: ["hasToken": token != nil, "hasSaved": saved?.user != nil, "spaces": saved?.spaces.count ?? 0])
        if let saved, saved.user != nil { apply(saved) }
        await refresh()
    }

    func refresh() async {
        guard loadToken() else { return showKeychainUnavailable() }
        // An invitation opened or a sign-in finished while this waits asks again, and its answer is the one that counts.
        let asked = (invite, token)
        do {
            let next: Session = try await api.call("account/session", headers: invite.map { ["X-SpeakEasy-Invite": $0] } ?? [:])
            guard asked == (invite, token) else { return }
            problem = nil
            let isExpired = invite != nil && next.invite == nil
            if isExpired { invite = nil }
            // Someone who is already in the workspace has nothing to accept.
            if let space = next.invite, next.spaces.contains(where: { $0.id == space.id }) {
                invite = nil
                apply(next, opening: space.id)
            } else { apply(next) }
            if isExpired { tell("This invitation is no longer valid. Ask someone in the workspace for a new link.") }
            if next.user != nil { await join() }
            // A development server has only names, so there is nothing to ask. Signing in would hide why an invitation didn't work.
            if let local = next.local, next.user == nil, invite == nil, !isExpired, !isSwitching { await signIn(as: local.person) }
        } catch {
            guard !error.isCancellation, asked == (invite, token) else { return }
            Telemetry.capture(error, context: "account.refresh", data: ["phase": "\(phase)", "hasSession": session != nil, "hasInvite": invite != nil])
            // Offline with a saved session: the workspace opens from its cache and reconnects by itself.
            if phase == .loading { phase = .signedOut }
            if session?.user != nil, invite != nil { refuse(error) } else if session == nil || invite != nil { problem = error.text }
        }
    }

    private func showKeychainUnavailable() {
        // Never call the server anonymously or wipe cached data when Keychain is unreadable, but leave the splash screen so
        // the person sees an error and can still sign in if the failure persists.
        if phase == .loading { phase = .signedOut }
        if session == nil { problem = "Couldn’t read your saved session. Reopen the app or sign in again." }
    }

    private func apply(_ next: Session, opening id: String? = nil) {
        session = next
        guard let user = next.user else { return clear(keeping: next) }
        Telemetry.identify(user)
        Telemetry.breadcrumb("account", "apply", data: ["spaces": next.spaces.count, "isOwner": next.isOwner, "hasInvite": next.invite != nil])
        // Left, removed or deleted since. What this phone kept of them goes too, once the open one is closed.
        let gone = (Store.read("session", as: Session.self)?.spaces ?? []).filter { old in !next.spaces.contains { $0.id == old.id } }
        defer { for space in gone { Room.forget(space.id, user: user.id) } }
        Store.write("session", next)
        phase = .ready
        Task { await push.enroll(next.spaces, api: api) }
        let remembered = Store.read("workspace", as: String.self)
        let space = next.spaces.first { $0.id == id } ?? next.spaces.first { $0.slug == pendingLink?.slug }
            ?? next.spaces.first { $0.id == room?.space.id } ?? next.spaces.first { $0.id == remembered } ?? next.spaces.first
        guard let space else { return closeRoom() }
        show(space)
    }

    func open(_ space: Space) {
        pendingLink = nil
        show(space)
    }
    private func show(_ space: Space) {
        guard let session, let user = session.user else { return }
        Store.write("workspace", space.id)
        if let room, room.space.id == space.id {
            room.space = space
            room.isOwner = session.isOwner
            if isActive { room.reconnectIfIdle() }
        } else {
            Telemetry.breadcrumb("account", "show", data: ["space": space.slug, "isActive": isActive, "isOwner": session.isOwner])
            closeRoom()
            let next = Room(space: space, user: user.id, isOwner: session.isOwner, api: api)
            let navigator = Navigator(room: next)
            next.isShowing = { [weak navigator] in navigator?.isShowing($0) ?? false }
            next.signedOut = { [weak self] in Task { await self?.refresh() } }
            next.connected = { [weak self] in self?.followLink() }
            room = next
            self.navigator = navigator
            if isActive { next.resume() }
        }
        followLink()
    }
    /// Opens the link at once from what is on this phone. One to something newer waits for the workspace to connect.
    private func followLink() {
        guard let link = pendingLink, let room, let navigator, link.slug == room.space.slug, room.isConnected || navigator.has(link) else { return }
        pendingLink = nil
        navigator.open(link)
    }
    private func closeRoom() {
        room?.close()
        room = nil
        navigator = nil
        // One workspace's HTML never runs beside another's.
        FramePool.erase()
    }
    private func clear(keeping next: Session?) {
        Telemetry.breadcrumb("account", "clear", data: ["hadRoom": room != nil])
        Telemetry.identify(nil)
        closeRoom()
        token = nil
        Keychain.token = nil
        Store.erase()
        FileCache.erase()
        Previews.shared.erase()
        DayActivities.end()
        // Signed out without a connection, the server would still send this account's messages here.
        push.forget()
        session = next
        phase = .signedOut
    }

    func setActive(_ active: Bool) {
        guard active != isActive else { return }
        Telemetry.breadcrumb("account", active ? "active" : "inactive", data: ["hasRoom": room != nil, "hasUser": session?.user != nil])
        isActive = active
        if active { room?.resume() } else { room?.pause() }
        guard active else { return }
        if keychainUnavailable {
            hasActivated = true
            Task { await start() }
            return
        }
        let returning = hasActivated
        hasActivated = true
        // Skip the initial launch activation — `start()` is already refreshing.
        guard returning else { return }
        if session?.user != nil || token != nil || phase == .loading {
            // The profile, a workspace's icon or the permission to notify may have changed meanwhile.
            Task { await refresh() }
        }
    }

    // MARK: Signing in

    private func work(_ action: () async throws -> Void) async {
        guard !isBusy else { return }
        isBusy = true
        problem = nil
        defer { isBusy = false }
        do { try await action() } catch {
            let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
            if !error.isCancellation && !cancelled {
                Telemetry.capture(error, context: "account.work")
                problem = error.text
            }
        }
    }

    /// Runs the web's own sign-in in a system browser sheet, then trades its one-time code for this app's session.
    /// The verifier never leaves the app until then, so another app that intercepts the code can't use it.
    func signIn(with browser: WebAuthenticationSession) async {
        await work {
            let verifier = Data((0..<32).map { _ in UInt8.random(in: .min ... .max) }).base64URL
            let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URL
            var url = URLComponents(url: AppEnvironment.apiURL.appending(path: "api/account/native"), resolvingAgainstBaseURL: false)!
            url.queryItems = [URLQueryItem(name: "challenge", value: challenge)] + (invite.map { [URLQueryItem(name: "invite", value: $0)] } ?? [])
            let callback = try await browser.authenticate(using: url.url!, callback: .customScheme("com.stefan.speakeasy"), additionalHeaderFields: [:])
            let query = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
            func value(_ name: String) -> String? { query.first { $0.name == name }?.value }
            guard let code = value("code") else {
                let reason = switch value("error") {
                case "invite": "Open a workspace invitation to join SpeakEasy."
                case "expired": "This invitation has expired or was already used. Ask for a new link."
                default: "Sign-in didn’t finish. Try again."
                }
                throw Failure(message: reason, status: 0)
            }
            try await enter("native", ["code": .string(code), "verifier": .string(verifier)])
        }
    }
    /// A named person on the local development server.
    func signIn(as name: String) async {
        await work {
            var body: [String: JSON] = ["name": .string(name)]
            if let invite { body["invite"] = .string(invite) }
            try await enter("local", .object(body))
        }
    }
    private func enter(_ action: String, _ body: JSON) async throws {
        var request = api.request("account/\(action)", method: "POST")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await api.load(request, body: JSONEncoder().encode(body))
        let next = try JSONDecoder().decode(Session.self, from: data)
        guard let cookie = response.value(forHTTPHeaderField: "Set-Cookie")?.firstMatch(of: /speakeasy_session=([^;]+)/) else {
            throw Failure(message: "Sign-in didn’t finish. Try again.", status: 0)
        }
        token = String(cookie.1)
        keychainUnavailable = false
        Keychain.token = token
        invite = nil
        isSwitching = false
        apply(next, opening: next.opened)
    }

    // MARK: Workspaces

    private func post<Reply: Decodable & Sendable>(_ action: String, _ body: JSON) async throws -> Reply {
        let asked = token
        let reply: Reply = try await api.call("account/\(action)", body)
        // Someone else signed in meanwhile, and this isn't theirs.
        guard asked == token else { throw CancellationError() }
        return reply
    }

    private func join() async {
        guard let asked = invite else { return }
        do {
            let next: Session = try await post("join", ["invite": .string(asked)])
            guard asked == invite else { return }
            invite = nil
            apply(next, opening: next.opened)
        } catch {
            guard asked == invite, !error.isCancellation else { return }
            Telemetry.capture(error, context: "account.join")
            refuse(error)
        }
    }
    /// Lets go of an invitation that couldn't be accepted. Its link still works for another try.
    private func refuse(_ error: any Error) {
        invite = nil
        tell(error.text)
    }
    private func tell(_ text: String) {
        if let room { room.say(text) } else { problem = text }
    }
    func create(_ name: String, plansTrip: Bool = false) async throws {
        let asked = token
        let next: Session = try await post("create", ["name": .string(name)])
        // The workspace is there either way, and its settings have the same switch.
        if plansTrip, let id = next.opened { let _: Empty? = try? await api.call("w/\(id)/features", ["trip": true] as JSON) }
        guard asked == token else { throw CancellationError() }
        apply(next, opening: next.opened)
    }
    func setIcon(_ png: Data, of space: Space) async throws {
        try await change("workspace-icon", ["id": .string(space.id), "imageBase64": .string(png.base64EncodedString()), "imageMimeType": "image/png"])
    }
    func rename(_ space: Space, to name: String) async throws {
        try await change("workspace-name", ["id": .string(space.id), "name": .string(name)])
    }
    private func change(_ action: String, _ body: JSON) async throws {
        let spaces: [Space] = try await post(action, body)
        guard var next = session else { return }
        next.spaces = spaces
        apply(next)
    }
    func leave(_ space: Space, as member: String) async throws {
        let _: Empty = try await api.call("w/\(space.id)/remove-member", ["member": .string(member)] as JSON)
        await left(space)
    }
    /// Left or deleted. Another one opens in its place.
    func left(_ space: Space) async {
        if room?.space.id == space.id { closeRoom() }
        await refresh()
    }

    func signOut() async {
        await work {
            // Ends every workspace's notifications to this phone too. Signing out here must work without a connection, and the
            // token is gone from this phone either way.
            let _: Empty? = try? await api.call("account/logout", JSON.object([:]))
            isSwitching = true
            clear(keeping: nil)
        }
        await refresh()
    }

    // MARK: Links

    func open(_ url: URL) {
        if let token = url.fragment(percentEncoded: false)?.firstMatch(of: /^invite=([A-Za-z0-9_-]+)$/)?.1 {
            invite = String(token)
            problem = nil
            Task { await refresh() }
        } else if let link = RoomLink(url, origin: AppEnvironment.webURL) {
            guard let space = session?.spaces.first(where: { $0.slug == link.slug }) else {
                if session?.user != nil { room?.say("You’re not in that workspace.") } else { pendingLink = link }
                return
            }
            pendingLink = link
            show(space)
        }
    }
    /// A path from a notification, or a full link.
    func open(path: String) {
        if let url = URL(string: path, relativeTo: AppEnvironment.webURL)?.absoluteURL { open(url) }
    }
}

extension JSON: ExpressibleByDictionaryLiteral {
    init(dictionaryLiteral elements: (String, JSON)...) { self = .object(Dictionary(elements) { $1 }) }
}

private extension Data {
    var base64URL: String {
        base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
    }
}
