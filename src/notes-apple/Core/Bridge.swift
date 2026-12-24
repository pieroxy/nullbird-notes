import Foundation

/// Tells the web app it's in an Apple app: `window.NullbirdNative` (see Platform.ts in the web app),
/// run by the webview before the page's own script (a WKUserScript, which the CSP doesn't apply to).
///
/// Its `call(name, args)` asks the app for something (see `BridgeCall`), and returns a Promise of the
/// answer. Here it posts to the `nullbird` message handler; Android's defines the same function over
/// its own interface, so the web app sees one bridge.
enum Bridge {
  /// The message handler's name: `window.webkit.messageHandlers.nullbird`.
  static let handlerName = "nullbird"

  /// `platform`: "ios" or "macos". `version`: the app's own (its CFBundleShortVersionString), shown with
  /// the web app's.
  static func script(platform: String, server: String, version: String) -> String {
    """
    (function () {
      var handler = window.webkit.messageHandlers.\(handlerName);
      window.NullbirdNative = Object.freeze({
        platform: \(quote(platform)),
        serverUrl: \(quote(server)),
        appVersion: \(quote(version)),
        call: function (name, args) { return handler.postMessage({ name: name, args: args === undefined ? null : args }); }
      });
    })();

    """
  }

  /// The answer to `servers`: each server, as the web app reads it (see NativeServers.ts).
  static func serverList(_ servers: [ServerStore.Server], current: UUID?) -> [[String: Any]] {
    servers.map { ["url": $0.url, "accounts": $0.accounts, "current": $0.id == current] }
  }

  /// A JavaScript string literal: the server's address, checked already, or the app's version, escaped anyway.
  private static func quote(_ text: String) -> String {
    var out = "\""
    for scalar in text.unicodeScalars {
      switch scalar {
      case "\"", "\\", "/": out += "\\" + String(scalar)
      case _ where scalar.value < 0x20 || scalar.value == 0x2028 || scalar.value == 0x2029:
        out += String(format: "\\u%04x", scalar.value)
      default: out.unicodeScalars.append(scalar)
      }
    }
    return out + "\""
  }
}

/// What the web app asks of the app, through `NullbirdNative.call` (see Bridge): checked, since the
/// message comes from a page.
enum BridgeCall: Equatable {
  /// The servers in the app, the one in use marked.
  case servers
  /// The app's screen to add one: answers whether it was added (false: cancelled).
  case addServer
  /// To the server at this address: the app shows it in place of this page.
  case switchServer(url: String)
  /// Asks the user first: answers whether it was removed.
  case removeServer(url: String)
  /// The accounts logged in on the page's server, for the app to show next to it.
  case reportAccounts([String])
  /// The biometrics the device unlocks with: "faceid", "touchid", "opticid", or null for none.
  case biometrics
  /// The vault's data key of this account on the page's server, to keep behind the biometrics.
  case vaultKeySave(account: String, key: Data)
  /// That key, after the biometrics: `{ key }` in base64, or `{ error }`: "cancelled", or "gone"
  /// (none kept, or invalidated by a face or finger enrolled since).
  case vaultKeyLoad(account: String)
  case vaultKeyForget(account: String)

  struct Invalid: Error, Equatable, CustomStringConvertible {
    let description: String
  }

  static let maxAccounts = 100
  /// The vault's data key: AES-256.
  static let vaultKeyBytes = 32

  /// - Parameter body: the message, as WebKit hands it over: `{ name, args }`.
  /// - Throws: `Invalid` if it isn't a call, or its arguments aren't as they should be.
  static func parse(_ body: Any) throws -> BridgeCall {
    guard let message = body as? [String: Any], let name = message["name"] as? String else { throw Invalid(description: "Not a call.") }
    let args = message["args"] as? [String: Any]
    switch name {
    case "servers": return .servers
    case "addServer": return .addServer
    case "switchServer", "removeServer":
      guard let url = args?["url"] as? String, (try? ServerAddress.normalize(url)) == url else {
        throw Invalid(description: "\(name): not a server's address.")
      }
      return name == "switchServer" ? .switchServer(url: url) : .removeServer(url: url)
    case "reportAccounts":
      guard let list = args?["accounts"] as? [Any], list.count <= maxAccounts else { throw Invalid(description: "reportAccounts: no list.") }
      let accounts = list.compactMap { $0 as? String }.filter(isUsername)
      guard accounts.count == list.count else { throw Invalid(description: "reportAccounts: not usernames.") }
      return .reportAccounts(accounts)
    case "biometrics": return .biometrics
    case "vaultKeySave", "vaultKeyLoad", "vaultKeyForget":
      guard let account = args?["account"] as? String, isUsername(account) else { throw Invalid(description: "\(name): not a username.") }
      if name == "vaultKeyLoad" { return .vaultKeyLoad(account: account) }
      if name == "vaultKeyForget" { return .vaultKeyForget(account: account) }
      guard let text = args?["key"] as? String, let key = Data(base64Encoded: text), key.count == vaultKeyBytes else {
        throw Invalid(description: "vaultKeySave: not a key.")
      }
      return .vaultKeySave(account: account, key: key)
    default:
      throw Invalid(description: "Unknown call.")
    }
  }

  /// As the server allows them: [a-z0-9][a-z0-9._-]{0,63}.
  static func isUsername(_ text: String) -> Bool {
    let scalars = Array(text.unicodeScalars)
    guard (1...64).contains(scalars.count) else { return false }
    let alnum: (Unicode.Scalar) -> Bool = { ("a"..."z").contains($0) || ("0"..."9").contains($0) }
    return alnum(scalars[0]) && scalars.dropFirst().allSatisfy { alnum($0) || $0 == "." || $0 == "_" || $0 == "-" }
  }
}
