import Core
import Foundation
import Observation
import UIKit
import UserNotifications

/// This device's own switch for notifications, for every workspace. They start on, so only turning them off is remembered.
@Observable final class PushDevice: NSObject, UNUserNotificationCenterDelegate {
    private struct Enrollment: Equatable { var session: String?, spaces: Set<String>, hasBadge: Bool }

    private(set) var isOn = false
    /// Whether the app icon counts the unread messages of every workspace that notify this person.
    private(set) var hasBadge = !(Store.read(PushDevice.badgeOffKey) ?? false)
    @ObservationIgnored private var enrolled: Enrollment?
    @ObservationIgnored private var registration: [CheckedContinuation<String, any Error>] = []
    @ObservationIgnored var opened: (String) -> Void = { _ in }
    private static let offKey = "push-off"
    private static let badgeOffKey = "badge-off"
    #if DEBUG
    private let isSandbox = true
    #else
    private let isSandbox = false
    #endif

    private var isTurnedOff: Bool { Store.read(Self.offKey) ?? false }

    func refresh() async {
        isOn = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus == .authorized && !isTurnedOff
    }

    /// Has every workspace notify this device. iOS asks the person the first time. Apple's token can change, so it is sent
    /// again at every launch.
    func enroll(_ spaces: [Space], api: API) async {
        let next = Enrollment(session: api.token, spaces: Set(spaces.map(\.id)), hasBadge: hasBadge)
        guard !spaces.isEmpty, !isTurnedOff, next != enrolled else { return }
        enrolled = next
        do {
            guard try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) else {
                // Settings can still allow it, so the next time the app opens asks again.
                enrolled = nil
                return await refresh()
            }
            await refresh()
            let token = try await deviceToken()
            for space in spaces {
                let _: Empty = try await api.call("w/\(space.id)/push", ["apple": .string(token), "sandbox": .bool(isSandbox), "badge": .bool(next.hasBadge)] as JSON)
            }
        } catch {
            // Offline, most likely. The next refresh of the session tries again.
            if enrolled == next { enrolled = nil }
        }
    }
    /// Whether iOS allows it.
    func turnOn(_ spaces: [Space], api: API) async -> Bool {
        Store.write(Self.offKey, Bool?.none)
        enrolled = nil
        await enroll(spaces, api: api)
        return isOn
    }
    func turnOff() {
        Store.write(Self.offKey, true)
        forget()
    }
    func setBadge(_ next: Bool, _ spaces: [Space], api: API) async {
        Store.write(Self.badgeOffKey, next ? Bool?.none : true)
        hasBadge = next
        await updateBadge(api: api)
        await enroll(spaces, api: api)
    }
    /// The server counts while the app is closed. This keeps up with what arrives and is read while it is open.
    func updateBadge(api: API) async {
        nonisolated struct Waiting: Decodable { var count: Int }
        guard isOn else { return }
        // Offline, the icon keeps what it had.
        guard let count = hasBadge ? try? await (api.call("account/waiting") as Waiting).count : 0, !Task.isCancelled else { return }
        try? await UNUserNotificationCenter.current().setBadgeCount(count)
    }
    /// Works without a connection. Apple then tells the server that this device is gone.
    func forget() {
        UIApplication.shared.unregisterForRemoteNotifications()
        UNUserNotificationCenter.current().setBadgeCount(0)
        enrolled = nil
        isOn = false
    }
    private func deviceToken() async throws -> String {
        try await withCheckedThrowingContinuation {
            registration.append($0)
            if registration.count == 1 { UIApplication.shared.registerForRemoteNotifications() }
        }
    }

    func registered(_ result: Result<Data, any Error>) {
        let waiting = registration
        registration = []
        for continuation in waiting { continuation.resume(with: result.map { $0.map { String(format: "%02x", $0) }.joined() }) }
    }

    // Not the `async` forms: Swift calls their completion handler off the main thread, and UIKit crashes the app when
    // a notification is tapped.
    // The server skips people who have the workspace in front of them, so what still arrives is worth showing.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler show: @escaping (UNNotificationPresentationOptions) -> Void) {
        show([.banner, .sound, .badge])
    }
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        if let url = response.notification.request.content.userInfo["url"] as? String { opened(url) }
        done()
    }
}
