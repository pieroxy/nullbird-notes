import UIKit
import WebKit

/// The web app, in a webview at nullbird-notes://app/ (see SchemeHandler), told it's in the app
/// (see Bridge). Anything outside it opens in the browser.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
  private let webApp: WebApp
  private let handler: SchemeHandler
  private var webView: WKWebView!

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
      WKUserScript(source: Bridge.script(server: webApp.server), injectionTime: .atDocumentStart, forMainFrameOnly: true))
    webView = WKWebView(frame: .zero, configuration: config)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    // The web app pads itself for the notch and the home indicator (env(safe-area-inset-*)).
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.isOpaque = false
    webView.backgroundColor = .systemBackground
    #if DEBUG
    webView.isInspectable = true
    #endif
    view = webView
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    webView.load(URLRequest(url: Routes.start))
    Task { await webApp.checkForUpdate() }
    NotificationCenter.default.addObserver(self, selector: #selector(foreground), name: UIApplication.willEnterForegroundNotification, object: nil)
  }

  @objc private func foreground() {
    Task { await webApp.checkForUpdate() }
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
