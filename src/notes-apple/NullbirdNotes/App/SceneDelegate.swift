import UIKit

/// What the screens ask of the window about the servers: from the web app (see WebViewController)
/// or the native settings.
@MainActor
protocol ServerNavigator: AnyObject {
  /// Shows the server's web app in place of the one shown.
  func switchTo(_ id: UUID)
  /// Asks the user, then removes the server. `done` says whether it was removed.
  func confirmRemoval(of id: UUID, from presenter: UIViewController, done: @escaping (Bool) -> Void)
  /// The setup screen, as a sheet over `presenter`. `done` says whether a server was added.
  func addServer(from presenter: UIViewController, done: @escaping (Bool) -> Void)
}

/// The window: the setup until a server is set up, then the web app of the one in use; the settings
/// over it, from the quick action.
final class SceneDelegate: UIResponder, UIWindowSceneDelegate, ServerNavigator {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    self.window = window
    showRoot()
    window.makeKeyAndVisible()
    if connectionOptions.shortcutItem?.type == AppDelegate.settingsShortcut { showSettings() }
    Task { await AppState.shared.eraseLeftovers() }
  }

  func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                   completionHandler: @escaping (Bool) -> Void) {
    let handled = shortcutItem.type == AppDelegate.settingsShortcut
    if handled { showSettings() }
    completionHandler(handled)
  }

  private func showRoot() {
    if let active = AppState.shared.active {
      let web = WebViewController(server: active.server, webApp: active.webApp)
      web.navigator = self
      window?.rootViewController = web
    } else {
      let setup = SetupViewController(adding: false)
      setup.onFinished = { [weak self] _ in self?.showRoot() }
      window?.rootViewController = setup
    }
  }

  /// Anything presented over the root closed first: it would be left over the new one.
  private func replaceRoot() {
    guard let root = window?.rootViewController else { return showRoot() }
    if root.presentedViewController != nil {
      root.dismiss(animated: true) { [weak self] in self?.showRoot() }
    } else {
      showRoot()
    }
  }

  private func showSettings() {
    guard let root = window?.rootViewController, root.presentedViewController == nil, !AppState.shared.servers.servers().isEmpty else { return }
    let settings = SettingsViewController()
    settings.navigator = self
    root.present(UINavigationController(rootViewController: settings), animated: true)
  }

  // MARK: ServerNavigator

  func switchTo(_ id: UUID) {
    guard AppState.shared.servers.setCurrent(id) else { return }
    replaceRoot()
  }

  func confirmRemoval(of id: UUID, from presenter: UIViewController, done: @escaping (Bool) -> Void) {
    guard let server = AppState.shared.servers.server(id) else { return done(false) }
    let alert = UIAlertController(
      title: "Remove " + ServerName.of(server.url) + "?",
      message: "Its notes will be removed from this device, and you'll be logged out of it. Changes not yet synced with the server will be lost.",
      preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done(false) })
    alert.addAction(UIAlertAction(title: "Remove", style: .destructive) { [weak self] _ in
      self?.remove(id)
      done(true)
    })
    presenter.present(alert, animated: true)
  }

  private func remove(_ id: UUID) {
    let shown = (window?.rootViewController as? WebViewController)?.serverID == id
    guard let removed = AppState.shared.remove(id) else { return }
    // Its webview goes first: its data store can't be deleted while it's in use.
    if shown { replaceRoot() }
    Task { @MainActor in
      if shown { try? await Task.sleep(nanoseconds: 1_000_000_000) }
      await AppState.shared.eraseData(of: removed)
    }
  }

  func addServer(from presenter: UIViewController, done: @escaping (Bool) -> Void) {
    let setup = SetupViewController(adding: true)
    let sheet = UINavigationController(rootViewController: setup)
    // Closed with Cancel only: a swipe would leave a download running.
    sheet.isModalInPresentation = true
    setup.onFinished = { added in
      presenter.dismiss(animated: true) { done(added) }
    }
    presenter.present(sheet, animated: true)
  }
}

/// A server as shown to the user: its address without https://.
enum ServerName {
  static func of(_ url: String) -> String {
    url.hasPrefix("https://") ? String(url.dropFirst("https://".count)) : url
  }
}
