# Apple apps' shared code

The Swift code the Apple apps share (see `../notes-ios` and `../notes-mac`). Each app's project includes these folders.

- `Core/`: Foundation only, unit tested.
  - `ServerAddress`: the address the user types, as https://host[:port].
  - `ServerStore`: the servers, the one in use, and each one's folder.
  - `AppManifest`, `WebAppStore`: a server's copies on the device, each file checked against the manifest.
  - `WebApp`: the copy in use, and its updates: downloaded in the background, used at the next page
    load.
  - `Routes`: which requests are answered from the device, which go to the server.
  - `Bridge`, `ProxyHeaders`: what the page is told and what it may ask (`BridgeCall`), and which
    headers pass through the app.
- `Shared/`: Foundation, WebKit and Security, no UI framework.
  - `WebAppView`: a server's webview, and the web app's calls (see `BridgeCall`); what's left to the
    window around it is its `WebAppHost`.
  - `ServerSetup`: a server added: probed, its web app downloaded.
  - `SchemeHandler`: everything the webview loads: the copy's files, and the proxy to the server.
  - `AppState`: the servers, and each one's webview data store.
  - `VaultKeychain`: each account's vault key, in the Keychain behind Face ID or Touch ID.
  - `URLSessionFetcher`: downloads the manifest and the files, for `Core`.

## Tests

`Package.swift` makes `Core` a package, only for its tests:

```
swift test
```

They run on macOS, and on Linux with the Swift toolchain (swift.org), where swift-crypto stands in for
CryptoKit.
