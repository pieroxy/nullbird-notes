import XCTest
@testable import NotesCore

final class AppManifestTests: XCTestCase {
  func testAServersManifestIsRead() throws {
    let manifest = try AppManifest.parse(Data(TestServer(build: "1.3.0+abc").manifest().utf8))
    XCTAssertEqual(manifest.build, "1.3.0+abc")
    XCTAssertEqual(manifest.files.count, 3)
    XCTAssertEqual(manifest.file("index.html")?.type, "text/html;charset=utf-8")
    XCTAssertEqual(manifest.headers["Content-Security-Policy"], "default-src 'none'")
  }

  func testPathsCantLeaveTheFolder() {
    XCTAssertTrue(AppManifest.isSafePath("index.html"))
    XCTAssertTrue(AppManifest.isSafePath("icons/icon-192.png"))
    XCTAssertTrue(AppManifest.isSafePath("licenses/third_party+notes.txt"))
    for bad in ["", "/index.html", "../index.html", "icons/../../x", "icons//x", "icons/", ".hidden", "a\\b", "é.js"] {
      XCTAssertFalse(AppManifest.isSafePath(bad), bad)
    }
  }

  func testAnythingElseIsRefused() {
    func refused(_ json: String) {
      XCTAssertThrowsError(try AppManifest.parse(Data(json.utf8)), json) { XCTAssertTrue($0 is AppManifest.Invalid) }
    }
    refused("<html>not json</html>")
    refused("{\"build\":\"x\"}")
    refused("{\"build\":\"x\",\"headers\":{},\"files\":[{\"path\":\"a.js\",\"size\":1,\"sha256\":\"\(String(repeating: "0", count: 64))\",\"type\":\"text/javascript\"}]}")
    refused(TestServer(build: "x").manifest().replacingOccurrences(of: "icons\\/icon-192.png", with: "..\\/evil").replacingOccurrences(of: "icons/icon-192.png", with: "../evil"))
    refused(TestServer(build: "x").manifest().replacingOccurrences(of: "default-src 'none'", with: "a\\r\\nSet-Cookie: x"))
  }
}
