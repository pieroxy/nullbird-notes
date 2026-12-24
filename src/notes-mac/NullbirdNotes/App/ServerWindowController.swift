import AppKit

/// A server's window: its web app (see WebAppView), titled with its address, where it was last left.
@MainActor
final class ServerWindowController: NSWindowController, WebAppHost {
  let serverID: UUID

  private let web: WebAppView
  private unowned let app: AppDelegate

  init(server: ServerStore.Server, webApp: WebApp, app: AppDelegate) {
    serverID = server.id
    self.app = app
    web = WebAppView(server: server, webApp: webApp, platform: "macos", unlockReason: "unlock your protected notes")
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = ServerName.of(server.url)
    window.minSize = NSSize(width: 480, height: 400)
    window.contentView = web.webView
    window.isReleasedWhenClosed = false
    window.center()
    // After center(): a saved frame wins.
    window.setFrameAutosaveName("server " + server.id.uuidString)
    super.init(window: window)
    web.host = self
    web.start()
    NotificationCenter.default.addObserver(self, selector: #selector(activated), name: NSApplication.didBecomeActiveNotification, object: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a nib")
  }

  @objc private func activated() {
    Task { await web.webApp.checkForUpdate() }
  }

  // MARK: WebAppHost

  func addServer(done: @escaping (Bool) -> Void) {
    app.addServer(over: window, done: done)
  }

  /// In its own window: this one stays.
  func switchTo(_ id: UUID) {
    app.open(id)
  }

  func confirmRemoval(of id: UUID, done: @escaping (Bool) -> Void) {
    app.confirmRemoval(of: id, over: window, done: done)
  }

  func openOutside(_ url: URL) {
    NSWorkspace.shared.open(url)
  }
}
