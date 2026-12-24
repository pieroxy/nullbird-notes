/**
 * Where the web app runs: a browser, or one of the native apps, which download it from the server
 * (see AppManifest on the server) and run it in a webview. A native app says so by defining
 * {@code window.NullbirdNative} before the page's script runs; without it, the page is in a browser.
 * <p>
 * The page asks what it can do here (canExport…), never which platform it's on: when a native app
 * learns to do something, only its flag changes.
 */
export interface NativeInfo {
  platform: "ios" | "macos" | "android";
  /** The server's address, as https://host[:port]: the page's own may be the app's (nullbird-notes://app on iOS). */
  serverUrl: string;
  /** The app's own version (1.1.0): absent from the apps that predate it, which run the latest web app all the same. */
  appVersion?: string;
  /**
   * Asks the app for something (see NativeServers): a Promise of its answer, rejected if the app
   * refused. Absent from the apps that can't be asked anything: they know only one server.
   */
  call?: (name: string, args?: unknown) => Promise<unknown>;
}

interface NativeWindow {
  NullbirdNative?: unknown;
}

/** What the native app said, if it said something valid: anything else is taken for a browser. */
function readNative(): NativeInfo | undefined {
  // No window: the unit tests, in Node.
  const said = typeof window === "undefined" ? undefined : (window as NativeWindow).NullbirdNative;
  if (!said || typeof said !== "object") return undefined;
  const { platform, serverUrl, appVersion, call } = said as Partial<NativeInfo>;
  if (platform !== "ios" && platform !== "macos" && platform !== "android") return undefined;
  if (typeof serverUrl !== "string" || !/^https:\/\/[^/?#]+$/.test(serverUrl)) return undefined;
  // Shown, not relied on: an invalid one is left out, the app is still the app.
  const version = typeof appVersion === "string" && /^[\w.+-]{1,40}$/.test(appVersion) ? appVersion : undefined;
  return { platform, serverUrl, appVersion: version, call: typeof call === "function" ? call : undefined };
}

const native = readNative();

export const Platform = {
  /** In one of the native apps. */
  isNative(): boolean {
    return native !== undefined;
  },

  /** What runs the web app, as shown with its version: "iOS 1.1.0", "macOS 1.4.0", "Android 1.0.0", or "Web" in a browser. */
  appVersion(): string {
    if (native === undefined) return "Web";
    const name = { ios: "iOS", macos: "macOS", android: "Android" }[native.platform];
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

  /** Picking images to put in a note, likewise: pasting one works everywhere. */
  canPickImages(): boolean {
    return native === undefined;
  },

  /** Several servers, each with its own notes on the device: in the apps that can be asked (see NativeServers). */
  canSwitchServers(): boolean {
    return native?.call !== undefined;
  },

  /** Asks the app (see NativeInfo.call): rejected where it can't be asked, or refuses. */
  nativeCall(name: string, args?: unknown): Promise<unknown> {
    const call = native?.call;
    if (!call) return Promise.reject(new Error("Not in an app that can be asked."));
    try {
      return Promise.resolve(call(name, args));
    } catch (e) {
      return Promise.reject(e);
    }
  },

  /** The service worker keeps the app on the device: the apps do that themselves. */
  usesServiceWorker(): boolean {
    return native === undefined;
  },
};
