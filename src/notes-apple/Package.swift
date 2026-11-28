// swift-tools-version:5.9
// The app's platform-independent code (NullbirdNotes/Core), as a package: only for its unit tests,
// which run with `swift test` on macOS or Linux. The app itself is built from NullbirdNotes.xcodeproj.
import PackageDescription

let package = Package(
  name: "NotesCore",
  platforms: [.macOS(.v13), .iOS("16.4")],
  products: [.library(name: "NotesCore", targets: ["NotesCore"])],
  dependencies: [
    // CryptoKit's API, where there's no CryptoKit: Linux.
    .package(url: "https://github.com/apple/swift-crypto.git", "3.0.0"..<"5.0.0"),
  ],
  targets: [
    .target(
      name: "NotesCore",
      dependencies: [.product(name: "Crypto", package: "swift-crypto", condition: .when(platforms: [.linux]))],
      path: "NullbirdNotes/Core"),
    .testTarget(name: "NotesCoreTests", dependencies: ["NotesCore"], path: "Tests/NotesCoreTests"),
  ])
