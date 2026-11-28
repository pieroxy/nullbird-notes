import Foundation

/// The headers passed between the webview and the server, through the app.
enum ProxyHeaders {
  /// Set by URLSession itself: the cookie from its own store, the encoding it decodes, the length of
  /// the body it sends. The origin and referrer are the app's, which the server has no use for.
  private static let notToServer: Set<String> = ["host", "cookie", "origin", "referer", "content-length", "accept-encoding", "connection"]
  /// URLSession has decoded the body already, and its length changed: the webview mustn't decode it
  /// again. The cookie stays in URLSession's store: the webview never needs it.
  private static let notToWebView: Set<String> = ["content-encoding", "content-length", "transfer-encoding", "connection", "set-cookie"]

  static func toServer(_ headers: [String: String]) -> [String: String] {
    headers.filter { !notToServer.contains($0.key.lowercased()) }
  }

  static func toWebView(_ headers: [AnyHashable: Any]) -> [String: String] {
    var out: [String: String] = [:]
    for (key, value) in headers {
      guard let name = key as? String, !notToWebView.contains(name.lowercased()) else { continue }
      out[name] = "\(value)"
    }
    return out
  }
}
