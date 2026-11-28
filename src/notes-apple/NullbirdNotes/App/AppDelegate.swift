import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  static let settingsShortcut = "net.pieroxy.notes.settings"

  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    // Long press on the app's icon: the way to the settings, the web app having the whole screen.
    application.shortcutItems = [
      UIApplicationShortcutItem(type: Self.settingsShortcut, localizedTitle: "Settings", localizedSubtitle: nil,
                                icon: UIApplicationShortcutIcon(systemImageName: "gearshape"), userInfo: nil),
    ]
    return true
  }

  func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession,
                   options: UIScene.ConnectionOptions) -> UISceneConfiguration {
    let config = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
    config.delegateClass = SceneDelegate.self
    return config
  }
}
