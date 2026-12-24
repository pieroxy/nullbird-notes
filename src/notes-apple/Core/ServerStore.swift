import Foundation

/// The servers the app knows, and the one in use. Each has its own folder, with its own copy of the
/// web app (a `WebAppStore`), and its own webview data store (see AppState), so that the notes and
/// settings of one never mix with another's:
/// - `servers.json`: the list and the one in use, written in one go;
/// - `servers/<id>/`: a server's `WebAppStore`. A folder the list doesn't name is a server whose
///   setup didn't finish: deleted when the store opens.
///
/// The same server (its address as `ServerAddress` makes it) is never listed twice.
final class ServerStore: @unchecked Sendable {
  struct Server: Codable, Equatable, Sendable {
    let id: UUID
    /// As https://host[:port] (see ServerAddress).
    let url: String
    /// The accounts logged in on it, as its web app last said (see Bridge): shown in the list.
    var accounts: [String]
    /// Set up before the app knew several servers: its notes are in the webview's default data store,
    /// where they were. The others' are in a store of their own, named by their ID.
    let defaultDataStore: Bool
  }

  /// A server being set up: its folder is there for the download, but it isn't listed until `add`.
  struct NewServer: Sendable {
    let id: UUID
    let url: String
    let store: WebAppStore
  }

  struct Duplicate: Error, Equatable, LocalizedError {
    var errorDescription: String? { "This server is in the app already." }
  }

  private struct State: Codable {
    var current: UUID?
    var servers: [Server]
  }

  /// What the app wrote before it knew several servers (see WebAppStore): its server's address.
  private struct LegacyState: Decodable {
    let server: String
  }

  private static let stateName = "servers.json"
  private static let serversName = "servers"
  private static let legacyStateName = "state.json"

  private let root: URL
  private let fetcher: Fetcher
  private let lock = NSLock()
  private let files = FileManager.default
  private var state: State
  private var stores: [UUID: WebAppStore] = [:]

  init(root: URL, fetcher: Fetcher) {
    self.root = root
    self.fetcher = fetcher
    try? files.createDirectory(at: root.appendingPathComponent(Self.serversName), withIntermediateDirectories: true)
    if let data = try? Data(contentsOf: root.appendingPathComponent(Self.stateName)),
       let saved = try? JSONDecoder().decode(State.self, from: data) {
      state = saved
    } else {
      state = State(current: nil, servers: [])
      migrate()
    }
    let listed = Set(state.servers.map { $0.id.uuidString })
    for child in serverFolders() where !listed.contains(child.lastPathComponent) {
      try? files.removeItem(at: child)
    }
  }

  func servers() -> [Server] {
    lock.lock()
    defer { lock.unlock() }
    return state.servers
  }

  /// The server in use: nil when there's none.
  func current() -> Server? {
    lock.lock()
    defer { lock.unlock() }
    return state.servers.first { $0.id == state.current }
  }

  func server(_ id: UUID) -> Server? {
    lock.lock()
    defer { lock.unlock() }
    return state.servers.first { $0.id == id }
  }

  func server(url: String) -> Server? {
    lock.lock()
    defer { lock.unlock() }
    return state.servers.first { $0.url == url }
  }

  /// The server's copy of the web app.
  func store(for id: UUID) -> WebAppStore {
    lock.lock()
    defer { lock.unlock() }
    return storeLocked(id)
  }

  /// Starts setting up the server at `url` (as `ServerAddress` makes it): its web app is downloaded
  /// into the new server's store, then `add` lists it, or `discard` deletes it.
  ///
  /// - Throws: `Duplicate` if it's listed already.
  func begin(url: String) throws -> NewServer {
    lock.lock()
    defer { lock.unlock() }
    if state.servers.contains(where: { $0.url == url }) { throw Duplicate() }
    let id = UUID()
    return NewServer(id: id, url: url, store: storeLocked(id))
  }

  /// Lists the server, its web app installed: in use if `makeCurrent`, or if no other server is.
  ///
  /// - Throws: `Duplicate` if the same server was added meanwhile: `new` is deleted.
  @discardableResult
  func add(_ new: NewServer, copy: WebAppCopy, makeCurrent: Bool) throws -> Server {
    lock.lock()
    defer { lock.unlock() }
    if state.servers.contains(where: { $0.url == new.url }) {
      deleteFolderLocked(new.id)
      throw Duplicate()
    }
    try new.store.use(server: new.url, copy: copy)
    let server = Server(id: new.id, url: new.url, accounts: [], defaultDataStore: false)
    var next = state
    next.servers.append(server)
    if makeCurrent || next.current == nil { next.current = server.id }
    try save(next)
    return server
  }

  /// Deletes a server whose setup was cancelled, or failed.
  func discard(_ new: NewServer) {
    lock.lock()
    defer { lock.unlock() }
    if !state.servers.contains(where: { $0.id == new.id }) { deleteFolderLocked(new.id) }
  }

  /// - Returns: whether it's listed, and now in use.
  @discardableResult
  func setCurrent(_ id: UUID) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard state.servers.contains(where: { $0.id == id }) else { return false }
    if state.current == id { return true }
    var next = state
    next.current = id
    return (try? save(next)) != nil
  }

  /// What the server's web app said of its accounts. Kept as said, in its order.
  func setAccounts(_ id: UUID, _ accounts: [String]) {
    lock.lock()
    defer { lock.unlock() }
    guard let index = state.servers.firstIndex(where: { $0.id == id }), state.servers[index].accounts != accounts else { return }
    var next = state
    next.servers[index].accounts = accounts
    try? save(next)
  }

  /// Unlists the server and deletes its web app. The one in use: the first one left takes its place.
  /// Its webview data and its cookies are the app's to delete (see AppState).
  ///
  /// - Returns: the server removed; nil if it wasn't listed.
  @discardableResult
  func remove(_ id: UUID) -> Server? {
    lock.lock()
    defer { lock.unlock() }
    guard let server = state.servers.first(where: { $0.id == id }) else { return nil }
    var next = state
    next.servers.removeAll { $0.id == id }
    if next.current == id { next.current = next.servers.first?.id }
    guard (try? save(next)) != nil else { return nil }
    deleteFolderLocked(id)
    return server
  }

  // MARK: Private, the lock held

  private func storeLocked(_ id: UUID) -> WebAppStore {
    if let store = stores[id] { return store }
    let store = WebAppStore(root: folder(id), fetcher: fetcher)
    stores[id] = store
    return store
  }

  private func deleteFolderLocked(_ id: UUID) {
    stores[id] = nil
    try? files.removeItem(at: folder(id))
  }

  private func save(_ next: State) throws {
    let data = try JSONEncoder().encode(next)
    try data.write(to: root.appendingPathComponent(Self.stateName), options: .atomic)
    state = next
  }

  private func folder(_ id: UUID) -> URL {
    root.appendingPathComponent(Self.serversName).appendingPathComponent(id.uuidString)
  }

  private func serverFolders() -> [URL] {
    (try? files.contentsOfDirectory(at: root.appendingPathComponent(Self.serversName), includingPropertiesForKeys: nil)) ?? []
  }

  /// The app's single server, from before it knew several: its `WebAppStore` was the root itself. Its
  /// files move to a server folder, and it keeps the default data store, where its notes are.
  /// What can't be read is deleted: the user sets the server up again.
  private func migrate() {
    let legacy = root.appendingPathComponent(Self.legacyStateName)
    guard files.fileExists(atPath: legacy.path) else { return }
    defer { deleteLegacyFiles() }
    guard let data = try? Data(contentsOf: legacy),
          let old = try? JSONDecoder().decode(LegacyState.self, from: data),
          let url = try? ServerAddress.normalize(old.server), url == old.server else { return }
    let id = UUID()
    let target = folder(id)
    do {
      try files.createDirectory(at: target, withIntermediateDirectories: true)
      for child in rootChildren() where child.lastPathComponent == Self.legacyStateName || child.lastPathComponent.hasPrefix("copy-") {
        try files.moveItem(at: child, to: target.appendingPathComponent(child.lastPathComponent))
      }
      guard WebAppStore(root: target, fetcher: fetcher).installed()?.server == url else { return }
      try save(State(current: id, servers: [Server(id: id, url: url, accounts: [], defaultDataStore: true)]))
    } catch {
      // Left as no server: the folder isn't listed, so it's deleted.
    }
  }

  private func deleteLegacyFiles() {
    for child in rootChildren() where child.lastPathComponent != Self.stateName && child.lastPathComponent != Self.serversName {
      try? files.removeItem(at: child)
    }
  }

  private func rootChildren() -> [URL] {
    (try? files.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
  }
}
