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
    private static let queue = DispatchQueue(label: "store", qos: .utility)
    private static func file(_ key: String) -> URL { folder.appending(path: escapedKey(key) + ".json") }
    private static func escapedKey(_ key: String) -> String { key.replacing("/", with: "_").replacing(":", with: "-") }

    static func read<Value: Decodable>(_ key: String, as: Value.Type = Value.self) -> Value? {
        queue.sync { try? Data(contentsOf: file(key)) }.flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
    }
    static func write(_ key: String, _ value: (some Encodable & Sendable)?) {
        queue.async {
            guard let value, let data = try? JSONEncoder().encode(value) else { return void(try? FileManager.default.removeItem(at: file(key))) }
            try? data.write(to: file(key), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }
    static func erase() {
        queue.sync {
            for file in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
                try? FileManager.default.removeItem(at: file)
            }
        }
    }
    private static func void(_: Void?) {}
}

/// The session token, readable once the phone has been unlocked after a restart.
nonisolated enum Keychain {
    private static var query: [CFString: Any] { [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "com.stefan.speakeasy", kSecAttrAccount: "session",
    ] }
    static var token: String? {
        get {
            var result: CFTypeRef?
            let status = SecItemCopyMatching(query.merging([kSecReturnData: true]) { $1 } as CFDictionary, &result)
            return status == errSecSuccess ? (result as? Data).map { String(decoding: $0, as: UTF8.self) } : nil
        }
        set {
            SecItemDelete(query as CFDictionary)
            guard let newValue else { return }
            SecItemAdd(query.merging([
                kSecValueData: Data(newValue.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            ]) { $1 } as CFDictionary, nil)
        }
    }
}
