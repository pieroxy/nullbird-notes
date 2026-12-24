import Foundation
import WebKit

/// The servers, and their web apps, for every screen.
@MainActor
final class AppState {
  static let shared = AppState()

  let servers: ServerStore
  private var webApps: [UUID: WebApp] = [:]
  private var leftoversErased = false

  private init() {
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    servers = ServerStore(root: support.appendingPathComponent("webapp"), fetcher: URLSessionFetcher())
  }

  /// The server in use and its web app, or nil: no server set up yet.
  var active: (server: ServerStore.Server, webApp: WebApp)? {
    guard let server = servers.current(), let webApp = webApp(for: server.id) else { return nil }
    return (server, webApp)
  }

  /// One per server, whichever windows show it. Nil: not listed, or its copy can't be read.
  func webApp(for id: UUID) -> WebApp? {
    if let webApp = webApps[id] { return webApp }
    guard servers.server(id) != nil, let installed = servers.store(for: id).installed() else { return nil }
    let webApp = WebApp(installed: installed, store: servers.store(for: id))
    webApps[id] = webApp
    return webApp
  }

  /// Where the server's webview keeps the notes on the device, its settings and its tab's account:
  /// each server its own, so that they never mix (the page's origin, nullbird-notes://app, is the same
  /// for all).
  func dataStore(for server: ServerStore.Server) -> WKWebsiteDataStore {
    server.defaultDataStore ? .default() : WKWebsiteDataStore(forIdentifier: server.id)
  }

  /// Unlists the server, deletes its web app, its session cookie (kept by the proxy's URLSession) and
  /// its vault keys (see VaultKeychain).
  /// The one in use: the next one takes its place (see ServerStore.remove). Its webview data is left
  /// to `eraseData`, once no webview uses it.
  func remove(_ id: UUID) -> ServerStore.Server? {
    guard let server = servers.remove(id) else { return nil }
    webApps[id] = nil
    VaultKeychain.forget(server: server.url)
    if let url = URL(string: server.url) {
      for cookie in HTTPCookieStorage.shared.cookies(for: url) ?? [] { HTTPCookieStorage.shared.deleteCookie(cookie) }
    }
    return server
  }

  /// Deletes the notes the removed server left on the device. If its store is still in use (its
  /// webview not quite gone), `eraseLeftovers` deletes it later.
  func eraseData(of server: ServerStore.Server) async {
    if server.defaultDataStore {
      await eraseDefaultDataStore()
    } else {
      try? await WKWebsiteDataStore.remove(forIdentifier: server.id)
    }
  }

  /// The data stores of servers no longer listed: those `eraseData` couldn't delete. Once per launch,
  /// and only once a webview exists: before that, listing the data stores crashes WebKit.
  func eraseLeftovers() async {
    if leftoversErased { return }
    leftoversErased = true
    let listed = servers.servers()
    let ids = Set(listed.filter { !$0.defaultDataStore }.map(\.id))
    for id in await WKWebsiteDataStore.allDataStoreIdentifiers where !ids.contains(id) {
      try? await WKWebsiteDataStore.remove(forIdentifier: id)
    }
    if !listed.contains(where: \.defaultDataStore) { await eraseDefaultDataStore() }
  }

  private func eraseDefaultDataStore() async {
    let dataStore = WKWebsiteDataStore.default()
    await dataStore.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
  }
}
