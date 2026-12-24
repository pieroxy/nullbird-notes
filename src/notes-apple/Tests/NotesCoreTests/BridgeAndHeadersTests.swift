import XCTest
@testable import NotesCore

final class BridgeAndHeadersTests: XCTestCase {
  func testTheBridgeDefinesWhatPlatformTsReads() {
    let script = Bridge.script(platform: "macos", server: "https://notes.example.com:8443", version: "1.1.0")
    XCTAssertTrue(script.contains("platform: \"macos\",\n"))
    XCTAssertTrue(script.contains("serverUrl: \"https:\\/\\/notes.example.com:8443\",\n"))
    XCTAssertTrue(script.contains("appVersion: \"1.1.0\",\n"))
    XCTAssertTrue(script.contains("var handler = window.webkit.messageHandlers.nullbird;"))
    XCTAssertTrue(script.contains("call: function (name, args) { return handler.postMessage({ name: name, args: args === undefined ? null : args }); }"))
    XCTAssertTrue(script.hasPrefix("(function () {\n"))
    XCTAssertTrue(script.hasSuffix("})();\n"))
  }

  func testTheServerListMarksTheOneInUse() {
    let a = ServerStore.Server(id: UUID(), url: "https://a.example.com", accounts: ["alice", "bob"], defaultDataStore: true)
    let b = ServerStore.Server(id: UUID(), url: "https://b.example.com", accounts: [], defaultDataStore: false)
    let list = Bridge.serverList([a, b], current: b.id)
    XCTAssertEqual(list.map { $0["url"] as? String }, ["https://a.example.com", "https://b.example.com"])
    XCTAssertEqual(list.map { $0["accounts"] as? [String] }, [["alice", "bob"], []])
    XCTAssertEqual(list.map { $0["current"] as? Bool }, [false, true])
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
