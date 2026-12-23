import Foundation
import Security

/// What the app keeps on this device between launches. Signing out erases all of it.
nonisolated enum Store {
    private static let folder: URL = {
        var url = URL.applicationSupportDirectory.appending(path: "speakeasy", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        return url
    }()
    /// Files of messages that are still on their way.
    static let files = folder.appending(path: "files", directoryHint: .isDirectory)
    private static let queue = DispatchQueue(label: "store", qos: .utility)
    private static func file(_ key: String) -> URL { folder.appending(path: escapedKey(key) + ".json") }
    private static func escapedKey(_ key: String) -> String { key.replacing("/", with: "_").replacing(":", with: "-") }

    static func read<Value: Decodable>(_ key: String, as: Value.Type = Value.self) -> Value? {
        queue.sync { try? Data(contentsOf: file(key)) }.flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
    }
    static func write(_ key: String, _ value: (some Encodable & Sendable)?) {
        queue.async { save(value, to: file(key)) }
    }
    private static func save(_ value: (some Encodable)?, to file: URL) {
        guard let value, let data = try? JSONEncoder().encode(value) else { return void(try? FileManager.default.removeItem(at: file)) }
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    /// Changes a saved list in place. An empty one leaves no file.
    static func update<Item: Codable & SendableMetatype>(_ key: String, _ change: @escaping @Sendable (inout [Item]) -> Void) {
        queue.async {
            var items = (try? Data(contentsOf: file(key))).flatMap { try? JSONDecoder().decode([Item].self, from: $0) } ?? []
            change(&items)
            save(items.isEmpty ? nil : items, to: file(key))
        }
    }
    /// Erases everything, or only what is kept under keys that name `id`.
    static func erase(naming id: String? = nil) {
        queue.sync {
            for file in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
            where id.map({ file.lastPathComponent.contains($0) }) ?? true { try? FileManager.default.removeItem(at: file) }
        }
    }
    private static func void(_: Void?) {}
}

/// The session token, readable once the phone has been unlocked after a restart.
nonisolated enum Keychain {
    enum Read: Sendable { case token(String), missing, unavailable(OSStatus) }

    private static var query: [CFString: Any] { [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "com.stefan.speakeasy", kSecAttrAccount: "session",
    ] }
    static func read() -> Read {
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query.merging([kSecReturnData: true]) { $1 } as CFDictionary, &result)
        if status == errSecSuccess, let data = result as? Data { return .token(String(decoding: data, as: UTF8.self)) }
        if status == errSecItemNotFound { return .missing }
        return .unavailable(status)
    }
    static var token: String? {
        get { if case .token(let saved) = read() { saved } else { nil } }
        set {
            SecItemDelete(query as CFDictionary)
            guard let newValue else { return }
            SecItemAdd(query.merging([
                kSecValueData: Data(newValue.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            ]) { $1 } as CFDictionary, nil)
        }
    }
}
