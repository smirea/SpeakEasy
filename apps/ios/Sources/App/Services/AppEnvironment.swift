import Foundation

enum AppEnvironment {
    /// The Worker that serves the API. Every other address derives from it.
    nonisolated static let apiURL: URL = {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "API_URL") as? String,
              let url = URL(string: value),
              let scheme = url.scheme, ["http", "https"].contains(scheme),
              url.host != nil else {
            fatalError("Missing API_URL. Run env-manager gen --local and build with Xcode or the run launcher.")
        }
        return url
    }()

    /// Local servers take consecutive ports from the web app's. See the root `.env`.
    private nonisolated static func local(_ offset: Int, host: String? = nil) -> URL? {
        guard apiURL.scheme == "http", let port = (Bundle.main.object(forInfoDictionaryKey: "WEB_PORT") as? String).flatMap(Int.init) else { return nil }
        return URL(string: "http://\(host ?? apiURL.host()!):\(port + offset)")
    }
    private nonisolated static func production(_ host: String) -> URL {
        URL(string: "https://" + apiURL.host()!.replacingOccurrences(of: "speakeasy.", with: host + "."))!
    }
    /// Where shared links and invitations point.
    nonisolated static let webURL = local(0) ?? apiURL
    /// Cards and artifacts run on their own origins, so their scripts can't reach the workspace.
    nonisolated static let cardURL = local(2, host: "localhost") ?? production("speakeasy-pages")
    nonisolated static let artifactURL = local(3, host: "localhost") ?? production("speakeasy-artifacts")

    /// Public DSN of Sentry project `speakeasy-ios` in org `self-uo7`.
    nonisolated static let sentryDSN = "https://84e2e88a2eeb89c1b1c2aa597b663a9c@o4512270794817536.ingest.us.sentry.io/4512651359551488"
}
