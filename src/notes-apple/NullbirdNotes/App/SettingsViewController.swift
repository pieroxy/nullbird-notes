import UIKit

/// The server in use, and changing it. Opened from the app's quick action (long press on its icon).
final class SettingsViewController: UIViewController {
  /// Called once the server is forgotten: the app goes back to its setup.
  var onServerForgotten: (() -> Void)?

  private let webApp: WebApp

  init(webApp: WebApp) {
    self.webApp = webApp
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a storyboard")
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    title = "Settings"
    view.backgroundColor = .systemGroupedBackground
    navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak self] _ in
      self?.dismiss(animated: true)
    })

    let caption = UILabel()
    caption.text = "Server"
    caption.font = .preferredFont(forTextStyle: .caption1)
    caption.textColor = .secondaryLabel

    let server = UILabel()
    server.text = webApp.server
    server.font = .preferredFont(forTextStyle: .body)
    server.numberOfLines = 0

    let build = UILabel()
    build.font = .preferredFont(forTextStyle: .caption1)
    build.textColor = .secondaryLabel
    Task { @MainActor in build.text = "Version " + (await webApp.currentCopy()).build }

    var changeStyle = UIButton.Configuration.plain()
    changeStyle.title = "Change server"
    changeStyle.baseForegroundColor = .systemRed
    let change = UIButton(configuration: changeStyle)
    change.addAction(UIAction { [weak self] _ in self?.confirmChange() }, for: .primaryActionTriggered)

    let stack = UIStackView(arrangedSubviews: [caption, server, build, change])
    stack.axis = .vertical
    stack.alignment = .leading
    stack.spacing = 4
    stack.setCustomSpacing(24, after: build)
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    let guide = view.readableContentGuide
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
      stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 24),
    ])
  }

  private func confirmChange() {
    let alert = UIAlertController(
      title: "Change server?",
      message: "Your notes on this device will be removed, and you'll be logged out. Changes not yet synced with the server will be lost.",
      preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
    alert.addAction(UIAlertAction(title: "Change server", style: .destructive) { [weak self] _ in
      Task { @MainActor in
        await AppState.shared.forgetServer()
        self?.onServerForgotten?()
      }
    })
    present(alert, animated: true)
  }
}
