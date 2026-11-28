import XCTest
@testable import NotesCore

final class RoutesTests: XCTestCase {
  private let routes = Routes(server: "https://notes.example.com:8443")

  private func copy() throws -> WebAppCopy {
    WebAppCopy(dir: URL(fileURLWithPath: "/tmp"), manifest: try AppManifest.parse(Data(TestServer(build: "b1").manifest().utf8)))
  }

  func testTheManifestsFilesComeFromTheDevice() throws {
    let copy = try copy()
    XCTAssertEqual(routes.target(for: URL(string: "nullbird-notes://app/")!, method: "GET", copy: copy), .local("index.html"))
    XCTAssertEqual(routes.target(for: URL(string: "nullbird-notes://app")!, method: "GET", copy: copy), .local("index.html"))
    XCTAssertEqual(routes.target(for: URL(string: "nullbird-notes://app/index.html?x=1#!/note")!, method: "GET", copy: copy), .local("index.html"))
    XCTAssertEqual(routes.target(for: URL(string: "nullbird-notes://app/icons/icon-192.png")!, method: "GET", copy: copy), .local("icons/icon-192.png"))
  }

  func testTheRestGoesToTheServerWithItsQuery() throws {
    let copy = try copy()
    XCTAssertEqual(routes.target(for: URL(string: "nullbird-notes://app/api/changes?since=3&wait=true")!, method: "POST", copy: copy),
                   .remote(URL(string: "https://notes.example.com:8443/api/changes?since=3&wait=true")!))
    XCTAssertEqual(routes.target(for: URL(string: "nullbird-notes://app/fonts/abc%20d.woff2")!, method: "GET", copy: copy),
                   .remote(URL(string: "https://notes.example.com:8443/fonts/abc%20d.woff2")!))
    XCTAssertEqual(routes.target(for: URL(string: "nullbird-notes://app/")!, method: "POST", copy: copy),
                   .remote(URL(string: "https://notes.example.com:8443/")!))
  }

  func testOtherOriginsArentTheApps() throws {
    let copy = try copy()
    XCTAssertNil(routes.target(for: URL(string: "https://notes.example.com:8443/")!, method: "GET", copy: copy))
    XCTAssertNil(routes.target(for: URL(string: "nullbird-notes://other/")!, method: "GET", copy: copy))
    XCTAssertNil(routes.target(for: URL(string: "nullbird-notes://app:1/")!, method: "GET", copy: copy))
  }

  func testAnAppAddressIsTurnedIntoTheServers() {
    XCTAssertEqual(routes.serverURL(for: URL(string: "nullbird-notes://app/p/AAAAAAAAAAAAAAAAAAAAAA")!),
                   URL(string: "https://notes.example.com:8443/p/AAAAAAAAAAAAAAAAAAAAAA"))
    XCTAssertEqual(routes.serverURL(for: URL(string: "nullbird-notes://app")!), URL(string: "https://notes.example.com:8443/"))
    XCTAssertNil(routes.serverURL(for: URL(string: "https://example.org/x")!))
  }

  func testOnlyTheAppsPageStaysInTheWebview() {
    XCTAssertTrue(Routes.isAppPage(URL(string: "nullbird-notes://app/")!))
    XCTAssertTrue(Routes.isAppPage(URL(string: "nullbird-notes://app/index.html#!/account")!))
    XCTAssertFalse(Routes.isAppPage(URL(string: "nullbird-notes://app/p/AAAAAAAAAAAAAAAAAAAAAA")!))
    XCTAssertFalse(Routes.isAppPage(URL(string: "https://notes.example.com/")!))
    XCTAssertFalse(Routes.isAppPage(URL(string: "mailto:someone@example.org")!))
  }
}
