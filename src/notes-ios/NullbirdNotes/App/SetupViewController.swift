import UIKit

/// Asks for the server's address, checks it's a Notes server, and downloads its web app: the first
/// server, which the app then shows, or another one, added to the list (in a sheet, with Cancel).
final class SetupViewController: UIViewController, UITextFieldDelegate {
  /// Called once the server is added (true), or the sheet cancelled (false).
  var onFinished: ((Bool) -> Void)?

  private let adding: Bool
  private let setup = ServerSetup()

  private let address = UITextField()
  private let connect = UIButton(configuration: .filled())
  private let spinner = UIActivityIndicatorView(style: .medium)
  private let status = UILabel()

  init(adding: Bool) {
    self.adding = adding
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("Not from a storyboard")
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    if adding {
      title = "Add a server"
      navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .cancel, primaryAction: UIAction { [weak self] _ in self?.cancel() })
    }

    let icon = UIImageView(image: UIImage(named: "Logo"))
    icon.contentMode = .scaleAspectFit
    icon.layer.cornerRadius = 20
    icon.clipsToBounds = true
    icon.widthAnchor.constraint(equalToConstant: 96).isActive = true
    icon.heightAnchor.constraint(equalToConstant: 96).isActive = true

    let title = UILabel()
    title.text = "Nullbird Notes"
    title.font = .preferredFont(forTextStyle: .title1)
    title.adjustsFontForContentSizeCategory = true

    let intro = UILabel()
    intro.text = adding ? "Enter the address of another Notes server. Each one keeps its own notes on this device."
      : "Enter the address of your Notes server."
    intro.font = .preferredFont(forTextStyle: .body)
    intro.textColor = .secondaryLabel
    intro.numberOfLines = 0
    intro.textAlignment = .center

    address.placeholder = "notes.example.com"
    address.borderStyle = .roundedRect
    address.keyboardType = .URL
    address.textContentType = .URL
    address.autocapitalizationType = .none
    address.autocorrectionType = .no
    address.spellCheckingType = .no
    address.returnKeyType = .go
    address.clearButtonMode = .whileEditing
    address.delegate = self

    connect.configuration?.title = adding ? "Add" : "Connect"
    connect.addAction(UIAction { [weak self] _ in self?.start() }, for: .primaryActionTriggered)

    status.numberOfLines = 0
    status.textAlignment = .center
    status.font = .preferredFont(forTextStyle: .callout)
    status.adjustsFontForContentSizeCategory = true

    let stack = UIStackView(arrangedSubviews: [icon, title, intro, address, connect, spinner, status])
    stack.axis = .vertical
    stack.alignment = .center
    stack.spacing = 16
    stack.setCustomSpacing(8, after: title)
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    let guide = view.readableContentGuide
    let centered = stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor)
    centered.priority = .defaultLow
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
      // Centered, and moved up by the keyboard.
      centered,
      stack.bottomAnchor.constraint(lessThanOrEqualTo: view.keyboardLayoutGuide.topAnchor, constant: -16),
      stack.topAnchor.constraint(greaterThanOrEqualTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
      address.widthAnchor.constraint(equalTo: stack.widthAnchor),
      connect.widthAnchor.constraint(equalTo: stack.widthAnchor),
      status.widthAnchor.constraint(equalTo: stack.widthAnchor),
    ])
  }

  func textFieldShouldReturn(_ textField: UITextField) -> Bool {
    start()
    return false
  }

  private func start() {
    let kept = setup.start(address: address.text ?? "", makeCurrent: !adding) { [weak self] status in
      switch status {
      case .working(let message): self?.show(message, working: true)
      case .failed(let message): self?.show(message, working: false)
      case .added: self?.onFinished?(true)
      }
    }
    if let kept { address.text = kept }
  }

  private func cancel() {
    setup.cancel()
    onFinished?(false)
  }

  private func show(_ message: String, working: Bool) {
    status.text = message
    working ? spinner.startAnimating() : spinner.stopAnimating()
    connect.isEnabled = !working
    address.isEnabled = !working
  }
}
