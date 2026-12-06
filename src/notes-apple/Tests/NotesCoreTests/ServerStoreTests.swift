import XCTest
@testable import NotesCore

final class ServerStoreTests: XCTestCase {
  private let other = "https://other.example.com"

  private func children(_ dir: URL) -> [String] {
    ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).sorted()
  }

  /// Sets up `url` as the setup screen does: its web app downloaded, then listed.
  @discardableResult
  private func addServer(_ store: ServerStore, _ url: String, from server: Fetcher, makeCurrent: Bool = true) async throws -> ServerStore.Server {
    let new = try store.begin(url: url)
    let copy = try await new.store.download(server: url, manifest: try await new.store.fetchManifest(server: url))
    return try store.add(new, copy: copy, makeCurrent: makeCurrent)
  }

  func testServersAreAddedAndKept() async throws {
    let root = temporaryFolder()
    let fetcher = MultiServer()
    let store = ServerStore(root: root, fetcher: fetcher)
    XCTAssertNil(store.current())
    let first = try await addServer(store, TestServer.address, from: fetcher, makeCurrent: false)
    XCTAssertEqual(store.current(), first, "The only one: in use")
    let second = try await addServer(store, other, from: fetcher, makeCurrent: false)
    XCTAssertEqual(store.current(), first)

    let reopened = ServerStore(root: root, fetcher: fetcher)
    XCTAssertEqual(reopened.servers(), [first, second])
    XCTAssertEqual(reopened.current(), first)
    XCTAssertEqual(reopened.store(for: second.id).installed()?.server, other)
    XCTAssertEqual(reopened.store(for: first.id).installed()?.copy.build, "b1")
    XCTAssertFalse(second.defaultDataStore)
  }

  func testTheSameServerIsntAddedTwice() async throws {
    let fetcher = MultiServer()
    let store = ServerStore(root: temporaryFolder(), fetcher: fetcher)
    try await addServer(store, TestServer.address, from: fetcher)
    XCTAssertThrowsError(try store.begin(url: TestServer.address)) { XCTAssertEqual($0 as? ServerStore.Duplicate, ServerStore.Duplicate()) }

    // Two setups of the same server at once: the second to finish is refused, and deleted.
    let a = try store.begin(url: other)
    let b = try store.begin(url: other)
    let copyA = try await a.store.download(server: other, manifest: try await a.store.fetchManifest(server: other))
    let copyB = try await b.store.download(server: other, manifest: try await b.store.fetchManifest(server: other))
    try store.add(a, copy: copyA, makeCurrent: false)
    XCTAssertThrowsError(try store.add(b, copy: copyB, makeCurrent: false))
    XCTAssertEqual(store.servers().map(\.url), [TestServer.address, other])
  }

  func testEachServerHasItsOwnCopy() async throws {
    let root = temporaryFolder()
    let fetcher = MultiServer()
    let store = ServerStore(root: root, fetcher: fetcher)
    let first = try await addServer(store, TestServer.address, from: fetcher)
    let second = try await addServer(store, other, from: fetcher)
    let copyA = try XCTUnwrap(store.store(for: first.id).installed()?.copy)
    let copyB = try XCTUnwrap(store.store(for: second.id).installed()?.copy)
    XCTAssertEqual(copyA.build, copyB.build, "The same build")
    XCTAssertNotEqual(copyA.dir, copyB.dir, "Each in its own folder")

    // One server's update doesn't touch the other's copy.
    fetcher.servers[other]!.setBuild("b2")
    let otherStore = store.store(for: second.id)
    try otherStore.use(server: other, copy: try await otherStore.download(server: other, manifest: try await otherStore.fetchManifest(server: other)))
    XCTAssertEqual(store.store(for: first.id).installed()?.copy.build, "b1")
    XCTAssertTrue(FileManager.default.fileExists(atPath: copyA.dir.path))
  }

  func testASetupCancelledOrUnfinishedLeavesNothing() async throws {
    let root = temporaryFolder()
    let fetcher = MultiServer()
    let store = ServerStore(root: root, fetcher: fetcher)
    let cancelled = try store.begin(url: TestServer.address)
    _ = try await cancelled.store.download(server: TestServer.address, manifest: try await cancelled.store.fetchManifest(server: TestServer.address))
    store.discard(cancelled)
    XCTAssertEqual(children(root.appendingPathComponent("servers")), [])
    XCTAssertNil(store.current())

    // The app quit during a download: deleted when the store opens.
    let unfinished = try store.begin(url: TestServer.address)
    _ = try await unfinished.store.download(server: TestServer.address, manifest: try await unfinished.store.fetchManifest(server: TestServer.address))
    _ = ServerStore(root: root, fetcher: fetcher)
    XCTAssertEqual(children(root.appendingPathComponent("servers")), [])
  }

  func testSwitchingAndAccounts() async throws {
    let root = temporaryFolder()
    let fetcher = MultiServer()
    let store = ServerStore(root: root, fetcher: fetcher)
    let first = try await addServer(store, TestServer.address, from: fetcher)
    let second = try await addServer(store, other, from: fetcher, makeCurrent: false)
    XCTAssertTrue(store.setCurrent(second.id))
    XCTAssertFalse(store.setCurrent(UUID()))
    store.setAccounts(first.id, ["bob", "alice"])
    store.setAccounts(UUID(), ["nobody"])

    let reopened = ServerStore(root: root, fetcher: fetcher)
    XCTAssertEqual(reopened.current()?.id, second.id)
    XCTAssertEqual(reopened.server(first.id)?.accounts, ["bob", "alice"])
    XCTAssertEqual(reopened.server(url: other)?.accounts, [])
  }

  func testRemovingAServerDeletesItsCopyAndTheNextOneTakesOver() async throws {
    let root = temporaryFolder()
    let fetcher = MultiServer()
    let store = ServerStore(root: root, fetcher: fetcher)
    let first = try await addServer(store, TestServer.address, from: fetcher)
    let second = try await addServer(store, other, from: fetcher, makeCurrent: false)
    XCTAssertNil(store.remove(UUID()))

    XCTAssertEqual(store.remove(second.id), second, "Not the one in use")
    XCTAssertEqual(store.current(), first)
    XCTAssertEqual(children(root.appendingPathComponent("servers")), [first.id.uuidString])

    let third = try await addServer(store, other, from: fetcher, makeCurrent: false)
    XCTAssertEqual(store.remove(first.id), first, "The one in use")
    XCTAssertEqual(store.current(), third)
    XCTAssertEqual(store.remove(third.id), third)
    XCTAssertNil(store.current())
    XCTAssertEqual(ServerStore(root: root, fetcher: fetcher).servers(), [])
    XCTAssertEqual(children(root.appendingPathComponent("servers")), [])
  }

  func testTheSingleServerOfOlderVersionsIsKept() async throws {
    let root = temporaryFolder()
    let fetcher = MultiServer()
    // As the app was: a WebAppStore at the root.
    let legacy = WebAppStore(root: root, fetcher: fetcher)
    try legacy.use(server: TestServer.address, copy: try await legacy.download(server: TestServer.address, manifest: try await legacy.fetchManifest(server: TestServer.address)))
    try FileManager.default.createDirectory(at: root.appendingPathComponent("tmp-leftover"), withIntermediateDirectories: true)

    let store = ServerStore(root: root, fetcher: fetcher)
    let server = try XCTUnwrap(store.current())
    XCTAssertEqual(server.url, TestServer.address)
    XCTAssertTrue(server.defaultDataStore, "Its notes are where they were")
    XCTAssertEqual(store.store(for: server.id).installed()?.copy.build, "b1")
    XCTAssertEqual(children(root), ["servers", "servers.json"])
    XCTAssertEqual(ServerStore(root: root, fetcher: fetcher).servers(), [server])
  }

  func testAnUnreadableOldInstallIsForgotten() {
    let root = temporaryFolder()
    try! Data("{garbled".utf8).write(to: root.appendingPathComponent("state.json"))
    let store = ServerStore(root: root, fetcher: MultiServer())
    XCTAssertNil(store.current())
    XCTAssertEqual(children(root), ["servers"])
    XCTAssertEqual(children(root.appendingPathComponent("servers")), [])
  }
}

/// Several fake servers, by address: TestServer's own, and another.
final class MultiServer: Fetcher, @unchecked Sendable {
  let servers: [String: TestServer]

  init() {
    servers = [TestServer.address: TestServer(build: "b1"), "https://other.example.com": TestServer(build: "b1", address: "https://other.example.com")]
  }

  func fetch(_ url: URL) async throws -> Data {
    guard let host = url.host, let server = servers["https://" + host] else { throw FetchError.status(404) }
    return try await server.fetch(url)
  }
}
