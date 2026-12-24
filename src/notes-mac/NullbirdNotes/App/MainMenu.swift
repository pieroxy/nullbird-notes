import AppKit

/// The menu bar. The Edit menu is what gets ⌘C, ⌘V, ⌘Z… to the webview: AppKit sends them down the
/// responder chain from its items. AppKit adds Dictation and Emoji & Symbols to it, and the windows
/// to the Window menu.
@MainActor
enum MainMenu {
  static func build(target: AppDelegate) -> NSMenu {
    let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "Nullbird Notes"
    let bar = NSMenu()

    let app = submenu(of: bar, title: name)
    app.addItem(withTitle: "About " + name, action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(item("Settings…", #selector(AppDelegate.showSettings(_:)), ",", target: target))
    app.addItem(.separator())
    let services = NSMenu()
    app.addItem(withTitle: "Services", action: nil, keyEquivalent: "").submenu = services
    NSApp.servicesMenu = services
    app.addItem(.separator())
    app.addItem(withTitle: "Hide " + name, action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
      .keyEquivalentModifierMask = [.command, .option]
    app.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Quit " + name, action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

    let file = submenu(of: bar, title: "File")
    ServersMenu.refresh(target: target)
    file.addItem(withTitle: "Open Server", action: nil, keyEquivalent: "").submenu = ServersMenu.menu
    file.addItem(item("Add Server…", #selector(AppDelegate.addServerFromMenu(_:)), "", target: target))
    file.addItem(.separator())
    file.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

    let edit = submenu(of: bar, title: "Edit")
    edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
    edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
    edit.addItem(.separator())
    edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "Paste and Match Style", action: #selector(NSTextView.pasteAsPlainText(_:)), keyEquivalent: "V")
      .keyEquivalentModifierMask = [.command, .option, .shift]
    edit.addItem(withTitle: "Delete", action: #selector(NSText.delete(_:)), keyEquivalent: "")
    edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

    let window = submenu(of: bar, title: "Window")
    window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    window.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    window.addItem(.separator())
    window.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
    NSApp.windowsMenu = window

    return bar
  }

  private static func submenu(of bar: NSMenu, title: String) -> NSMenu {
    let menu = NSMenu(title: title)
    bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = menu
    return menu
  }

  private static func item(_ title: String, _ action: Selector, _ key: String, target: AnyObject) -> NSMenuItem {
    let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
    item.target = target
    return item
  }
}

/// File › Open Server: the servers, the first nine with ⌘1…⌘9. Filled again when they change.
@MainActor
enum ServersMenu {
  static let menu = NSMenu(title: "Open Server")

  static func refresh(target: AppDelegate) {
    menu.removeAllItems()
    for (index, server) in AppState.shared.servers.servers().enumerated() {
      let item = NSMenuItem(title: ServerName.of(server.url), action: #selector(AppDelegate.openServerFromMenu(_:)),
                            keyEquivalent: index < 9 ? String(index + 1) : "")
      item.target = target
      item.representedObject = server.id
      menu.addItem(item)
    }
  }
}
