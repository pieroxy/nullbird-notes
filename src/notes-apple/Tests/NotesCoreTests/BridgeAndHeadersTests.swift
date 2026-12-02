import XCTest
@testable import NotesCore

final class BridgeAndHeadersTests: XCTestCase {
  func testTheBridgeDefinesWhatPlatformTsReads() {
    XCTAssertEqual(Bridge.script(server: "https://notes.example.com:8443", mac: false),
                   "window.NullbirdNative = Object.freeze({ platform: \"ios\", serverUrl: \"https:\\/\\/notes.example.com:8443\", mac: false });\n")
    XCTAssertEqual(Bridge.script(server: "https://notes.example.com", mac: true),
                   "window.NullbirdNative = Object.freeze({ platform: \"ios\", serverUrl: \"https:\\/\\/notes.example.com\", mac: true });\n")
  }

  func testWhatGoesToTheServer() {
    let sent = ProxyHeaders.toServer(["Content-Type": "application/json", "X-Notes-Build": "1.3.0+abc", "Origin": "nullbird-notes://app",
                                      "Cookie": "x=y", "Content-Length": "12", "Accept": "*/*"])
    XCTAssertEqual(sent, ["Content-Type": "application/json", "X-Notes-Build": "1.3.0+abc", "Accept": "*/*"])
  }

  func testWhatComesBackToTheWebView() {
    let back = ProxyHeaders.toWebView(["Content-Type": "application/json", "Content-Encoding": "gzip", "Content-Length": "40",
                                       "Set-Cookie": "session=x; Secure", "Cache-Control": "no-store"])
    XCTAssertEqual(back, ["Content-Type": "application/json", "Cache-Control": "no-store"])
  }
}
