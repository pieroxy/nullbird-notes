import Foundation

/// Gets a file from the server: URLSession in the app, a fake in the tests.
protocol Fetcher: Sendable {
  /// - Returns: the response's body, for a 200.
  /// - Throws: `FetchError.status` for any other status; the transport's error (URLError) if the
  ///   server can't be reached.
  func fetch(_ url: URL) async throws -> Data
}

enum FetchError: Error, Equatable {
  case status(Int)
  case notHttps
}
