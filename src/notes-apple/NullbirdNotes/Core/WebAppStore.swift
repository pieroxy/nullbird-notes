import Foundation

/// A copy of the web app on the device: a folder with its manifest and its files, all checked.
struct WebAppCopy: Equatable, Sendable {
  static let manifestName = "manifest.json"
  static let filesName = "files"

  let dir: URL
  let manifest: AppManifest

  var build: String { manifest.build }

  func fileURL(_ file: AppManifest.AppFile) -> URL {
    dir.appendingPathComponent(Self.filesName).appendingPathComponent(file.path)
  }
}

extension AppManifest: @unchecked Sendable {}

/// The web app on the device, in one folder:
/// - `state.json`: the server and the copy in use, written last, in one go;
/// - `copy-<hash of the build>/`: a copy, its manifest and its files, each checked against its hash
///   before the folder gets its name;
/// - `tmp-…/`: a download under way, or left over: deleted when the store opens.
///
/// A half-done download is never used: a copy's folder appears whole, and the state names it after.
final class WebAppStore: @unchecked Sendable {
  struct Installed: Equatable {
    let server: String
    let copy: WebAppCopy
  }

  struct CorruptDownload: Error, Equatable, CustomStringConvertible {
    let description: String
  }

  private struct State: Codable {
    let server: String
    let copy: String
  }

  private static let stateName = "state.json"
  private static let copyPrefix = "copy-"
  private static let tmpPrefix = "tmp-"
  private static let maxManifestBytes = 1024 * 1024

  private let root: URL
  private let fetcher: Fetcher
  private let lock = NSLock()
  private let files = FileManager.default

  init(root: URL, fetcher: Fetcher) {
    self.root = root
    self.fetcher = fetcher
    try? files.createDirectory(at: root, withIntermediateDirectories: true)
    for child in children() where child.lastPathComponent.hasPrefix(Self.tmpPrefix) {
      try? files.removeItem(at: child)
    }
  }

  /// - Returns: what was installed last, or nil: nothing yet, or it can't be read.
  func installed() -> Installed? {
    lock.lock()
    defer { lock.unlock() }
    guard let data = try? Data(contentsOf: root.appendingPathComponent(Self.stateName)),
          let state = try? JSONDecoder().decode(State.self, from: data),
          state.copy.hasPrefix(Self.copyPrefix), !state.copy.contains("/"),
          let copy = try? load(root.appendingPathComponent(state.copy)) else { return nil }
    return Installed(server: state.server, copy: copy)
  }

  /// - Throws: `AppManifest.Invalid` if the server answered something else: it isn't a Notes server.
  func fetchManifest(server: String) async throws -> AppManifest {
    guard let url = URL(string: server + "/app/manifest.json") else { throw FetchError.notHttps }
    let data = try await fetcher.fetch(url)
    if data.count > Self.maxManifestBytes { throw AppManifest.Invalid(description: "Too large.") }
    return try AppManifest.parse(data)
  }

  /// Downloads every file of `manifest` and checks it; the copy isn't used until `use`. If that build
  /// is on the device already, it's reused.
  ///
  /// - Throws: `CorruptDownload` if a file isn't what the manifest says.
  func download(server: String, manifest: AppManifest) async throws -> WebAppCopy {
    let target = root.appendingPathComponent(Self.copyPrefix + String(Sha256.hex(manifest.build).prefix(32)))
    if let existing = try? load(target), existing.build == manifest.build { return existing }

    let tmp = root.appendingPathComponent(Self.tmpPrefix + UUID().uuidString)
    defer { try? files.removeItem(at: tmp) }
    let filesDir = tmp.appendingPathComponent(WebAppCopy.filesName)
    for file in manifest.files {
      guard let url = URL(string: server + "/" + file.path) else { throw FetchError.notHttps }
      let data = try await fetcher.fetch(url)
      if Int64(data.count) != file.size { throw CorruptDownload(description: "\(file.path) isn't the size the manifest says.") }
      if Sha256.hex(data) != file.sha256 { throw CorruptDownload(description: "\(file.path) doesn't match its hash.") }
      let out = filesDir.appendingPathComponent(file.path)
      try files.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
      try data.write(to: out)
    }
    try manifest.json.write(to: tmp.appendingPathComponent(WebAppCopy.manifestName))

    lock.lock()
    defer { lock.unlock() }
    if files.fileExists(atPath: target.path) { try files.removeItem(at: target) }
    try files.moveItem(at: tmp, to: target)
    return WebAppCopy(dir: target, manifest: manifest)
  }

  /// Makes `copy` the one in use for `server`, and deletes the other copies.
  func use(server: String, copy: WebAppCopy) throws {
    lock.lock()
    defer { lock.unlock() }
    let state = try JSONEncoder().encode(State(server: server, copy: copy.dir.lastPathComponent))
    try state.write(to: root.appendingPathComponent(Self.stateName), options: .atomic)
    for child in children() where child.lastPathComponent.hasPrefix(Self.copyPrefix) && child.lastPathComponent != copy.dir.lastPathComponent {
      try? files.removeItem(at: child)
    }
  }

  /// Deletes everything: the state and every copy.
  func clear() {
    lock.lock()
    defer { lock.unlock() }
    for child in children() { try? files.removeItem(at: child) }
  }

  private func load(_ dir: URL) throws -> WebAppCopy {
    let json = try Data(contentsOf: dir.appendingPathComponent(WebAppCopy.manifestName))
    return WebAppCopy(dir: dir, manifest: try AppManifest.parse(json))
  }

  private func children() -> [URL] {
    (try? files.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
  }
}
