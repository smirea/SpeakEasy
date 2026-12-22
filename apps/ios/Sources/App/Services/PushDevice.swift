import Foundation
import Observation
import UIKit
import UserNotifications

/// This phone's subscription to a workspace's notifications. Apple's token can change, so it is sent again at every launch.
@Observable final class PushDevice: NSObject, UNUserNotificationCenterDelegate {
    @ObservationIgnored private var registration: [CheckedContinuation<String, any Error>] = []
    @ObservationIgnored var opened: (String) -> Void = { _ in }
    #if DEBUG
    private let isSandbox = true
    #else
    private let isSandbox = false
    #endif

    private func key(_ room: Room) -> String { "push:\(room.space.id)" }
    func isOn(for room: Room) -> Bool { Store.read(key(room), as: String.self) != nil }

    func add(to room: Room) async throws {
        guard try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) else {
            throw Failure(message: "Allow notifications for SpeakEasy in Settings first.", status: 0)
        }
        try await subscribe(room)
    }
    private func subscribe(_ room: Room) async throws {
        let token = try await withCheckedThrowingContinuation {
            registration.append($0)
            if registration.count == 1 { UIApplication.shared.registerForRemoteNotifications() }
        }
        let _: Empty = try await room.call("push", ["apple": .string(token), "sandbox": .bool(isSandbox)])
        Store.write(key(room), token)
    }
    func remove(from room: Room) async throws {
        guard let token = Store.read(key(room), as: String.self) else { return }
        let _: Empty = try await room.call("push", ["endpoint": .string("apple:" + token)], method: "DELETE")
        Store.write(key(room), String?.none)
    }
    func renew(for room: Room) {
        guard isOn(for: room) else { return }
        Task { try? await subscribe(room) }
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
