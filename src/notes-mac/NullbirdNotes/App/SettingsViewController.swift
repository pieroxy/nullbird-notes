import AppKit

/// The servers: opening one's window, adding one, removing one. The web app's Settings › Servers does
/// the same.
@MainActor
final class SettingsViewController: NSViewController, NSTableViewDataSource, NSTableViewDelegate {
  private unowned let app: AppDelegate
  private var servers: [ServerStore.Server] = []

  private let table = NSTableView()
  private let status = NSTextField(labelWithString: "")

  init(app: AppDelegate) {
    self.app = app
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a nib")
  }

  override func loadView() {
    let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("server"))
    table.addTableColumn(column)
    table.headerView = nil
    table.rowHeight = 40
    table.style = .inset
    table.dataSource = self
    table.delegate = self
    table.target = self
    table.doubleAction = #selector(openSelected)

    let scroll = NSScrollView()
    scroll.documentView = table
    scroll.hasVerticalScroller = true
    scroll.borderType = .bezelBorder

    let title = NSTextField(labelWithString: "Servers")
    title.font = .boldSystemFont(ofSize: NSFont.systemFontSize)
    let help = NSTextField(wrappingLabelWithString: "Each server keeps its own notes on this Mac, and opens in its own window.")
    help.textColor = .secondaryLabelColor
    status.textColor = .secondaryLabelColor

    let open = NSButton(title: "Open", target: self, action: #selector(openSelected))
    let add = NSButton(title: "Add…", target: self, action: #selector(add))
    let remove = NSButton(title: "Remove…", target: self, action: #selector(removeSelected))
    let buttons = NSStackView(views: [add, remove, NSView(), status, open])
    buttons.spacing = 8

    let stack = NSStackView(views: [title, scroll, buttons, help])
    stack.orientation = .vertical
    stack.alignment = .leading
    stack.spacing = 10
    stack.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
    NSLayoutConstraint.activate([
      stack.widthAnchor.constraint(equalToConstant: 460),
      scroll.heightAnchor.constraint(equalToConstant: 200),
      scroll.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -40),
      buttons.widthAnchor.constraint(equalTo: scroll.widthAnchor),
      help.widthAnchor.constraint(equalTo: scroll.widthAnchor),
    ])
    view = stack
  }

  func reload() {
    servers = AppState.shared.servers.servers()
    status.stringValue = ""
    table.reloadData()
  }

  // MARK: Table

  func numberOfRows(in tableView: NSTableView) -> Int {
    servers.count
  }

  func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
    let server = servers[row]
    let name = NSTextField(labelWithString: ServerName.of(server.url))
    let accounts = NSTextField(labelWithString: server.accounts.isEmpty ? "Not logged in" : server.accounts.joined(separator: ", "))
    accounts.textColor = .secondaryLabelColor
    accounts.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
    let cell = NSStackView(views: [name, accounts])
    cell.orientation = .vertical
    cell.alignment = .leading
    cell.spacing = 2
    return cell
  }

  func tableViewSelectionDidChange(_ notification: Notification) {
    status.stringValue = ""
  }

  // MARK: Actions

  /// The selected server, or nil, said in the status line.
  private func selected() -> ServerStore.Server? {
    guard servers.indices.contains(table.selectedRow) else {
      status.stringValue = "Select a server first."
      return nil
    }
    return servers[table.selectedRow]
  }

  @objc private func openSelected() {
    guard let server = selected() else { return }
    app.open(server.id)
  }

  @objc private func add() {
    app.addServer(over: view.window) { [weak self] _ in self?.reload() }
  }

  @objc private func removeSelected() {
    guard let server = selected() else { return }
    app.confirmRemoval(of: server.id, over: view.window) { [weak self] _ in self?.reload() }
  }
}
