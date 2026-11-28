import Foundation

/// The server's GET /app/manifest.json (see AppManifest on the server): the web app's build, its
/// files, and the headers to serve them with. Everything in it is checked, since its paths name files
/// written on the device.
struct AppManifest: Equatable {
  static let index = "index.html"
  private static let maxFiles = 1000
  private static let maxFileSize: Int64 = 64 * 1024 * 1024

  struct AppFile: Equatable, Decodable {
    let path: String
    let size: Int64
    let sha256: String
    /// The Content-Type to serve it with.
    let type: String
  }

  struct Invalid: Error, Equatable, CustomStringConvertible {
    let description: String
  }

  let build: String
  /// In the manifest's order.
  let files: [AppFile]
  let headers: [String: String]
  /// As the server sent it: kept with the copy.
  let json: Data
  private let byPath: [String: AppFile]

  func file(_ path: String) -> AppFile? {
    byPath[path]
  }

  private struct Raw: Decodable {
    let build: String
    let files: [AppFile]
    let headers: [String: String]
  }

  /// - Throws: `Invalid` if it isn't a valid manifest.
  static func parse(_ json: Data) throws -> AppManifest {
    let raw: Raw
    do {
      raw = try JSONDecoder().decode(Raw.self, from: json)
    } catch {
      throw Invalid(description: "Not a manifest: \(error)")
    }
    if raw.build.isEmpty || hasControl(raw.build) { throw Invalid(description: "Invalid build.") }
    if raw.files.count > maxFiles { throw Invalid(description: "Too many files.") }
    var byPath: [String: AppFile] = [:]
    for file in raw.files {
      if !isSafePath(file.path) { throw Invalid(description: "Invalid path: \(file.path)") }
      if file.size < 0 || file.size > maxFileSize { throw Invalid(description: "Invalid size: \(file.path)") }
      if file.sha256.count != 64 || !file.sha256.allSatisfy({ ("0"..."9").contains($0) || ("a"..."f").contains($0) }) {
        throw Invalid(description: "Invalid hash: \(file.path)")
      }
      if file.type.isEmpty || hasControl(file.type) { throw Invalid(description: "Invalid type: \(file.path)") }
      if byPath.updateValue(file, forKey: file.path) != nil { throw Invalid(description: "Listed twice: \(file.path)") }
    }
    if byPath[index] == nil { throw Invalid(description: "No \(index).") }
    for (name, value) in raw.headers {
      let validName = !name.isEmpty && name.unicodeScalars.allSatisfy { CharacterSet.alphanumerics.contains($0) && $0.isASCII || $0 == "-" }
      if !validName || hasControl(value) { throw Invalid(description: "Invalid header: \(name)") }
    }
    return AppManifest(build: raw.build, files: raw.files, headers: raw.headers, json: json, byPath: byPath)
  }

  /// A relative path, with forward slashes, made of plain names: nothing that could reach out of the
  /// folder it's written to.
  static func isSafePath(_ path: String) -> Bool {
    if path.isEmpty || path.utf8.count > 255 { return false }
    for segment in path.split(separator: "/", omittingEmptySubsequences: false) {
      guard let first = segment.unicodeScalars.first, isNameStart(first) else { return false }
      if !segment.unicodeScalars.allSatisfy({ isNameStart($0) || $0 == "." || $0 == "+" || $0 == "-" }) { return false }
    }
    return true
  }

  private static func isNameStart(_ c: Unicode.Scalar) -> Bool {
    ("a"..."z").contains(c) || ("A"..."Z").contains(c) || ("0"..."9").contains(c) || c == "_"
  }

  private static func hasControl(_ text: String) -> Bool {
    text.unicodeScalars.contains { $0.value < 0x20 || $0.value == 0x7f }
  }
}
