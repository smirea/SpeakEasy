import Core
import Foundation
import Observation
import UIKit
import UserNotifications

/// This device's own switch for notifications, for every workspace. They start on, so only turning them off is remembered.
@Observable final class PushDevice: NSObject, UNUserNotificationCenterDelegate {
    private struct Enrollment: Equatable { var session: String?, spaces: Set<String> }

    private(set) var isOn = false
    @ObservationIgnored private var enrolled: Enrollment?
    @ObservationIgnored private var registration: [CheckedContinuation<String, any Error>] = []
    @ObservationIgnored var opened: (String) -> Void = { _ in }
    private static let offKey = "push-off"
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
        let next = Enrollment(session: api.token, spaces: Set(spaces.map(\.id)))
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
                let _: Empty = try await api.call("w/\(space.id)/push", ["apple": .string(token), "sandbox": .bool(isSandbox)] as JSON)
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
    /// Works without a connection. Apple then tells the server that this device is gone.
    func forget() {
        UIApplication.shared.unregisterForRemoteNotifications()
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

    // The server skips people who have the workspace in front of them, so what still arrives is worth showing.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let url = response.notification.request.content.userInfo["url"] as? String else { return }
        await MainActor.run { opened(url) }
    }
}
