import Foundation
import LocalAuthentication
import Security

/// The vault's data keys (see BridgeCall.vaultKeySave), one per server and account, in the Keychain
/// behind the biometrics enrolled now: on this device only, never backed up, and deleted by iOS when
/// a face or finger is enrolled or removed. Reading one is what shows the prompt. In the data protection
/// keychain, which macOS needs for the biometrics (iOS has no other).
enum VaultKeychain {
  private static let service = "net.pieroxy.notes.vault-key"

  enum Loaded {
    case key(Data)
    case cancelled
    /// None kept, or invalidated.
    case gone
  }

  /// "faceid", "touchid", "opticid", or nil: none enrolled.
  static func biometry() -> String? {
    let context = LAContext()
    guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return nil }
    switch context.biometryType {
    case .faceID: return "faceid"
    case .touchID: return "touchid"
    case .opticID: return "opticid"
    default: return nil
    }
  }

  /// Replaces the one kept, if any.
  static func save(_ key: Data, server: String, account: String) throws {
    var error: Unmanaged<CFError>?
    guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, &error) else {
      throw error!.takeRetainedValue() as Error
    }
    forget(server: server, account: account)
    var item = query(server: server, account: account)
    item[kSecValueData as String] = key
    item[kSecAttrAccessControl as String] = access
    let status = SecItemAdd(item as CFDictionary, nil)
    guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
  }

  /// Blocks while the prompt is shown: not on the main thread.
  static func load(server: String, account: String, reason: String) -> Loaded {
    let context = LAContext()
    context.localizedReason = reason
    // No passcode instead: the web app offers the password.
    context.localizedFallbackTitle = ""
    var item = query(server: server, account: account)
    item[kSecReturnData as String] = true
    item[kSecMatchLimit as String] = kSecMatchLimitOne
    item[kSecUseAuthenticationContext as String] = context
    var result: CFTypeRef?
    switch SecItemCopyMatching(item as CFDictionary, &result) {
    case errSecSuccess:
      guard let key = result as? Data, key.count == BridgeCall.vaultKeyBytes else { return .gone }
      return .key(key)
    // Failed or locked out too: the web app's password is the way back, the key stays.
    case errSecUserCanceled, errSecAuthFailed, errSecInteractionNotAllowed: return .cancelled
    default: return .gone
    }
  }

  static func forget(server: String, account: String) {
    SecItemDelete(query(server: server, account: account) as CFDictionary)
  }

  /// Every account's, once the server is removed.
  static func forget(server: String) {
    SecItemDelete([
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrLabel as String: server,
      kSecUseDataProtectionKeychain as String: true,
    ] as CFDictionary)
  }

  private static func query(server: String, account: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: server + " " + account,
      kSecAttrLabel as String: server,
      kSecUseDataProtectionKeychain as String: true,
    ]
  }
}
