import XCTest
@testable import NotesCore

final class ServerAddressTests: XCTestCase {
  func testABareHostGetsHttps() throws {
    XCTAssertEqual(try ServerAddress.normalize("  notes.example.com "), "https://notes.example.com")
  }

  func testThePathQueryFragmentAndDefaultPortAreDropped() throws {
    XCTAssertEqual(try ServerAddress.normalize("HTTPS://Notes.Example.com:443/some/path/?q=1#x"), "https://notes.example.com")
    XCTAssertEqual(try ServerAddress.normalize("notes.example.com/"), "https://notes.example.com")
  }

  func testAnotherPortIsKept() throws {
    XCTAssertEqual(try ServerAddress.normalize("192.168.1.10:8443"), "https://192.168.1.10:8443")
  }

  func testPlainHttpAndOtherSchemesAreRefused() {
    XCTAssertThrowsError(try ServerAddress.normalize("http://notes.example.com")) { XCTAssertEqual($0 as? ServerAddress.Problem, .notHttps) }
    XCTAssertThrowsError(try ServerAddress.normalize("ftp://notes.example.com")) { XCTAssertEqual($0 as? ServerAddress.Problem, .notHttps) }
  }

  func testNonsenseIsRefused() {
    XCTAssertThrowsError(try ServerAddress.normalize("")) { XCTAssertEqual($0 as? ServerAddress.Problem, .empty) }
    XCTAssertThrowsError(try ServerAddress.normalize("   "))
    XCTAssertThrowsError(try ServerAddress.normalize("not an address"))
    XCTAssertThrowsError(try ServerAddress.normalize("https://user:pass@notes.example.com"))
  }
}
