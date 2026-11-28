import UIKit

/// Asks for the server's address, checks it's a Notes server, and downloads its web app.
final class SetupViewController: UIViewController, UITextFieldDelegate {
  /// Called once the web app is installed.
  var onInstalled: (() -> Void)?

  private let address = UITextField()
  private let connect = UIButton(configuration: .filled())
  private let spinner = UIActivityIndicatorView(style: .medium)
  private let status = UILabel()

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground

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
    intro.text = "Enter the address of your Notes server."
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

    connect.configuration?.title = "Connect"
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
    let server: String
    do {
      server = try ServerAddress.normalize(address.text ?? "")
    } catch {
      return show(error.localizedDescription, working: false)
    }
    address.text = server
    show("Connecting…", working: true)
    let state = AppState.shared
    Task { @MainActor in
      do {
        let manifest = try await state.store.fetchManifest(server: server)
        show("Downloading the app…", working: true)
        let copy = try await state.store.download(server: server, manifest: manifest)
        try state.install(server: server, copy: copy)
        onInstalled?()
      } catch {
        show(Self.message(for: error), working: false)
      }
    }
  }

  private func show(_ message: String, working: Bool) {
    status.text = message
    working ? spinner.startAnimating() : spinner.stopAnimating()
    connect.isEnabled = !working
    address.isEnabled = !working
  }

  static func message(for error: Error) -> String {
    switch error {
    case is AppManifest.Invalid, is FetchError:
      return "This doesn't look like a Nullbird Notes server, or it's too old for the app."
    case is WebAppStore.CorruptDownload:
      return "The download was damaged. Try again."
    case let urlError as URLError:
      switch urlError.code {
      case .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateNotYetValid,
           .serverCertificateHasUnknownRoot, .secureConnectionFailed, .clientCertificateRejected, .clientCertificateRequired:
        return "This server's certificate isn't valid."
      case .cannotFindHost, .cannotConnectToHost, .notConnectedToInternet, .timedOut, .networkConnectionLost, .dnsLookupFailed:
        return "Can't reach this server. Check the address and your connection."
      case .appTransportSecurityRequiresSecureConnection:
        return "Only https:// addresses are allowed."
      default:
        return "Something went wrong: \(urlError.localizedDescription)"
      }
    default:
      return "Something went wrong: \(error.localizedDescription)"
    }
  }
}
