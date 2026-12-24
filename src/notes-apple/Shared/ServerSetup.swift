import Foundation

/// Adds a server: checks it's a Notes server, and downloads its web app. The setup screens show
/// what it says.
@MainActor
final class ServerSetup {
  enum Status {
    case working(String)
    case failed(String)
    case added(ServerStore.Server)
  }

  private var task: Task<Void, Never>?
  private var cancelled = false

  /// - Parameter makeCurrent: in use once added (see ServerStore.add).
  /// - Returns: the address as it's kept (https://host[:port]), or nil if it isn't one: see `update`.
  @discardableResult
  func start(address: String, makeCurrent: Bool, update: @escaping (Status) -> Void) -> String? {
    let server: String
    do {
      server = try ServerAddress.normalize(address)
    } catch {
      update(.failed(error.localizedDescription))
      return nil
    }
    let servers = AppState.shared.servers
    let new: ServerStore.NewServer
    do {
      new = try servers.begin(url: server)
    } catch {
      update(.failed(Self.message(for: error)))
      return server
    }
    update(.working("Connecting…"))
    task = Task { @MainActor in
      do {
        let manifest = try await new.store.fetchManifest(server: server)
        if cancelled { return servers.discard(new) }
        update(.working("Downloading the app…"))
        let copy = try await new.store.download(server: server, manifest: manifest)
        if cancelled { return servers.discard(new) }
        update(.added(try servers.add(new, copy: copy, makeCurrent: makeCurrent)))
      } catch {
        servers.discard(new)
        if !cancelled { update(.failed(Self.message(for: error))) }
      }
    }
    return server
  }

  /// Stops the download, if one is under way: its files are deleted once it stops.
  func cancel() {
    cancelled = true
    task?.cancel()
  }

  static func message(for error: Error) -> String {
    switch error {
    case let duplicate as ServerStore.Duplicate:
      return duplicate.errorDescription ?? ""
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

/// A server as shown to the user: its address without https://.
enum ServerName {
  static func of(_ url: String) -> String {
    url.hasPrefix("https://") ? String(url.dropFirst("https://".count)) : url
  }
}
