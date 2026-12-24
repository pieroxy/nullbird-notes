import AppKit

// No main nib: the delegate builds the menus and the windows.
MainActor.assumeIsolated {
  let delegate = AppDelegate()
  NSApplication.shared.delegate = delegate
  NSApplication.shared.run()
}
