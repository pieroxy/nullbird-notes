/**
 * Where the web app runs: a browser, or one of the native apps, which download it from the server
 * (see AppManifest on the server) and run it in a webview. A native app says so by defining
 * {@code window.NullbirdNative} before the page's script runs; without it, the page is in a browser.
 * <p>
 * The page asks what it can do here (canExport…), never which platform it's on: when a native app
 * learns to do something, only its flag changes.
 */
export interface NativeInfo {
  platform: "ios" | "android";
  /** The server's address, as https://host[:port]: the page's own may be the app's (nullbird-notes://app on iOS). */
  serverUrl: string;
  /** The app's own version (1.1.0): absent from the apps that predate it, which run the latest web app all the same. */
  appVersion?: string;
}

interface NativeWindow {
  NullbirdNative?: unknown;
}

/** What the native app said, if it said something valid: anything else is taken for a browser. */
function readNative(): NativeInfo | undefined {
  const said = (window as NativeWindow).NullbirdNative;
  if (!said || typeof said !== "object") return undefined;
  const { platform, serverUrl, appVersion } = said as Partial<NativeInfo>;
  if (platform !== "ios" && platform !== "android") return undefined;
  if (typeof serverUrl !== "string" || !/^https:\/\/[^/?#]+$/.test(serverUrl)) return undefined;
  // Shown, not relied on: an invalid one is left out, the app is still the app.
  const version = typeof appVersion === "string" && /^[\w.+-]{1,40}$/.test(appVersion) ? appVersion : undefined;
  return { platform, serverUrl, appVersion: version };
}

const native = readNative();

export const Platform = {
  /** In one of the native apps. */
  isNative(): boolean {
    return native !== undefined;
  },

  /** What runs the web app, as shown with its version: "iOS 1.1.0", "Android 1.0.0", or "Web" in a browser. */
  appVersion(): string {
    if (native === undefined) return "Web";
    const name = native.platform === "ios" ? "iOS" : "Android";
    return native.appVersion ? name + " " + native.appVersion : name;
  },

  /** The server's address, as https://host[:port] (no trailing slash): for links and names shown to the user. */
  serverOrigin(): string {
    return native?.serverUrl ?? location.origin;
  },

  /** Whether the server is reached over HTTPS. */
  overHttps(): boolean {
    return Platform.serverOrigin().startsWith("https:");
  },

  /** Downloading the export: the apps don't handle downloads yet. */
  canExport(): boolean {
    return native === undefined;
  },

  /** Picking files to import: the apps don't handle file pickers yet. */
  canImport(): boolean {
    return native === undefined;
  },

  /** Picking font files to install, likewise. */
  canUploadFonts(): boolean {
    return native === undefined;
  },

  /** The service worker keeps the app on the device: the apps do that themselves. */
  usesServiceWorker(): boolean {
    return native === undefined;
  },
};
