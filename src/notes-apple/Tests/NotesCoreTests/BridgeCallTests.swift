import XCTest
@testable import NotesCore

final class BridgeCallTests: XCTestCase {
  private func call(_ name: Any, _ args: Any? = nil) throws -> BridgeCall {
    var body: [String: Any] = ["name": name]
    if let args { body["args"] = args }
    return try BridgeCall.parse(body)
  }

  private func assertInvalid(_ body: @autoclosure () throws -> BridgeCall, file: StaticString = #filePath, line: UInt = #line) {
    XCTAssertThrowsError(try body(), file: file, line: line) { XCTAssertTrue($0 is BridgeCall.Invalid, file: file, line: line) }
  }

  func testTheCalls() throws {
    XCTAssertEqual(try call("servers", NSNull()), .servers)
    XCTAssertEqual(try call("addServer"), .addServer)
    XCTAssertEqual(try call("switchServer", ["url": "https://notes.example.com"]), .switchServer(url: "https://notes.example.com"))
    XCTAssertEqual(try call("removeServer", ["url": "https://notes.example.com:8443"]), .removeServer(url: "https://notes.example.com:8443"))
    XCTAssertEqual(try call("reportAccounts", ["accounts": ["alice", "b.o_b-2"]]), .reportAccounts(["alice", "b.o_b-2"]))
    XCTAssertEqual(try call("reportAccounts", ["accounts": [Any]()]), .reportAccounts([]))
  }

  func testTheVaultKeyCalls() throws {
    let key = Data(repeating: 7, count: BridgeCall.vaultKeyBytes)
    XCTAssertEqual(try call("biometrics"), .biometrics)
    XCTAssertEqual(try call("vaultKeySave", ["account": "alice", "key": key.base64EncodedString()]), .vaultKeySave(account: "alice", key: key))
    XCTAssertEqual(try call("vaultKeyLoad", ["account": "alice"]), .vaultKeyLoad(account: "alice"))
    XCTAssertEqual(try call("vaultKeyForget", ["account": "alice"]), .vaultKeyForget(account: "alice"))
    assertInvalid(try self.call("vaultKeyLoad"))
    assertInvalid(try self.call("vaultKeyLoad", ["account": "Alice"]))
    assertInvalid(try self.call("vaultKeySave", ["account": "alice"]))
    assertInvalid(try self.call("vaultKeySave", ["account": "alice", "key": Data(count: 16).base64EncodedString()]))
    assertInvalid(try self.call("vaultKeySave", ["account": "alice", "key": "not base64!"]))
  }

  func testAnythingElseIsRefused() {
    assertInvalid(try BridgeCall.parse("servers"))
    assertInvalid(try BridgeCall.parse(["args": NSNull()]))
    assertInvalid(try self.call(42))
    assertInvalid(try self.call("deleteEverything"))
    assertInvalid(try self.call("switchServer"))
    assertInvalid(try self.call("switchServer", ["url": "notes.example.com"]))
    assertInvalid(try self.call("switchServer", ["url": "https://notes.example.com/"]))
    assertInvalid(try self.call("removeServer", ["url": "http://notes.example.com"]))
    assertInvalid(try self.call("reportAccounts", ["accounts": "alice"]))
    assertInvalid(try self.call("reportAccounts", ["accounts": ["Alice"]]))
    assertInvalid(try self.call("reportAccounts", ["accounts": ["alice", 3] as [Any]]))
    assertInvalid(try self.call("reportAccounts", ["accounts": ["-alice"]]))
    assertInvalid(try self.call("reportAccounts", ["accounts": [String(repeating: "a", count: 65)]]))
    assertInvalid(try self.call("reportAccounts", ["accounts": Array(repeating: "alice", count: BridgeCall.maxAccounts + 1)]))
  }
}
