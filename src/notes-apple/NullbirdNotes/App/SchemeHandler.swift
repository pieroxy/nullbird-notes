import Foundation
import WebKit

/// Everything the webview loads at nullbird-notes://app/ (see Routes): the manifest's files from the
/// copy on the device, with the server's headers (its CSP first); the rest passed on to the server
/// with URLSession, and its answer streamed back as it comes (the long poll).
///
/// The session cookie is kept in URLSession's store, never in the webview's: it's sent with each
/// request the app passes on.
///
/// Called on the main thread, and calls the webview's tasks on it only: a task mustn't be called
/// once the webview has stopped it.
final class SchemeHandler: NSObject, WKURLSchemeHandler, URLSessionDataDelegate {
  private let webApp: WebApp
  private var session: URLSession!
  /// The tasks running, by the webview's task: removed when they end, or the webview stops them.
  private var running: [ObjectIdentifier: Running] = [:]
  private var pageLoaded = false

  private final class Running {
    let task: WKURLSchemeTask
    var dataTask: URLSessionDataTask?

    init(task: WKURLSchemeTask) {
      self.task = task
    }
  }

  init(webApp: WebApp) {
    self.webApp = webApp
    super.init()
    let config = URLSessionConfiguration.default
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    config.urlCache = nil
    config.httpCookieStorage = .shared
    // Over the server's 25 s long poll.
    config.timeoutIntervalForRequest = 60
    session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
  }

  /// Ends the URLSession, which keeps its delegate (this) until then.
  func invalidate() {
    session.invalidateAndCancel()
  }

  // MARK: WKURLSchemeHandler

  func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
    let id = ObjectIdentifier(urlSchemeTask)
    running[id] = Running(task: urlSchemeTask)
    let request = urlSchemeTask.request
    guard let url = request.url else { return fail(id, URLError(.badURL)) }
    let method = request.httpMethod ?? "GET"
    let isPage = request.mainDocumentURL == url && Routes.isAppPage(url) && method == "GET"
    let reload = isPage && pageLoaded
    if isPage { pageLoaded = true }

    Task { @MainActor in
      let copy = isPage ? await webApp.copyForPage(reload: reload) : await webApp.currentCopy()
      guard running[id] != nil else { return }
      switch webApp.routes.target(for: url, method: method, copy: copy) {
      case .local(let path)?: serve(id, url: url, path: path, copy: copy)
      case .remote(let remote)?: pass(id, request: request, to: remote)
      case nil: fail(id, URLError(.unsupportedURL))
      }
    }
  }

  func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
    let id = ObjectIdentifier(urlSchemeTask)
    running.removeValue(forKey: id)?.dataTask?.cancel()
  }

  // MARK: From the device

  private func serve(_ id: ObjectIdentifier, url: URL, path: String, copy: WebAppCopy) {
    guard let running = running[id], let file = copy.manifest.file(path),
          let data = try? Data(contentsOf: copy.fileURL(file)) else { return fail(id, URLError(.fileDoesNotExist)) }
    var headers = copy.manifest.headers
    headers["Content-Type"] = file.type
    headers["Content-Length"] = String(data.count)
    headers["Cache-Control"] = "no-cache"
    let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
    running.task.didReceive(response)
    running.task.didReceive(data)
    running.task.didFinish()
    self.running.removeValue(forKey: id)
  }

  // MARK: To the server

  private func pass(_ id: ObjectIdentifier, request: URLRequest, to remote: URL) {
    guard let running = running[id] else { return }
    var forwarded = URLRequest(url: remote)
    forwarded.httpMethod = request.httpMethod
    forwarded.timeoutInterval = 60
    for (name, value) in ProxyHeaders.toServer(request.allHTTPHeaderFields ?? [:]) {
      forwarded.setValue(value, forHTTPHeaderField: name)
    }
    // WebKit gives the body one way or the other, depending on its size and kind.
    if let body = request.httpBody {
      forwarded.httpBody = body
    } else if let stream = request.httpBodyStream {
      forwarded.httpBody = Self.readAll(stream)
    }
    let dataTask = session.dataTask(with: forwarded)
    running.dataTask = dataTask
    dataTask.resume()
  }

  private static func readAll(_ stream: InputStream) -> Data {
    var data = Data()
    stream.open()
    defer { stream.close() }
    var buffer = [UInt8](repeating: 0, count: 64 * 1024)
    while true {
      let read = stream.read(&buffer, maxLength: buffer.count)
      if read <= 0 { break }
      data.append(buffer, count: read)
    }
    return data
  }

  private func runningFor(_ dataTask: URLSessionTask) -> (id: ObjectIdentifier, running: Running)? {
    guard let found = running.first(where: { $0.value.dataTask === dataTask }) else { return nil }
    return (found.key, found.value)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                  completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    guard let running = runningFor(dataTask)?.running, let url = running.task.request.url, let http = response as? HTTPURLResponse else {
      return completionHandler(.cancel)
    }
    let headers = ProxyHeaders.toWebView(http.allHeaderFields)
    running.task.didReceive(HTTPURLResponse(url: url, statusCode: http.statusCode, httpVersion: "HTTP/1.1", headerFields: headers)!)
    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    runningFor(dataTask)?.running.task.didReceive(data)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let found = runningFor(task) else { return }
    running.removeValue(forKey: found.id)
    if let error { found.running.task.didFailWithError(error) } else { found.running.task.didFinish() }
  }

  /// Only to https: anything else stays with the server's answer (a redirect the page can't follow).
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(request.url?.scheme == "https" ? request : nil)
  }

  private func fail(_ id: ObjectIdentifier, _ error: Error) {
    running.removeValue(forKey: id)?.task.didFailWithError(error)
  }
}
