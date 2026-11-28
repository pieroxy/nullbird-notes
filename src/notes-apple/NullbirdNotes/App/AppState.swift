import Foundation
import WebKit

/// The store and the web app in use, for every screen.
@MainActor
final class AppState {
  static let shared = AppState()

  let store: WebAppStore
  private var current: WebApp?

  private init() {
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    store = WebAppStore(root: support.appendingPathComponent("webapp"), fetcher: URLSessionFetcher())
  }

  /// The web app in use, or nil: no server set up yet.
  var webApp: WebApp? {
    if current == nil, let installed = store.installed() {
      current = WebApp(installed: installed, store: store)
    }
    return current
  }

  /// Installs `copy` for `server`, in place of what was there.
  func install(server: String, copy: WebAppCopy) throws {
    try store.use(server: server, copy: copy)
    current = nil
  }

  /// Forgets the server: its web app, the webview's data (notes on the device), and the session
  /// cookie, kept by the proxy's URLSession.
  func forgetServer() async {
    let dataStore = WKWebsiteDataStore.default()
    await dataStore.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
    HTTPCookieStorage.shared.removeCookies(since: .distantPast)
    URLCache.shared.removeAllCachedResponses()
    store.clear()
    current = nil
  }
}
