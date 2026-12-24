import Foundation

/// The web app the webview runs, and its updates. The copy in use opens at once, offline too; a newer
/// build is downloaded in the background and kept ready. It's switched to when the page loads again:
/// after a server upgrade, the old page's API calls are refused (409), and the web app offers to
/// reload; on that reload, the new build is checked for, and downloaded first if needed.
actor WebApp {
  nonisolated let server: String
  nonisolated let routes: Routes
  private let store: WebAppStore
  private var current: WebAppCopy
  /// Downloaded, newer than `current`: used at the next page load.
  private var ready: WebAppCopy?
  private var check: Task<Void, Never>?

  init(installed: WebAppStore.Installed, store: WebAppStore) {
    server = installed.server
    routes = Routes(server: installed.server)
    current = installed.copy
    self.store = store
  }

  func currentCopy() -> WebAppCopy {
    current
  }

  /// Looks for a new build in the background, unless that's under way already.
  @discardableResult
  func checkForUpdate() -> Task<Void, Never> {
    if let check { return check }
    let task = Task { await self.runCheck() }
    check = task
    return task
  }

  /// The copy to load the page from, switching to a new build when there's one.
  ///
  /// - Parameter reload: whether the page was loaded before: then the new build is looked for first,
  ///   at the server (the download's timeouts bound the wait).
  func copyForPage(reload: Bool) async -> WebAppCopy {
    if reload { await checkForUpdate().value }
    if let ready {
      do {
        try store.use(server: server, copy: ready)
        current = ready
      } catch {
        // Kept on the copy in use.
      }
      self.ready = nil
    }
    return current
  }

  private func runCheck() async {
    defer { check = nil }
    do {
      let manifest = try await store.fetchManifest(server: server)
      if manifest.build == current.build {
        ready = nil
        return
      }
      if ready?.build == manifest.build { return }
      ready = try await store.download(server: server, manifest: manifest)
    } catch {
      // Offline, or the server's down: the copy in use stays.
    }
  }
}
