import Core
import Feedback
import SwiftUI
import UserNotifications

@main
struct SpeakEasyApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    @Environment(\.scenePhase) private var phase

    init() {
        Telemetry.start()
        Feedback.enable()
        Feedback.pinned = ["ProcrastiMate"]
        Feedback.procrastimateProject = "Feedback"
        Feedback.procrastimateSection = "SpeakEasy"
        let account = AppDelegate.account
        Feedback.context("Session") { (api: AppEnvironment.apiURL.absoluteString, phase: account.phase, workspace: account.room?.space.slug) }
        Feedback.context("Navigation") { (place: account.navigator?.shownPlace, companion: account.navigator?.companion, compact: account.navigator?.isCompact) }
        Feedback.context("Workspace") {
            (connected: account.room?.isConnected, revision: account.room?.state.seq, messages: account.room?.messages.count, huddle: account.room?.huddle.channel)
        }
    }

    var body: some Scene {
        WindowGroup {
            RootView(account: AppDelegate.account)
                .themed()
                .task { await AppDelegate.account.start() }
                .onChange(of: phase, initial: true) { AppDelegate.account.setActive(phase == .active) }
                .onOpenURL { AppDelegate.account.open($0) }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    static let account = Account()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let push = Self.account.push
        // Set before launch ends, or the notification that opened the app is lost.
        UNUserNotificationCenter.current().delegate = push
        push.opened = { Self.account.open(path: $0) }
        return true
    }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        Self.account.push.registered(.success(token))
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
        Self.account.push.registered(.failure(error))
    }
}

struct RootView: View {
    let account: Account
    @Environment(\.theme) private var theme

    var body: some View {
        ZStack {
            theme.surface.ignoresSafeArea()
            if account.phase == .loading {
                Image("Mark").resizable().scaledToFit().frame(width: 72).accessibilityLabel("SpeakEasy")
            } else if let room = account.room, let navigator = account.navigator {
                WorkspaceView(account: account, room: room, navigator: navigator).id(ObjectIdentifier(room)).transition(.opacity)
            } else { WelcomeView(account: account).transition(.opacity) }
        }
        .animation(Motion.settle, value: account.phase)
        .animation(Motion.settle, value: account.room.map(ObjectIdentifier.init))
        .modifier(AppBadge(account: account))
        .feedback(self)
    }
}

/// Recounts the app icon when something arrives, is read or is muted, and when the app opens.
private struct AppBadge: ViewModifier {
    let account: Account
    @Environment(\.scenePhase) private var phase

    private struct Cause: Equatable { var isOn: Bool, isActive: Bool, unread: [String: Int], preferences: Preferences? }
    func body(content: Content) -> some View {
        let state = account.room?.state
        let unread = Dictionary((state?.channels ?? []).map { ($0.id, $0.unread) }) { $1 }
        content.task(id: Cause(isOn: account.push.isOn, isActive: phase == .active, unread: unread, preferences: state?.preferences)) {
            // A choice is shown before the server has it, and messages come in bursts.
            guard (try? await Task.sleep(for: .milliseconds(500))) != nil else { return }
            await account.push.updateBadge(api: account.api)
        }
    }
}
