import Foundation

/// The server's address as the user types it, made into the form the app and the web app use:
/// `https://host[:port]`, with no path and no trailing slash (see Platform.ts in the web app).
enum ServerAddress {
  enum Problem: Error, Equatable, LocalizedError {
    case empty, invalid, notHttps

    var errorDescription: String? {
      switch self {
      case .empty: return "Enter your server's address."
      case .invalid: return "This isn't a valid address."
      case .notHttps: return "Only https:// addresses are allowed."
      }
    }
  }

  /// - Returns: `input` as https://host[:port]: https:// added when no scheme is given, any path,
  ///   query or fragment removed, the host in lowercase, port 443 left out.
  static func normalize(_ input: String) throws -> String {
    var text = input.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { throw Problem.empty }
    if !text.contains("://") { text = "https://" + text }
    guard let components = URLComponents(string: text), let scheme = components.scheme?.lowercased() else { throw Problem.invalid }
    guard scheme == "https" else { throw Problem.notHttps }
    guard var host = components.host?.lowercased(), !host.isEmpty, components.user == nil, components.password == nil else {
      throw Problem.invalid
    }
    if host.contains(":") && !host.hasPrefix("[") { host = "[" + host + "]" }
    let port = components.port
    return "https://" + host + (port == nil || port == 443 ? "" : ":\(port!)")
  }
}
