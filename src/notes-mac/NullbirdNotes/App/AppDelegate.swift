import AppKit

/// The windows: one per server opened (see ServerWindowController), the setup until a server is set up,
/// and the settings. The servers' windows open again at the next launch.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
  /// The servers whose windows were open at quit, frontmost first.
  private static let openKey = "openServers"

  private var windows: [UUID: ServerWindowController] = [:]
  private var setupWindow: NSWindow?
  private var settings: NSWindowController?

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.mainMenu = MainMenu.build(target: self)
    let servers = AppState.shared.servers
    let saved = (UserDefaults.standard.stringArray(forKey: Self.openKey) ?? []).compactMap(UUID.init(uuidString:))
    let toOpen = saved.filter { servers.server($0) != nil }
    if toOpen.isEmpty {
      showDefault()
    } else {
      // Backmost first, so that the frontmost ends in front.
      for id in toOpen.reversed() { open(id) }
    }
  }

  func applicationWillTerminate(_ notification: Notification) {
    let open = NSApp.orderedWindows.compactMap { ($0.windowController as? ServerWindowController)?.serverID }
    UserDefaults.standard.set(open.map(\.uuidString), forKey: Self.openKey)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    false
  }

  /// A click on the Dock icon with no window open.
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    if !flag { showDefault() }
    return true
  }

  /// The server last used, or the setup when there's none.
  private func showDefault() {
    if let current = AppState.shared.servers.current() {
      open(current.id)
    } else {
      showSetup()
    }
  }

  // MARK: Servers' windows

  /// Its window brought to the front, opened if needed.
  func open(_ id: UUID) {
    if let window = windows[id] {
      window.showWindow(nil)
      return
    }
    guard let server = AppState.shared.servers.server(id), let webApp = AppState.shared.webApp(for: id) else { return }
    let controller = ServerWindowController(server: server, webApp: webApp, app: self)
    controller.window?.delegate = self
    windows[id] = controller
    controller.showWindow(nil)
  }

  func windowDidBecomeKey(_ notification: Notification) {
    guard let controller = (notification.object as? NSWindow)?.windowController as? ServerWindowController else { return }
    AppState.shared.servers.setCurrent(controller.serverID)
  }

  func windowWillClose(_ notification: Notification) {
    guard let controller = (notification.object as? NSWindow)?.windowController as? ServerWindowController else { return }
    windows[controller.serverID] = nil
  }

  // MARK: Adding and removing servers

  /// The first server, in a window of its own: its window opens once it's added.
  private func showSetup() {
    if let setupWindow { return setupWindow.makeKeyAndOrderFront(nil) }
    let setup = SetupViewController(adding: false)
    let window = NSWindow(contentViewController: setup)
    window.title = "Nullbird Notes"
    window.styleMask = [.titled, .closable, .miniaturizable]
    setup.onFinished = { [weak self] _ in
      guard let self else { return }
      ServersMenu.refresh(target: self)
      self.setupWindow?.close()
      self.setupWindow = nil
      self.showDefault()
    }
    window.isReleasedWhenClosed = false
    window.center()
    setupWindow = window
    window.makeKeyAndOrderFront(nil)
  }

  /// The setup, as a sheet over `window`. `done` says whether a server was added.
  func addServer(over window: NSWindow?, done: @escaping (Bool) -> Void) {
    guard let window else {
      showSetup()
      return done(false)
    }
    let setup = SetupViewController(adding: true)
    let sheet = NSWindow(contentViewController: setup)
    setup.onFinished = { [weak self] added in
      window.endSheet(sheet)
      if let self { ServersMenu.refresh(target: self) }
      done(added)
    }
    window.beginSheet(sheet)
  }

  /// Asks the user, then removes the server and closes its window. `done` says whether it was removed.
  func confirmRemoval(of id: UUID, over window: NSWindow?, done: @escaping (Bool) -> Void) {
    guard let server = AppState.shared.servers.server(id) else { return done(false) }
    let alert = NSAlert()
    alert.messageText = "Remove " + ServerName.of(server.url) + "?"
    alert.informativeText = "Its notes will be removed from this Mac, and you'll be logged out of it. Changes not yet synced with the server will be lost."
    alert.addButton(withTitle: "Remove").hasDestructiveAction = true
    alert.addButton(withTitle: "Cancel")
    let answered: (NSApplication.ModalResponse) -> Void = { [weak self] response in
      guard response == .alertFirstButtonReturn else { return done(false) }
      self?.remove(id)
      done(true)
    }
    if let window { alert.beginSheetModal(for: window, completionHandler: answered) } else { answered(alert.runModal()) }
  }

  private func remove(_ id: UUID) {
    let window = windows.removeValue(forKey: id)
    guard let removed = AppState.shared.remove(id) else { return }
    // Its webview goes first: its data store can't be deleted while it's in use.
    window?.close()
    Task { @MainActor in
      if window != nil { try? await Task.sleep(nanoseconds: 1_000_000_000) }
      await AppState.shared.eraseData(of: removed)
    }
    ServersMenu.refresh(target: self)
    (settings?.contentViewController as? SettingsViewController)?.reload()
    if AppState.shared.servers.servers().isEmpty {
      settings?.close()
      showSetup()
    }
  }

  // MARK: Menu actions

  @objc func showSettings(_ sender: Any?) {
    guard !AppState.shared.servers.servers().isEmpty else { return showSetup() }
    if settings == nil {
      let controller = SettingsViewController(app: self)
      let window = NSWindow(contentViewController: controller)
      window.title = "Settings"
      window.styleMask = [.titled, .closable]
      window.isReleasedWhenClosed = false
      window.center()
      settings = NSWindowController(window: window)
    }
    (settings?.contentViewController as? SettingsViewController)?.reload()
    settings?.showWindow(nil)
  }

  @objc func addServerFromMenu(_ sender: Any?) {
    guard !AppState.shared.servers.servers().isEmpty else { return showSetup() }
    addServer(over: NSApp.keyWindow ?? NSApp.mainWindow) { [weak self] _ in
      (self?.settings?.contentViewController as? SettingsViewController)?.reload()
    }
  }

  @objc func openServerFromMenu(_ sender: NSMenuItem) {
    guard let id = sender.representedObject as? UUID else { return }
    open(id)
  }
}
