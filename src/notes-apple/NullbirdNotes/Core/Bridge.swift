import Foundation

/// Tells the web app it's in the iOS app: `window.NullbirdNative` (see Platform.ts in the web app),
/// run by the webview before the page's own script (a WKUserScript, which the CSP doesn't apply to).
enum Bridge {
  /// `version`: the app's own (its CFBundleShortVersionString), shown with the web app's.
  static func script(server: String, version: String) -> String {
    "window.NullbirdNative = Object.freeze({ platform: \"ios\", serverUrl: \(quote(server)), appVersion: \(quote(version)) });\n"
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
