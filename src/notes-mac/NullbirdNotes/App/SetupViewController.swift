import AppKit

/// Asks for the server's address and adds it (see ServerSetup): the first server, in a window of its
/// own, or another one, in a sheet with Cancel.
@MainActor
final class SetupViewController: NSViewController {
  /// Called once the server is added (true), or the sheet cancelled (false).
  var onFinished: ((Bool) -> Void)?

  private let adding: Bool
  private let setup = ServerSetup()

  private let address = NSTextField()
  private let connect = NSButton()
  private let spinner = NSProgressIndicator()
  private let status = NSTextField(wrappingLabelWithString: "")

  init(adding: Bool) {
    self.adding = adding
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a nib")
  }

  override func loadView() {
    let icon = NSImageView(image: NSImage(named: "Logo") ?? NSImage())
    icon.imageScaling = .scaleProportionallyUpOrDown
    icon.wantsLayer = true
    icon.layer?.cornerRadius = 16
    icon.layer?.masksToBounds = true

    let title = NSTextField(labelWithString: adding ? "Add a server" : "Nullbird Notes")
    title.font = .systemFont(ofSize: 22, weight: .semibold)

    let intro = NSTextField(wrappingLabelWithString: adding
      ? "Enter the address of another Notes server. Each one keeps its own notes on this Mac."
      : "Enter the address of your Notes server.")
    intro.alignment = .center
    intro.textColor = .secondaryLabelColor

    address.placeholderString = "notes.example.com"

    connect.title = adding ? "Add" : "Connect"
    connect.bezelStyle = .push
    connect.keyEquivalent = "\r"
    connect.target = self
    connect.action = #selector(start)

    spinner.style = .spinning
    spinner.controlSize = .small
    spinner.isDisplayedWhenStopped = false

    status.alignment = .center

    var buttons: [NSView] = [connect]
    if adding {
      let cancel = NSButton(title: "Cancel", target: self, action: #selector(cancel))
      cancel.keyEquivalent = "\u{1b}"
      buttons.insert(cancel, at: 0)
    }
    let row = NSStackView(views: buttons + [spinner])
    row.spacing = 8

    let stack = NSStackView(views: [icon, title, intro, address, row, status])
    stack.orientation = .vertical
    stack.alignment = .centerX
    stack.spacing = 14
    stack.edgeInsets = NSEdgeInsets(top: 32, left: 40, bottom: 28, right: 40)
    stack.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      stack.widthAnchor.constraint(equalToConstant: 420),
      icon.widthAnchor.constraint(equalToConstant: 80),
      icon.heightAnchor.constraint(equalToConstant: 80),
      address.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -80),
      intro.widthAnchor.constraint(equalTo: address.widthAnchor),
      status.widthAnchor.constraint(equalTo: address.widthAnchor),
    ])
    view = stack
  }

  override func viewDidAppear() {
    super.viewDidAppear()
    view.window?.makeFirstResponder(address)
  }

  @objc private func start() {
    let kept = setup.start(address: address.stringValue, makeCurrent: !adding) { [weak self] status in
      switch status {
      case .working(let message): self?.show(message, working: true)
      case .failed(let message): self?.show(message, working: false)
      case .added: self?.onFinished?(true)
      }
    }
    if let kept { address.stringValue = kept }
  }

  @objc private func cancel() {
    setup.cancel()
    onFinished?(false)
  }

  private func show(_ message: String, working: Bool) {
    status.stringValue = message
    working ? spinner.startAnimation(nil) : spinner.stopAnimation(nil)
    connect.isEnabled = !working
    address.isEnabled = !working
  }
}
