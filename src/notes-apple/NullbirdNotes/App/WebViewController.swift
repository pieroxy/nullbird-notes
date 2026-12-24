import UIKit
import WebKit

/// A server's web app, in a webview at nullbird-notes://app/ (see SchemeHandler) with the server's
/// own data store (see AppState), told it's in the app (see Bridge), and answering its calls (see
/// BridgeCall). Anything outside it opens in the browser.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
  let serverID: UUID
  weak var navigator: ServerNavigator?

  private let server: ServerStore.Server
  private let webApp: WebApp
  private let handler: SchemeHandler
  private var webView: WKWebView!
  private var webViewBottom: NSLayoutConstraint!

  init(server: ServerStore.Server, webApp: WebApp) {
    self.server = server
    serverID = server.id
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
    config.websiteDataStore = AppState.shared.dataStore(for: server)
    config.setURLSchemeHandler(handler, forURLScheme: Routes.scheme)
    config.userContentController.addScriptMessageHandler(ScriptCalls(self), contentWorld: .page, name: Bridge.handlerName)
    config.userContentController.addUserScript(
      WKUserScript(source: Bridge.script(server: webApp.server, version: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""), injectionTime: .atDocumentStart, forMainFrameOnly: true))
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
    Task { await AppState.shared.eraseLeftovers() }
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

  // MARK: The web app's calls (see BridgeCall)

  /// Only the app's own page, in this webview's main frame: no other frame or origin is answered.
  fileprivate func receive(_ message: WKScriptMessage, reply: @escaping (Any?, String?) -> Void) {
    let origin = message.frameInfo.securityOrigin
    guard message.webView === webView, message.frameInfo.isMainFrame, origin.protocol == Routes.scheme, origin.host == Routes.host else {
      return reply(nil, "Not allowed.")
    }
    let call: BridgeCall
    do {
      call = try BridgeCall.parse(message.body)
    } catch {
      return reply(nil, String(describing: error))
    }
    let servers = AppState.shared.servers
    switch call {
    case .servers:
      reply(Bridge.serverList(servers.servers(), current: serverID), nil)
    case .addServer:
      guard let navigator else { return reply(false, nil) }
      navigator.addServer(from: self) { added in reply(added, nil) }
    case .switchServer(let url):
      guard let target = servers.server(url: url) else { return reply(nil, "No such server.") }
      reply(true, nil)
      // Answered first: this page goes away.
      if target.id != serverID { DispatchQueue.main.async { [weak self] in self?.navigator?.switchTo(target.id) } }
    case .removeServer(let url):
      guard let target = servers.server(url: url), let navigator else { return reply(nil, "No such server.") }
      navigator.confirmRemoval(of: target.id, from: self) { removed in reply(removed, nil) }
    case .reportAccounts(let accounts):
      servers.setAccounts(serverID, accounts)
      reply(nil, nil)
    case .biometrics:
      reply(VaultKeychain.biometry() ?? NSNull(), nil)
    case .vaultKeySave(let account, let key):
      do {
        try VaultKeychain.save(key, server: server.url, account: account)
        reply(true, nil)
      } catch {
        reply(nil, "The key couldn't be kept: \(error.localizedDescription)")
      }
    case .vaultKeyLoad(let account):
      let server = server.url
      Task.detached {
        let loaded = VaultKeychain.load(server: server, account: account, reason: "Unlock your protected notes")
        await MainActor.run {
          switch loaded {
          case .key(let key): reply(["key": key.base64EncodedString()], nil)
          case .cancelled: reply(["error": "cancelled"], nil)
          case .gone: reply(["error": "gone"], nil)
          }
        }
      }
    case .vaultKeyForget(let account):
      VaultKeychain.forget(server: server.url, account: account)
      reply(true, nil)
    }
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

/// The message handler: the webview's configuration keeps it, so it keeps its controller weakly.
private final class ScriptCalls: NSObject, WKScriptMessageHandlerWithReply {
  private weak var controller: WebViewController?

  init(_ controller: WebViewController) {
    self.controller = controller
  }

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                             replyHandler: @escaping (Any?, String?) -> Void) {
    Task { @MainActor in
      guard let controller else { return replyHandler(nil, "Gone.") }
      controller.receive(message, reply: replyHandler)
    }
  }
}
