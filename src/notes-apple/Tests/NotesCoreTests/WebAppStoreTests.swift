import XCTest
@testable import NotesCore

final class WebAppStoreTests: XCTestCase {
  private func children(_ dir: URL) -> [String] {
    ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).sorted()
  }

  func testADownloadedCopyIsUsedOnceInstalled() async throws {
    let root = temporaryFolder()
    let server = TestServer(build: "b1")
    let store = WebAppStore(root: root, fetcher: server)
    XCTAssertNil(store.installed())
    let copy = try await store.download(server: TestServer.address, manifest: try await store.fetchManifest(server: TestServer.address))
    XCTAssertNil(store.installed(), "Not before it's used")
    try store.use(server: TestServer.address, copy: copy)

    let installed = try XCTUnwrap(WebAppStore(root: root, fetcher: server).installed())
    XCTAssertEqual(installed.server, TestServer.address)
    XCTAssertEqual(installed.copy.build, "b1")
    for (path, data) in server.files {
      XCTAssertEqual(try Data(contentsOf: installed.copy.fileURL(try XCTUnwrap(installed.copy.manifest.file(path)))), data)
    }
  }

  func testAFileThatDoesntMatchItsHashFailsTheWholeDownload() async throws {
    let root = temporaryFolder()
    let server = TestServer(build: "b1")
    let store = WebAppStore(root: root, fetcher: server)
    let manifest = try await store.fetchManifest(server: TestServer.address)
    for bad in [Data([1, 2, 4]), Data([1, 2, 3, 4])] {
      server.tamper("icons/icon-192.png", with: bad)
      do {
        _ = try await store.download(server: TestServer.address, manifest: manifest)
        XCTFail("Downloaded")
      } catch {
        XCTAssertTrue(error is WebAppStore.CorruptDownload, "\(error)")
      }
    }
    XCTAssertEqual(children(root), [], "Nothing left behind")
  }

  func testUsingANewCopyDeletesTheOldOne() async throws {
    let root = temporaryFolder()
    let server = TestServer(build: "b1")
    let store = WebAppStore(root: root, fetcher: server)
    let first = try await store.download(server: TestServer.address, manifest: try await store.fetchManifest(server: TestServer.address))
    try store.use(server: TestServer.address, copy: first)
    server.setBuild("b2")
    let second = try await store.download(server: TestServer.address, manifest: try await store.fetchManifest(server: TestServer.address))
    XCTAssertTrue(FileManager.default.fileExists(atPath: first.dir.path))
    try store.use(server: TestServer.address, copy: second)
    XCTAssertFalse(FileManager.default.fileExists(atPath: first.dir.path))
    XCTAssertEqual(store.installed()?.copy.build, "b2")
  }

  func testABuildOnTheDeviceAlreadyIsntDownloadedAgain() async throws {
    let server = TestServer(build: "b1")
    let store = WebAppStore(root: temporaryFolder(), fetcher: server)
    let manifest = try await store.fetchManifest(server: TestServer.address)
    _ = try await store.download(server: TestServer.address, manifest: manifest)
    let before = server.fetched.count
    _ = try await store.download(server: TestServer.address, manifest: manifest)
    XCTAssertEqual(server.fetched.count, before)
  }

  func testLeftoverDownloadsAreDeletedAndClearDeletesEverything() async throws {
    let root = temporaryFolder()
    try FileManager.default.createDirectory(at: root.appendingPathComponent("tmp-leftover/files"), withIntermediateDirectories: true)
    let server = TestServer(build: "b1")
    let store = WebAppStore(root: root, fetcher: server)
    XCTAssertEqual(children(root), [])
    try store.use(server: TestServer.address, copy: try await store.download(server: TestServer.address, manifest: try await store.fetchManifest(server: TestServer.address)))
    store.clear()
    XCTAssertEqual(children(root), [])
    XCTAssertNil(store.installed())
  }

  func testAnythingButAManifestIsntANotesServer() async throws {
    let server = TestServer(build: "b1")
    server.manifestOverride = "<html>Welcome to nginx</html>"
    let store = WebAppStore(root: temporaryFolder(), fetcher: server)
    do {
      _ = try await store.fetchManifest(server: TestServer.address)
      XCTFail("Accepted")
    } catch {
      XCTAssertTrue(error is AppManifest.Invalid)
    }
    do {
      _ = try await store.fetchManifest(server: "https://other.example.com")
      XCTFail("Accepted")
    } catch {
      XCTAssertEqual(error as? FetchError, .status(404))
    }
  }
}
