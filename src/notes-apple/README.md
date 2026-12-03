# iOS app

The native iOS app (Swift, UIKit): a webview around the web app, which it downloads from the user's
server and runs at `nullbird-notes://app/`, passing the API calls on to the server. See
`docs/native-apps.md` for the design.

## Build

Open `NullbirdNotes.xcodeproj` in Xcode 16 or later, pick your team under Signing & Capabilities, and
run. Every file under `NullbirdNotes/` is part of the app (a synchronized folder): new files need no
project change. iOS 16.4 or later, the oldest Safari the web app runs on.

## Not on the Mac

The app doesn't run on Macs: on a Mac, typing in it is broken (an empty grey bar over the bottom of
the window, misplaced autocorrect, copy giving an empty clipboard, the compose key moving the caret).
These are bugs of iPad apps on the Mac, which only Mac-specific workarounds would get around. Use
the web app in Safari instead (File › Add to Dock gives it its own window).

## Code

- `NullbirdNotes/Core/`: Foundation only, unit tested.
  - `ServerAddress`: the address the user types, as https://host[:port].
  - `AppManifest`, `WebAppStore`: the copies on the device, each file checked against the manifest.
  - `WebApp`: the copy in use, and its updates: downloaded in the background, used at the next page
    load.
  - `Routes`: which requests are answered from the device, which go to the server.
  - `Bridge`, `ProxyHeaders`: what the page is told, and which headers pass through the app.
- `NullbirdNotes/App/`: UIKit and WebKit.
  - `SchemeHandler`: everything the webview loads: the copy's files, and the proxy to the server.
  - `WebViewController`: the webview; links out of the app open in the browser.
  - `SetupViewController`, `SettingsViewController`: the server, set up and changed. The settings
    open from the app's quick action (long press on its icon › Settings).

## Tests

`Package.swift` makes `NullbirdNotes/Core` a package, only for its tests:

```
swift test
```

They run on macOS, and on Linux with the Swift toolchain (swift.org), where swift-crypto stands in for
CryptoKit.
