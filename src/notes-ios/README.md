# iOS app

The native iOS app (Swift, UIKit): a webview around the web app, which it downloads from the user's
server and runs at `nullbird-notes://app/`, passing the API calls on to the server. See
`docs/native-apps.md` for the design, and `../notes-apple` for the code it shares.

## Build

Open `NullbirdNotes.xcodeproj` in Xcode 16 or later, pick your team under Signing & Capabilities, and
run. Its folders are synchronized: `NullbirdNotes/`, `../notes-apple/Core` and `../notes-apple/Shared`.
New files need no project change. iOS 17 or later, for a webview data store per server.

## Not on the Mac

Not for Macs: typing in an iPad app on the Mac is broken (an empty grey bar over the bottom of the
window, misplaced autocorrect, copy giving an empty clipboard). Macs get the macOS app
(`../notes-mac`).

## Code

`NullbirdNotes/App/`: UIKit.

- `WebViewController`: a server's webview (`WebAppView`), the whole screen, above the keyboard.
- `SetupViewController`: a server added, the first one or another (in a sheet, with Cancel).
- `SettingsViewController`: the servers, switched, added, removed. It opens from the app's quick
  action (long press on its icon › Settings).
