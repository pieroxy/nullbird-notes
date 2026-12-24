import Foundation

/// Where the webview's requests go. The web app runs at `nullbird-notes://app/`: the manifest's files
/// come from the copy on the device, and everything else (the API, the installed fonts) is passed on
/// to the server. The webview sees one origin, so the server's cookie, CSP and CORS rules work as they
/// do in a browser.
struct Routes: Sendable {
  static let scheme = "nullbird-notes"
  static let host = "app"
  static let start = URL(string: "nullbird-notes://app/")!

  enum Target: Equatable {
    /// A path in the manifest, `AppManifest.index` for the page itself.
    case local(String)
    case remote(URL)
  }

  /// As https://host[:port].
  let server: String

  /// - Returns: where `url` goes; nil if it isn't the app's.
  func target(for url: URL, method: String, copy: WebAppCopy) -> Target? {
    guard Self.isApp(url) else { return nil }
    let path = url.path.isEmpty ? "/" : url.path
    if method.uppercased() == "GET" {
      if Self.isPage(path) { return .local(AppManifest.index) }
      let relative = String(path.dropFirst())
      if copy.manifest.file(relative) != nil { return .local(relative) }
    }
    return serverURL(for: url).map(Target.remote)
  }

  /// - Returns: the same path and query on the server; nil if `url` isn't the app's.
  func serverURL(for url: URL) -> URL? {
    guard Self.isApp(url) else { return nil }
    let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath ?? url.path
    var remote = server + (path.isEmpty ? "/" : path)
    if let query = url.query { remote += "?" + query }
    return URL(string: remote)
  }

  /// Whether the webview shows this page: the web app's, and nothing else.
  static func isAppPage(_ url: URL) -> Bool {
    isApp(url) && isPage(url.path.isEmpty ? "/" : url.path)
  }

  private static func isApp(_ url: URL) -> Bool {
    url.scheme?.lowercased() == scheme && url.host?.lowercased() == host && url.port == nil && url.user == nil
  }

  private static func isPage(_ path: String) -> Bool {
    path == "/" || path == "/" + AppManifest.index
  }
}
