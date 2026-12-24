import Foundation
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif

/// SHA-256, as lowercase hex: CryptoKit on Apple's platforms, swift-crypto (the same API) in the
/// tests on Linux.
enum Sha256 {
  static func hex(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
  }

  static func hex(_ text: String) -> String {
    hex(Data(text.utf8))
  }
}
