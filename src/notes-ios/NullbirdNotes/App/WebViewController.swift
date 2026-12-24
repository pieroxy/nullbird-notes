import UIKit
import WebKit

/// A server's web app (see WebAppView), the whole screen, above the keyboard.
final class WebViewController: UIViewController, WebAppHost {
  let serverID: UUID
  weak var navigator: ServerNavigator?

  private let web: WebAppView
  private var webViewBottom: NSLayoutConstraint!

  init(server: ServerStore.Server, webApp: WebApp) {
    serverID = server.id
    web = WebAppView(server: server, webApp: webApp, platform: "ios", unlockReason: "Unlock your protected notes")
    super.init(nibName: nil, bundle: nil)
    web.host = self
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a storyboard")
  }

  override func loadView() {
    let webView = web.webView
    // The web app pads itself for the notch and the home indicator (env(safe-area-inset-*)).
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.isOpaque = false
    webView.backgroundColor = .systemBackground
    webView.translatesAutoresizingMaskIntoConstraints = false
    let container = UIView()
    container.backgroundColor = .systemBackground
    container.addSubview(webView)
    webViewBottom = webView.bottomAnchor.constraint(equalTo: container.bottomAnchor)
    NSLayoutConstraint.activate([
      webView.topAnchor.constraint(equalTo: container.topAnchor),
      webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
      webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
      webViewBottom,
    ])
    view = container
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    web.start()
    NotificationCenter.default.addObserver(self, selector: #selector(foreground), name: UIApplication.willEnterForegroundNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillChangeFrame), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
  }

  @objc private func foreground() {
    Task { await web.webApp.checkForUpdate() }
  }

  /// Like Android's adjustResize: the webview ends at the top of the keyboard, so the web app lays itself
  /// out in the space left instead of being covered.
  @objc private func keyboardWillChangeFrame(_ note: Notification) {
    guard let info = note.userInfo,
          let end = (info[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue,
          let screen = note.object as? UIScreen ?? view.window?.screen else { return }
    let keyboard = view.convert(end, from: screen.coordinateSpace)
    let bottom = view.bounds.maxY
    // A floating or undocked keyboard (iPad) doesn't reach the bottom: no room to make.
    let overlap = keyboard.maxY >= bottom ? max(0, bottom - keyboard.minY) : 0
    guard webViewBottom.constant != -overlap else { return }
    webViewBottom.constant = -overlap
    let duration = info[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25
    let curve = info[UIResponder.keyboardAnimationCurveUserInfoKey] as? UInt ?? 7
    UIView.animate(withDuration: duration, delay: 0, options: UIView.AnimationOptions(rawValue: curve << 16)) {
      self.view.layoutIfNeeded()
    }
  }

  // MARK: WebAppHost

  func addServer(done: @escaping (Bool) -> Void) {
    guard let navigator else { return done(false) }
    navigator.addServer(from: self, done: done)
  }

  func switchTo(_ id: UUID) {
    navigator?.switchTo(id)
  }

  func confirmRemoval(of id: UUID, done: @escaping (Bool) -> Void) {
    guard let navigator else { return done(false) }
    navigator.confirmRemoval(of: id, from: self, done: done)
  }

  func openOutside(_ url: URL) {
    UIApplication.shared.open(url)
  }
}
