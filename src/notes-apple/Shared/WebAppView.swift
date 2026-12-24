import Foundation
import WebKit

/// What a server's webview asks of the screen around it: the server list's changes, and the links
/// out of the app.
@MainActor
protocol WebAppHost: AnyObject {
  /// The setup screen: `done` says whether a server was added.
  func addServer(done: @escaping (Bool) -> Void)
  /// Shows that server's web app.
  func switchTo(_ id: UUID)
  /// Asks the user, then removes the server. `done` says whether it was removed.
  func confirmRemoval(of id: UUID, done: @escaping (Bool) -> Void)
  /// In the browser, or the app that handles it (mailto:…).
  func openOutside(_ url: URL)
}

/// A server's web app, in a webview at nullbird-notes://app/ (see SchemeHandler) with the server's
/// own data store (see AppState), told it's in the app (see Bridge), and answering its calls (see
/// BridgeCall). Anything outside it goes to the host.
@MainActor
final class WebAppView: NSObject, WKNavigationDelegate, WKUIDelegate {
  let server: ServerStore.Server
  let webApp: WebApp
  let webView: WKWebView
  weak var host: WebAppHost?

  private let handler: SchemeHandler
  /// The biometrics prompt's text: iOS shows it as is, macOS after "<app> is trying to".
  private let unlockReason: String

  /// - Parameter platform: as Bridge.script takes it.
  init(server: ServerStore.Server, webApp: WebApp, platform: String, unlockReason: String) {
    self.server = server
    self.webApp = webApp
    self.unlockReason = unlockReason
    handler = SchemeHandler(webApp: webApp)
    let config = WKWebViewConfiguration()
    config.websiteDataStore = AppState.shared.dataStore(for: server)
    config.setURLSchemeHandler(handler, forURLScheme: Routes.scheme)
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    config.userContentController.addUserScript(
      WKUserScript(source: Bridge.script(platform: platform, server: webApp.server, version: version), injectionTime: .atDocumentStart,
                   forMainFrameOnly: true))
    webView = WKWebView(frame: .zero, configuration: config)
    super.init()
    config.userContentController.addScriptMessageHandler(ScriptCalls(self), contentWorld: .page, name: Bridge.handlerName)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    #if DEBUG
    webView.isInspectable = true
    #endif
  }

  deinit {
    handler.invalidate()
  }

  /// Loads the page, and looks for a new build of the web app.
  func start() {
    webView.load(URLRequest(url: Routes.start))
    Task { await webApp.checkForUpdate() }
    Task { await AppState.shared.eraseLeftovers() }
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

  /// target=_blank links and window.open: out of the app.
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
               for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = navigationAction.request.url { openOutside(url) }
    return nil
  }

  /// A published note's link (/p/…) is on the app's address, but it's the server's page: shown there.
  private func openOutside(_ url: URL) {
    let target = webApp.routes.serverURL(for: url) ?? url
    guard ["https", "http", "mailto", "tel"].contains(target.scheme?.lowercased() ?? "") else { return }
    host?.openOutside(target)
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
      reply(Bridge.serverList(servers.servers(), current: server.id), nil)
    case .addServer:
      guard let host else { return reply(false, nil) }
      host.addServer { added in reply(added, nil) }
    case .switchServer(let url):
      guard let target = servers.server(url: url) else { return reply(nil, "No such server.") }
      reply(true, nil)
      // Answered first: this page may go away.
      if target.id != server.id { DispatchQueue.main.async { [weak self] in self?.host?.switchTo(target.id) } }
    case .removeServer(let url):
      guard let target = servers.server(url: url), let host else { return reply(nil, "No such server.") }
      host.confirmRemoval(of: target.id) { removed in reply(removed, nil) }
    case .reportAccounts(let accounts):
      servers.setAccounts(server.id, accounts)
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
      let reason = unlockReason
      Task.detached {
        let loaded = VaultKeychain.load(server: server, account: account, reason: reason)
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
}

/// The message handler: the webview's configuration keeps it, so it keeps its view weakly.
private final class ScriptCalls: NSObject, WKScriptMessageHandlerWithReply {
  private weak var view: WebAppView?

  init(_ view: WebAppView) {
    self.view = view
  }

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                             replyHandler: @escaping (Any?, String?) -> Void) {
    Task { @MainActor in
      guard let view else { return replyHandler(nil, "Gone.") }
      view.receive(message, reply: replyHandler)
    }
  }
}
