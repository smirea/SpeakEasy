import Core
import Foundation

nonisolated struct Failure: LocalizedError {
    var message: String
    var status: Int
    var errorDescription: String? { message }
}

nonisolated extension Error {
    /// What to tell the person: the server's own words, or that the connection dropped.
    var text: String {
        (self as? Failure)?.message ?? "Connection interrupted. Please try again."
    }
    var isCancellation: Bool { self is CancellationError || (self as? URLError)?.code == .cancelled }
}

nonisolated struct Empty: Codable, Sendable {}

/// One person's connection to the server. The session token travels only in the header built here.
nonisolated struct API: Sendable {
    var token: String?
    /// Loads what nobody asked for yet, so it stays quiet in Low Data Mode.
    private var isAhead = false
    init(token: String?) { self.token = token }
    var ahead: API {
        var next = self
        next.isAhead = true
        return next
    }

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.waitsForConnectivity = false
        configuration.timeoutIntervalForRequest = 45
        return URLSession(configuration: configuration)
    }()
    private static let origin: String = {
        var url = AppEnvironment.apiURL.absoluteString
        while url.hasSuffix("/") { url.removeLast() }
        return url
    }()

    func request(_ path: String, method: String = "GET", headers: [String: String] = [:]) -> URLRequest {
        var request = URLRequest(url: URL(string: Self.origin + "/api/" + path)!)
        request.httpMethod = method
        request.allowsConstrainedNetworkAccess = !isAhead
        request.setValue(Self.origin, forHTTPHeaderField: "Origin")
        if let token { request.setValue("speakeasy_session=\(token)", forHTTPHeaderField: "Cookie") }
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        return request
    }

    /// Something the frame origins or the web app serve to anyone who knows its address. They never see the session.
    @concurrent func publicFile(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url)
        request.allowsConstrainedNetworkAccess = !isAhead
        return try await load(request).0
    }

    @concurrent func load(_ request: URLRequest, body: Data? = nil) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = if let body { try await Self.session.upload(for: request, from: body) } else { try await Self.session.data(for: request) }
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        guard (200..<300).contains(http.statusCode) else {
            struct Problem: Decodable { var error: String? }
            let problem = try? JSONDecoder().decode(Problem.self, from: data)
            throw Failure(message: problem?.error ?? "Couldn’t reach the workspace. Try again.", status: http.statusCode)
        }
        return (data, http)
    }

    @concurrent func call<Output: Decodable & Sendable>(_ path: String, _ body: (any Encodable & Sendable)? = nil, method: String? = nil,
                                                        headers: [String: String] = [:]) async throws -> Output {
        var request = request(path, method: method ?? (body == nil ? "GET" : "POST"), headers: headers)
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let (data, response) = try await load(request, body: body.map { try JSONEncoder().encode($0) })
        if response.statusCode == 204 || Output.self == Empty.self { return try JSONDecoder().decode(Output.self, from: Data("{}".utf8)) }
        return try JSONDecoder().decode(Output.self, from: data)
    }

    /// A form with JSON or text fields followed by files, for messages with attachments and custom emoji.
    @concurrent func upload<Output: Decodable & Sendable>(_ path: String, fields: [String: String], files: [Attachment]) async throws -> Output {
        let boundary = "speakeasy-" + UUID().uuidString
        var request = request(path, method: "POST")
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 180
        var body = Data()
        for (name, value) in fields {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".utf8))
        }
        for file in files {
            let name = file.name.replacing("\"", with: "%22").replacing("\r", with: " ").replacing("\n", with: " ")
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(name)\"\r\nContent-Type: \(file.type)\r\n\r\n".utf8))
            body.append(try Data(contentsOf: file.url))
            body.append(Data("\r\n".utf8))
        }
        body.append(Data("--\(boundary)--\r\n".utf8))
        return try JSONDecoder().decode(Output.self, from: try await load(request, body: body).0)
    }

    func socket(_ path: String) -> URLSessionWebSocketTask {
        var request = request(path)
        request.url = URL(string: request.url!.absoluteString.replacing(/^http/, with: "ws"))
        let task = Self.session.webSocketTask(with: request)
        // A first sync carries the recent history of every channel.
        task.maximumMessageSize = 64 * 1024 * 1024
        return task
    }
}

/// A JSON object whose fields are decided where it is sent.
nonisolated enum JSON: Encodable, Sendable, ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByBooleanLiteral, ExpressibleByNilLiteral {
    case string(String), int(Int), double(Double), bool(Bool), null, array([JSON]), object([String: JSON])
    init(stringLiteral value: String) { self = .string(value) }
    init(integerLiteral value: Int) { self = .int(value) }
    init(booleanLiteral value: Bool) { self = .bool(value) }
    init(nilLiteral: ()) { self = .null }
    var string: String? { if case .string(let value) = self { value } else { nil } }
    init(_ value: String?) { self = value.map(JSON.string) ?? .null }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .int(let value): try container.encode(value)
        case .double(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .null: try container.encodeNil()
        case .array(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        }
    }
    var text: String { (try? JSONEncoder().encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? "{}" }
}

nonisolated func escaped(_ value: String) -> String {
    var allowed = CharacterSet.alphanumerics
    allowed.insert(charactersIn: "-_.~")
    return value.addingPercentEncoding(withAllowedCharacters: allowed) ?? value
}
