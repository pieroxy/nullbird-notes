# macOS app

The native macOS app (Swift, AppKit): the iOS app's design (see `../notes-ios` and
`docs/native-apps.md`), with each server in its own window. It shares its code with the iOS app
(`../notes-apple`).

## Build

Open `NullbirdNotes.xcodeproj` in Xcode 16 or later, pick your team under Signing & Capabilities, and
run. Its folders are synchronized: `NullbirdNotes/`, `../notes-apple/Core` and `../notes-apple/Shared`.
macOS 14 or later, for a webview data store per server.

Same bundle ID as the iOS app (`net.pieroxy.notes`): one App Store listing for both. Sandboxed, with
outgoing connections only (`NullbirdNotes.entitlements`). The keychain access group is what lets the
vault key be kept behind Touch ID: Touch ID needs a build signed with the team, not one signed to run
locally.

## Code

`NullbirdNotes/App/`: AppKit.

- `main`, `AppDelegate`: the windows. A server's window opens again at the next launch if it was open
  at quit; with none, the last server used, or the setup when there's none.
- `ServerWindowController`: a server's window, its frame kept. Switching servers from the web app
  opens or brings up the other one's window.
- `MainMenu`: the menu bar, Edit included, without which ⌘C, ⌘V and ⌘Z don't reach the webview. File ›
  Open Server lists the servers (⌘1…⌘9).
- `SetupViewController`: a server added, the first one (a window) or another (a sheet).
- `SettingsViewController`: the servers, opened, added, removed (Settings…, ⌘,).
