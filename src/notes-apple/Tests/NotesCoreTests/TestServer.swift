import Foundation
@testable import NotesCore

/// A fake server: a build, its files, and its manifest; and the URLs asked for.
final class TestServer: Fetcher, @unchecked Sendable {
  static let address = "https://notes.example.com"

  private let lock = NSLock()
  private var _files: [(String, Data)] = []
  private var _tampered: [String: Data] = [:]
  private var _fetched: [String] = []
  private var _build = ""
  private var _down = false
  var manifestOverride: String?
  /// Where it answers: TestServer.address unless said otherwise.
  let address: String

  init(build: String, address: String = TestServer.address) {
    self.address = address
    setBuild(build)
  }

  func setBuild(_ build: String) {
    lock.lock()
    defer { lock.unlock() }
    _build = build
    _files = [
      ("index.html", Data("<html>\(build)</html>".utf8)),
      ("bundle-\(Sha256.hex(build).prefix(8)).js", Data("// \(build)".utf8)),
      ("icons/icon-192.png", Data([1, 2, 3])),
    ]
  }

  var files: [(String, Data)] { lock.lock(); defer { lock.unlock() }; return _files }
  var fetched: [String] { lock.lock(); defer { lock.unlock() }; return _fetched }
  var down: Bool {
    get { lock.lock(); defer { lock.unlock() }; return _down }
    set { lock.lock(); _down = newValue; lock.unlock() }
  }

  func tamper(_ path: String, with data: Data) {
    lock.lock()
    _tampered[path] = data
    lock.unlock()
  }

  func manifest() -> String {
    if let manifestOverride { return manifestOverride }
    lock.lock()
    defer { lock.unlock() }
    let files = _files.map { path, data -> [String: Any] in
      ["path": path, "size": data.count, "sha256": Sha256.hex(data), "type": path.hasSuffix(".html") ? "text/html;charset=utf-8" : "application/octet-stream"]
    }
    let root: [String: Any] = ["build": _build, "files": files, "headers": ["Content-Security-Policy": "default-src 'none'"]]
    return String(data: try! JSONSerialization.data(withJSONObject: root), encoding: .utf8)!
  }

  func fetch(_ url: URL) async throws -> Data {
    if down { throw URLError(.notConnectedToInternet) }
    let text = url.absoluteString
    lock.lock()
    _fetched.append(text)
    lock.unlock()
    guard text.hasPrefix(address + "/") else { throw FetchError.status(404) }
    let path = String(text.dropFirst(address.count + 1))
    if path == "app/manifest.json" { return Data(manifest().utf8) }
    lock.lock()
    defer { lock.unlock() }
    if let tampered = _tampered[path] { return tampered }
    guard let content = _files.first(where: { $0.0 == path })?.1 else { throw FetchError.status(404) }
    return content
  }
}

func temporaryFolder() -> URL {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("notescore-" + UUID().uuidString)
  try! FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}
