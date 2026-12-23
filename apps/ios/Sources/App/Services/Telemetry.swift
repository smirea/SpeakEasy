import Core
import Foundation
@preconcurrency import Sentry

/// The app's only use of Sentry. Until `start` runs (Release device builds only), the SDK ignores every call, so
/// callers never check whether reporting is on.
enum Telemetry {
    /// Call first thing at launch, so crashes and hangs during boot are still reported.
    static func start() {
        #if !DEBUG && !targetEnvironment(simulator)
        guard !AppEnvironment.sentryDSN.isEmpty, !isTestRun else { return }
        SentrySDK.start { options in
            options.dsn = AppEnvironment.sentryDSN
            options.environment = "production"
            options.sendDefaultPii = true
            // Errors and hangs only (matching web/worker), while still propagating `sentry-trace` to the Worker.
            options.tracesSampleRate = 0
            options.tracePropagationTargets = [AppEnvironment.apiURL.host() ?? ""]
            // Catch noticeable UI stalls and boot freezes, not only the SDK's 2 s default.
            options.enableAppHangTracking = true
            options.appHangTimeoutInterval = 0.5
            options.attachScreenshot = true
            options.attachViewHierarchy = true
            options.enableUserInteractionTracing = false
            options.beforeBreadcrumb = { breadcrumb in
                // Keep OAuth codes and invite tokens out of HTTP breadcrumbs.
                if let urlString = breadcrumb.data?["url"] as? String,
                   var components = URLComponents(string: urlString),
                   components.path.hasPrefix("/api/account/") {
                    components.query = nil
                    components.fragment = nil
                    breadcrumb.data?["url"] = components.string
                }
                return breadcrumb
            }
        }
        #endif
    }

    private static var isTestRun: Bool { ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil }

    static func identify(_ identity: Identity?) {
        guard let identity else {
            SentrySDK.setUser(nil)
            return
        }
        let user = User(userId: identity.id)
        user.email = identity.email
        user.username = identity.name
        SentrySDK.setUser(user)
    }

    nonisolated static func breadcrumb(_ category: String, _ message: String, data: [String: Any] = [:]) {
        let crumb = Breadcrumb(level: .info, category: category)
        crumb.message = message
        for (key, value) in data { crumb.setData(value: value, key: key) }
        SentrySDK.addBreadcrumb(crumb)
    }

    /// Captures unexpected failures (decoding, script exceptions, server bugs), ignoring cancellations and offline drops.
    nonisolated static func capture(_ error: any Error, context: String, data: [String: Any] = [:]) {
        guard !isExpectedNetworkDrop(error) else { return }
        SentrySDK.capture(error: error) { scope in
            scope.setTag(value: context, key: "context")
            if !data.isEmpty { scope.setExtras(data) }
        }
    }

    nonisolated static func capture(message: String, context: String, data: [String: Any] = [:]) {
        SentrySDK.capture(message: message) { scope in
            scope.setTag(value: context, key: "context")
            if !data.isEmpty { scope.setExtras(data) }
        }
    }

    private nonisolated static func isExpectedNetworkDrop(_ error: any Error) -> Bool {
        if error.isCancellation { return true }
        if let failure = error as? Failure, failure.status < 500 { return true }
        guard let urlError = error as? URLError else { return false }
        let offlineCodes: Set<URLError.Code> = [
            .notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotFindHost,
            .cannotConnectToHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff, .callIsActive, .cancelled,
        ]
        return offlineCodes.contains(urlError.code)
    }
}
