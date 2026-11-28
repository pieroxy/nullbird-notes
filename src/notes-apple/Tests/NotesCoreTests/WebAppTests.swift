import XCTest
@testable import NotesCore

final class WebAppTests: XCTestCase {
  private var server: TestServer!
  private var store: WebAppStore!
  private var webApp: WebApp!

  override func setUp() async throws {
    server = TestServer(build: "b1")
    store = WebAppStore(root: temporaryFolder(), fetcher: server)
    try store.use(server: TestServer.address, copy: try await store.download(server: TestServer.address, manifest: try await store.fetchManifest(server: TestServer.address)))
    webApp = WebApp(installed: try XCTUnwrap(store.installed()), store: store)
  }

  func testTheFirstLoadDoesntWaitAndANewBuildIsUsedAtTheNext() async {
    server.setBuild("b2")
    server.down = true
    let offline = await webApp.copyForPage(reload: false)
    XCTAssertEqual(offline.build, "b1", "Offline: the copy on the device")
    server.down = false
    await webApp.checkForUpdate().value
    let current = await webApp.currentCopy()
    XCTAssertEqual(current.build, "b1", "Downloaded, not used yet")
    let next = await webApp.copyForPage(reload: false)
    XCTAssertEqual(next.build, "b2")
    XCTAssertEqual(store.installed()?.copy.build, "b2", "Kept for the next launch")
  }

  func testAReloadLooksForTheNewBuildFirst() async {
    server.setBuild("b2")
    let copy = await webApp.copyForPage(reload: true)
    XCTAssertEqual(copy.build, "b2")
  }

  func testAReloadOfflineKeepsTheCopyInUse() async {
    server.setBuild("b2")
    server.down = true
    let copy = await webApp.copyForPage(reload: true)
    XCTAssertEqual(copy.build, "b1")
  }

  func testABuildDownloadedThenRolledBackIsntUsed() async {
    server.setBuild("b2")
    await webApp.checkForUpdate().value
    server.setBuild("b1")
    await webApp.checkForUpdate().value
    let copy = await webApp.copyForPage(reload: false)
    XCTAssertEqual(copy.build, "b1")
  }
}
