import UIKit

/// The window: the setup until a server is set up, then the web app; the settings over it, from the
/// quick action.
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    self.window = window
    showRoot()
    window.makeKeyAndVisible()
    if connectionOptions.shortcutItem?.type == AppDelegate.settingsShortcut { showSettings() }
  }

  func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                   completionHandler: @escaping (Bool) -> Void) {
    let handled = shortcutItem.type == AppDelegate.settingsShortcut
    if handled { showSettings() }
    completionHandler(handled)
  }

  private func showRoot() {
    if let webApp = AppState.shared.webApp {
      window?.rootViewController = WebViewController(webApp: webApp)
    } else {
      let setup = SetupViewController()
      setup.onInstalled = { [weak self] in self?.showRoot() }
      window?.rootViewController = setup
    }
  }

  private func showSettings() {
    guard let root = window?.rootViewController, let webApp = AppState.shared.webApp, root.presentedViewController == nil else { return }
    let settings = SettingsViewController(webApp: webApp)
    settings.onServerForgotten = { [weak self] in
      root.dismiss(animated: true) { self?.showRoot() }
    }
    root.present(UINavigationController(rootViewController: settings), animated: true)
  }
}
