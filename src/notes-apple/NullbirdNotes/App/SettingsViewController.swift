import UIKit

/// The servers: switching to one, removing one, adding one. Opened from the app's quick action (long
/// press on its icon), the way out when a server's page won't open; the web app's Settings › Servers
/// does the same.
final class SettingsViewController: UITableViewController {
  weak var navigator: ServerNavigator?

  private var servers: [ServerStore.Server] = []
  private var currentID: UUID?
  private var build = ""

  init() {
    super.init(style: .insetGrouped)
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a storyboard")
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    title = "Settings"
    navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak self] _ in
      self?.dismiss(animated: true)
    })
    reload()
    if let webApp = AppState.shared.active?.webApp {
      Task { @MainActor in
        build = (await webApp.currentCopy()).build
        tableView.reloadData()
      }
    }
  }

  private func reload() {
    servers = AppState.shared.servers.servers()
    currentID = AppState.shared.servers.current()?.id
    tableView.reloadData()
  }

  // MARK: Table: the servers, then "Add a server"

  override func numberOfSections(in tableView: UITableView) -> Int {
    1
  }

  override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
    servers.count + 1
  }

  override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
    "Servers"
  }

  override func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? {
    let help = "Each server keeps its own notes on this device. Swipe one to remove it."
    return build.isEmpty ? help : help + "\n\nVersion " + build
  }

  override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
    let cell = UITableViewCell(style: .subtitle, reuseIdentifier: nil)
    var content = cell.defaultContentConfiguration()
    if indexPath.row == servers.count {
      content.text = "Add a server"
      content.textProperties.color = .tintColor
      content.image = UIImage(systemName: "plus")
    } else {
      let server = servers[indexPath.row]
      content.text = ServerName.of(server.url)
      content.secondaryText = server.accounts.isEmpty ? "Not logged in" : server.accounts.joined(separator: ", ")
      content.secondaryTextProperties.color = .secondaryLabel
      cell.accessoryType = server.id == currentID ? .checkmark : .none
    }
    cell.contentConfiguration = content
    return cell
  }

  override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
    tableView.deselectRow(at: indexPath, animated: true)
    if indexPath.row == servers.count {
      navigator?.addServer(from: self) { [weak self] _ in self?.reload() }
    } else if servers[indexPath.row].id != currentID {
      navigator?.switchTo(servers[indexPath.row].id)
    }
  }

  override func tableView(_ tableView: UITableView, trailingSwipeActionsConfigurationForRowAt indexPath: IndexPath) -> UISwipeActionsConfiguration? {
    guard indexPath.row < servers.count else { return nil }
    let id = servers[indexPath.row].id
    let remove = UIContextualAction(style: .destructive, title: "Remove") { [weak self] _, _, finished in
      guard let self, let navigator else { return finished(false) }
      navigator.confirmRemoval(of: id, from: self) { [weak self] removed in
        finished(removed)
        self?.reload()
      }
    }
    return UISwipeActionsConfiguration(actions: [remove])
  }
}
