import UIKit
import WebKit

/// The web app, in a webview at nullbird-notes://app/ (see SchemeHandler), told it's in the app
/// (see Bridge). Anything outside it opens in the browser.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
  private let webApp: WebApp
  private let handler: SchemeHandler
  private var webView: WKWebView!
  private var webViewBottom: NSLayoutConstraint!

  init(webApp: WebApp) {
    self.webApp = webApp
    handler = SchemeHandler(webApp: webApp)
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a storyboard")
  }

  deinit {
    handler.invalidate()
  }

  override func loadView() {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .default()
    config.setURLSchemeHandler(handler, forURLScheme: Routes.scheme)
    config.userContentController.addUserScript(
      WKUserScript(source: Bridge.script(server: webApp.server, mac: ProcessInfo.processInfo.isiOSAppOnMac), injectionTime: .atDocumentStart, forMainFrameOnly: true))
    webView = WebView(frame: .zero, configuration: config)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    // The web app pads itself for the notch and the home indicator (env(safe-area-inset-*)).
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.isOpaque = false
    webView.backgroundColor = .systemBackground
    #if DEBUG
    webView.isInspectable = true
    #endif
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
    webView.load(URLRequest(url: Routes.start))
    Task { await webApp.checkForUpdate() }
    NotificationCenter.default.addObserver(self, selector: #selector(foreground), name: UIApplication.willEnterForegroundNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillChangeFrame), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
  }

  @objc private func foreground() {
    Task { await webApp.checkForUpdate() }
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

  // MARK: WKNavigationDelegate

  func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
               decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
    if Routes.isAppPage(url) || url.absoluteString == "about:blank" { return decisionHandler(.allow) }
    // Subresources of the app's page aren't navigations: what's left is a link out of it.
    if navigationAction.targetFrame?.isMainFrame == false && url.scheme == Routes.scheme { return decisionHandler(.allow) }
    openOutside(url)
    decisionHandler(.cancel)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    webView.load(URLRequest(url: Routes.start))
  }

  // MARK: WKUIDelegate

  /// target=_blank links and window.open: in the browser.
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
               for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = navigationAction.request.url { openOutside(url) }
    return nil
  }

  /// A published note's link (/p/…) is on the app's address, but it's the server's page: shown there.
  private func openOutside(_ url: URL) {
    let target = webApp.routes.serverURL(for: url) ?? url
    guard ["https", "http", "mailto", "tel"].contains(target.scheme?.lowercased() ?? "") else { return }
    UIApplication.shared.open(target)
  }
}

/// On a Mac, UIKit shows the iPad's shortcuts bar, empty, at the bottom while a field has the focus,
/// once WebKit has given it buttons. WebKit's content view, the focused one, asks the webview for it.
private final class WebView: WKWebView {
  private let noShortcuts = NoShortcuts()

  override var inputAssistantItem: UITextInputAssistantItem {
    ProcessInfo.processInfo.isiOSAppOnMac ? noShortcuts : super.inputAssistantItem
  }
}

/// Without buttons, whatever WebKit sets: UIKit then shows no shortcuts bar.
private final class NoShortcuts: UITextInputAssistantItem {
  override var leadingBarButtonGroups: [UIBarButtonItemGroup] {
    get { [] }
    set {}
  }

  override var trailingBarButtonGroups: [UIBarButtonItemGroup] {
    get { [] }
    set {}
  }
}
